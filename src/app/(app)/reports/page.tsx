"use client";
import {
  BarList,
  CHART_COLORS,
  ChartCard,
  SegmentedToggle,
  SharePie,
  TrendChart,
} from "@/components/Charts";
import { useReceiptPrinter } from "@/components/PrintReceipt";
import { ReceiptPreviewModal } from "@/components/ReceiptPreviewModal";
import { ReturnSaleButton } from "@/components/ReturnSaleButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  shareReceiptOnWhatsApp,
  useBranding,
  useFeature,
} from "@/lib/branding";
import { db } from "@/lib/db";
import { download, money, ymd } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { exportTablePdf } from "@/lib/pdf";
import { useLiveQuery } from "dexie-react-hooks";
import {
  BarChart3,
  CircleDollarSign,
  Download,
  FileDown,
  LineChart,
  MessageCircle,
  PieChart,
  Printer,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type RT = "product" | "sales" | "customer";
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export default function Reports() {
  const { t, lang } = useT();
  const rtl = lang === "ur";
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [rt, setRt] = useState<RT>("sales");
  const [dailyType, setDailyType] = useState<"line" | "pie">("line");
  const [mixType, setMixType] = useState<"pie" | "bars">("pie");
  // which metric the daily pie chart shows — revenue or profit
  const [pieMetric, setPieMetric] = useState<"r" | "p">("r");

  // Search queries per report table
  const [productSearch, setProductSearch] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [salesSearch, setSalesSearch] = useState("");

  // default range = last 30 days, computed on the client only (new Date()
  // must not run during the prerender pass with Cache Components)
  useEffect(() => {
    const f = ymd(addDays(new Date(), -29));
    const t2 = ymd(new Date());
    setFrom(f);
    setTo(t2);
    setRange({ from: f, to: t2 });
  }, []);

  const branding = useBranding();
  const cur = String(branding.currency ?? "Rs");
  const whatsappOn = useFeature("whatsappReceipt");
  // const { print, holder } = useReceiptPrinter(branding);
  const {
    openPreview,
    closePreview,
    confirmPrint,
    previewSale,
    holder,
    branding: receiptBranding,
  } = useReceiptPrinter(branding);

  const data = useLiveQuery(async () => {
    if (!range) return null;
    const start = new Date(range.from + "T00:00:00").getTime();
    const end = new Date(range.to + "T23:59:59").getTime();
    const sales = (
      await db.sales.where("ts").between(start, end).toArray()
    ).filter((s) => s.status === "paid");

    // one bucket per day in the range (zeros included) for the line chart
    const days: string[] = [];
    for (
      let d = new Date(range.from + "T00:00:00");
      ymd(d) <= range.to;
      d = addDays(d, 1)
    )
      days.push(ymd(d));
    const daily = new Map<string, { r: number; p: number }>(
      days.map((d) => [d, { r: 0, p: 0 }]),
    );

    let revenue = 0;
    let profit = 0;
    const bySku = new Map<
      string,
      {
        sku: string;
        name: string;
        qty: number;
        revenue: number;
        profit: number;
      }
    >();
    const byCust = new Map<
      string,
      {
        name: string;
        phone: string;
        bills: number;
        items: number;
        spent: number;
      }
    >();
    const mix = new Map<string, number>();

    const bumpCust = (
      key: string,
      name: string,
      phone: string,
      s: (typeof sales)[number],
    ) => {
      const c = byCust.get(key) ?? {
        name,
        phone,
        bills: 0,
        items: 0,
        spent: 0,
      };
      c.bills++;
      c.items += s.items.reduce((a, i) => a + i.qty, 0);
      c.spent += s.total;
      byCust.set(key, c);
    };

    for (const s of sales) {
      revenue += s.total;
      let sProfit = 0;
      for (const i of s.items) {
        const pr = i.qty * i.unitPrice - i.discount - i.qty * i.cost;
        sProfit += pr;
        const r = bySku.get(i.sku) ?? {
          sku: i.sku,
          name: i.name,
          qty: 0,
          revenue: 0,
          profit: 0,
        };
        r.qty += i.qty;
        r.revenue += i.qty * i.unitPrice - i.discount;
        r.profit += pr;
        bySku.set(i.sku, r);
      }
      profit += sProfit;
      const dd = daily.get(ymd(new Date(s.ts)));
      if (dd) {
        dd.r += s.total;
        dd.p += Math.round(sProfit);
      }
      if (s.customerPhone || s.customerName)
        bumpCust(
          s.customerPhone || s.customerName!,
          s.customerName || s.customerPhone!,
          s.customerPhone ?? "",
          s,
        );
      // attribute the SALE total to each payment method (cash tendered
      // includes change, so raw p.amount would overstate revenue)
      const paySum = s.payments.reduce((a, x) => a + x.amount, 0);
      for (const p of s.payments)
        mix.set(
          p.method,
          (mix.get(p.method) ?? 0) +
            (paySum > 0 ? (p.amount / paySum) * s.total : 0),
        );
    }

    // older sales (before customer snapshots) — resolve via customerId
    const legacy = sales.filter(
      (s) => !s.customerPhone && !s.customerName && s.customerId,
    );
    if (legacy.length) {
      const cs = (
        await db.customers.bulkGet([
          ...new Set(legacy.map((s) => s.customerId!)),
        ])
      ).filter(Boolean) as { id: number; name: string; phone: string }[];
      const cmap = new Map(cs.map((c) => [c.id, c]));
      for (const s of legacy) {
        const c = cmap.get(s.customerId!);
        if (c) bumpCust(c.phone || c.name, c.name, c.phone, s);
      }
    }

    const low = (await db.variants.toArray()).filter(
      (v) => v.stock <= v.reorderLevel,
    );
    const productCount = await db.products.count();
    return {
      revenue,
      profit,
      count: sales.length,
      products: productCount,
      avg: sales.length ? revenue / sales.length : 0,
      daily: days.map((d) => ({ d, ...(daily.get(d) ?? { r: 0, p: 0 }) })),
      rows: [...bySku.values()].sort((a, b) => b.revenue - a.revenue),
      byCust: [...byCust.values()].sort((a, b) => b.spent - a.spent),
      sales: [...sales].sort((a, b) => b.ts - a.ts),
      mix: [...mix.entries()].sort((a, b) => b[1] - a[1]),
      low,
    };
  }, [range]);

  const qProd = productSearch.trim().toLowerCase();
  const filteredProducts = (data?.rows ?? []).filter(
    (r) =>
      !qProd ||
      r.name.toLowerCase().includes(qProd) ||
      r.sku.toLowerCase().includes(qProd),
  );

  const qCust = customerSearch.trim().toLowerCase();
  const filteredCustomers = (data?.byCust ?? []).filter(
    (c) =>
      !qCust ||
      c.name.toLowerCase().includes(qCust) ||
      c.phone.toLowerCase().includes(qCust),
  );

  const qSales = salesSearch.trim().toLowerCase();
  const filteredSales = (data?.sales ?? []).filter((s) => {
    if (!qSales) return true;
    const receipt = String(s.receiptNo ?? `#${s.id}`).toLowerCase();
    const custName = (s.customerName ?? t("walkIn")).toLowerCase();
    const custPhone = (s.customerPhone ?? "").toLowerCase();
    const itemMatch = s.items.some(
      (i) =>
        i.name.toLowerCase().includes(qSales) ||
        i.sku.toLowerCase().includes(qSales),
    );
    return (
      receipt.includes(qSales) ||
      custName.includes(qSales) ||
      custPhone.includes(qSales) ||
      itemMatch
    );
  });

  function csv(name: string, headers: string[], rows: (string | number)[][]) {
    if (!range) return;
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const body = [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
    download(
      `${name}-${range.from}-${range.to}.csv`,
      "\uFEFF" + body,
      "text/csv",
    );
    toast.success(t("export"));
  }

  function exportCurrent() {
    if (!range) return;
    const totalRevenue = Math.round(data?.revenue ?? 0);
    const totalProfit = Math.round(data?.profit ?? 0);

    if (rt === "product") {
      const sumQty = filteredProducts.reduce((a, r) => a + r.qty, 0);
      const sumRev = Math.round(
        filteredProducts.reduce((a, r) => a + r.revenue, 0),
      );
      const sumProf = Math.round(
        filteredProducts.reduce((a, r) => a + r.profit, 0),
      );
      const numbered = filteredProducts.map((r, idx) => [
        idx + 1,
        r.sku,
        r.name,
        r.qty,
        Math.round(r.revenue),
        Math.round(r.profit),
      ]);
      csv(
        "sales-by-product",
        ["#", "SKU", "Name", "Qty", "Revenue", "Profit"],
        [
          ...numbered,
          ["", "", t("grandTotal") || "Grand Total", sumQty, sumRev, sumProf],
          ["", "", t("totalRevenue") || "Total Revenue", "", totalRevenue, ""],
          ["", "", t("totalProfit") || "Total Profit", "", "", totalProfit],
        ],
      );
    } else if (rt === "sales") {
      const sumItems = filteredSales.reduce(
        (a, s) => a + s.items.reduce((x, i) => x + i.qty, 0),
        0,
      );
      const sumTotal = Math.round(
        filteredSales.reduce((a, s) => a + s.total, 0),
      );
      const numbered = filteredSales.map((s, idx) => [
        idx + 1,
        s.receiptNo ?? `#${s.id}`,
        new Date(s.ts).toLocaleString("en-GB"),
        s.customerName ?? t("walkIn"),
        s.customerPhone ?? "",
        s.items.reduce((a, i) => a + i.qty, 0),
        s.payments.map((p) => p.method).join("+") || "held",
        s.total,
      ]);
      csv(
        "all-sales",
        [
          "#",
          "Receipt",
          "Date",
          "Customer",
          "Phone",
          "Items",
          "Payment",
          "Total",
        ],
        [
          ...numbered,
          [
            "",
            "",
            "",
            t("grandTotal") || "Grand Total",
            "",
            sumItems,
            "",
            sumTotal,
          ],
          ["", "", "", t("revenue") || "Revenue", "", "", "", totalRevenue],
          ["", "", "", t("profit") || "Profit", "", "", "", totalProfit],
        ],
      );
    } else {
      const sumBills = filteredCustomers.reduce((a, c) => a + c.bills, 0);
      const sumItems = filteredCustomers.reduce((a, c) => a + c.items, 0);
      const sumSpent = Math.round(
        filteredCustomers.reduce((a, c) => a + c.spent, 0),
      );
      const numbered = filteredCustomers.map((c, idx) => [
        idx + 1,
        c.name,
        c.phone,
        c.bills,
        c.items,
        Math.round(c.spent),
      ]);
      csv(
        "sales-by-customer",
        ["#", "Name", "Phone", "Bills", "Items", "TotalSpent"],
        [
          ...numbered,
          [
            "",
            t("grandTotal") || "Grand Total",
            "",
            sumBills,
            sumItems,
            sumSpent,
          ],
          ["", t("revenue") || "Revenue", "", "", "", totalRevenue],
          ["", t("profit") || "Profit", "", "", "", totalProfit],
        ],
      );
    }
  }

  // same table as exportCurrent(), but as a downloaded A4 PDF
  async function exportCurrentPdf() {
    if (!range) return;
    const shop = String(branding.shopName ?? "").trim();
    const revStr = money(data?.revenue ?? 0, cur);
    const profStr = money(data?.profit ?? 0, cur);
    const sub = `${shop ? shop + " · " : ""}${range.from} → ${range.to} · ${t("revenue")}: ${revStr} · ${t("profit")}: ${profStr}`;
    const common = { subtitle: sub, rtl };

    try {
      if (rt === "product") {
        const sumQty = filteredProducts.reduce((a, r) => a + r.qty, 0);
        const sumRev = filteredProducts.reduce((a, r) => a + r.revenue, 0);
        const sumProf = filteredProducts.reduce((a, r) => a + r.profit, 0);
        await exportTablePdf({
          ...common,
          title: t("salesByProduct"),
          filename: `sales-by-product-${range.from}-${range.to}.pdf`,
          columns: [
            "#",
            t("sku"),
            t("name"),
            t("qty"),
            t("revenue"),
            t("profit"),
          ],
          rows: [
            ...filteredProducts.map((r, idx) => [
              idx + 1,
              r.sku,
              r.name,
              r.qty,
              money(r.revenue, cur),
              money(r.profit, cur),
            ]),
            [
              "",
              "",
              t("grandTotal") || "Grand Total",
              sumQty,
              money(sumRev, cur),
              money(sumProf, cur),
            ],
            ["", "", `${t("revenue")} / ${t("profit")}`, "", revStr, profStr],
          ],
        });
      } else if (rt === "sales") {
        const sumItems = filteredSales.reduce(
          (a, s) => a + s.items.reduce((x, i) => x + i.qty, 0),
          0,
        );
        const sumTotal = filteredSales.reduce((a, s) => a + s.total, 0);
        await exportTablePdf({
          ...common,
          title: t("allSales"),
          filename: `all-sales-${range.from}-${range.to}.pdf`,
          columns: [
            "#",
            t("receiptNo"),
            t("date"),
            t("customer"),
            t("phone"),
            t("items"),
            t("method"),
            t("total"),
          ],
          rows: [
            ...filteredSales.map((s, idx) => [
              idx + 1,
              s.receiptNo ?? `#${s.id}`,
              new Date(s.ts).toLocaleString("en-GB"),
              s.customerName ?? t("walkIn"),
              s.customerPhone ?? "",
              s.items.reduce((a, i) => a + i.qty, 0),
              s.payments.map((p) => t(p.method)).join("+") || "held",
              money(s.total, cur),
            ]),
            [
              "",
              "",
              "",
              t("grandTotal") || "Grand Total",
              "",
              sumItems,
              "",
              money(sumTotal, cur),
            ],
            ["", "", "", t("revenue"), "", "", "", revStr],
            ["", "", "", t("profit"), "", "", "", profStr],
          ],
        });
      } else {
        const sumBills = filteredCustomers.reduce((a, c) => a + c.bills, 0);
        const sumItems = filteredCustomers.reduce((a, c) => a + c.items, 0);
        const sumSpent = filteredCustomers.reduce((a, c) => a + c.spent, 0);
        await exportTablePdf({
          ...common,
          title: t("salesByCustomer"),
          filename: `sales-by-customer-${range.from}-${range.to}.pdf`,
          columns: [
            "#",
            t("name"),
            t("phone"),
            t("bills"),
            t("items"),
            t("totalSpent"),
          ],
          rows: [
            ...filteredCustomers.map((c, idx) => [
              idx + 1,
              c.name,
              c.phone,
              c.bills,
              c.items,
              money(c.spent, cur),
            ]),
            [
              "",
              t("grandTotal") || "Grand Total",
              "",
              sumBills,
              sumItems,
              money(sumSpent, cur),
            ],
            ["", t("revenue"), "", "", "", revStr],
            ["", t("profit"), "", "", "", profStr],
          ],
        });
      }
      toast.success(t("exported"));
    } catch (e) {
      console.error(e);
      toast.error("PDF export failed");
    }
  }

  const tableHead = "border-b text-left text-xs text-muted-foreground";
  const fmt = (n: number) => money(n, cur);

  if (!range)
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <RefreshCw className="size-6 animate-spin text-muted-foreground" />
      </div>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-row gap-10">
        {/* ROW 1: Date Filter Controls */}
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <p className="mb-1 text-sm font-bold text-muted-foreground">
              {t("from")}
            </p>
            <Input
              type="date"
              className="num w-40"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div>
            <p className="mb-1 text-sm font-bold text-muted-foreground">
              {t("to")}
            </p>
            <Input
              type="date"
              className="num w-40"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <Button onClick={() => setRange({ from, to })}>{t("apply")}</Button>
        </div>

        {/* ROW 2: Report Type & Actions */}
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-44">
            <p className="mb-1 text-sm font-bold text-muted-foreground">
              {t("reportType")}
            </p>
            <Select value={rt} onValueChange={(v) => v && setRt(v as RT)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="product">{t("salesByProduct")}</SelectItem>
                <SelectItem value="sales">{t("allSales")}</SelectItem>
                <SelectItem value="customer">{t("salesByCustomer")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="secondary" onClick={exportCurrent}>
            <Download className="mr-1.5 size-4" />
            {t("exportCsv")}
          </Button>
          <Button variant="secondary" onClick={exportCurrentPdf}>
            <FileDown className="mr-1.5 size-4" />
            {t("exportPdf")}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["revenue", money(data?.revenue ?? 0, cur), "text-emerald-600"],
            ["profit", money(data?.profit ?? 0, cur), "text-sky-600"],
            ["transactions", String(data?.count ?? 0), ""],
            ["totalProducts", String(data?.products ?? 0), ""],
          ] as const
        ).map(([k, v, cls]) => (
          <Card key={k}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{t(k)}</p>
              <p className={`num mt-1 text-xl font-semibold ${cls}`}>{v}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* the big daily chart is collapsible and starts collapsed */}
      <ChartCard
        title={t("dailySales")}
        defaultOpen={false}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedToggle
              value={dailyType}
              onChange={setDailyType}
              options={[
                { value: "line", label: t("chartLine"), icon: LineChart },
                { value: "pie", label: t("chartPie"), icon: PieChart },
              ]}
            />
            {dailyType === "pie" && (
              <SegmentedToggle
                value={pieMetric}
                onChange={setPieMetric}
                options={[
                  { value: "r", label: t("revenue"), icon: CircleDollarSign },
                  { value: "p", label: t("profit"), icon: TrendingUp },
                ]}
              />
            )}
          </div>
        }
      >
        {dailyType === "line" ? (
          <TrendChart
            rows={(data?.daily ?? []).map((d) => ({
              d: d.d.slice(5),
              r: d.r,
              p: d.p,
            }))}
            xKey="d"
            series={[
              { key: "r", name: t("revenue"), color: CHART_COLORS.emerald },
              { key: "p", name: t("profit"), color: CHART_COLORS.sky },
            ]}
            format={fmt}
          />
        ) : (
          <SharePie
            items={(data?.daily ?? [])
              .filter((d) => d[pieMetric] > 0)
              .map((d) => ({ name: d.d.slice(5), value: d[pieMetric] }))}
            format={fmt}
          />
        )}
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={t("paymentMix")}
          defaultOpen={false}
          actions={
            <SegmentedToggle
              value={mixType}
              onChange={setMixType}
              options={[
                { value: "pie", label: t("chartPie"), icon: PieChart },
                { value: "bars", label: t("chartBars"), icon: BarChart3 },
              ]}
            />
          }
        >
          <div className="space-y-3">
            {mixType === "pie" ? (
              <SharePie
                items={(data?.mix ?? []).map(([m, v]) => ({
                  name: t(m),
                  value: v,
                }))}
                format={fmt}
              />
            ) : (
              <BarList
                color={CHART_COLORS.amber}
                items={(data?.mix ?? []).map(([m, v]) => ({
                  label: t(m),
                  value: v,
                }))}
                format={fmt}
              />
            )}
            <div className="flex justify-end border-t pt-3">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  csv(
                    "payment-mix",
                    ["Method", "Amount"],
                    (data?.mix ?? []).map(([m, v]) => [m, Math.round(v)]),
                  )
                }
              >
                <Download className="mr-1 size-3.5" />
                {t("export")}
              </Button>
            </div>
          </div>
        </ChartCard>
        <ChartCard
          title={t("lowStockReport")}
          defaultOpen={false}
          actions={
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                csv(
                  "low-stock",
                  ["SKU", "Stock", "ReorderAt"],
                  (data?.low ?? []).map((v) => [
                    v.sku,
                    v.stock,
                    v.reorderLevel,
                  ]),
                )
              }
            >
              <Download className="mr-1 size-3.5" />
              {t("export")}
            </Button>
          }
        >
          {(data?.low ?? []).map((v) => (
            <div
              key={v.id}
              className="flex justify-between border-b py-1.5 text-sm last:border-0"
            >
              <span className="num text-muted-foreground">{v.sku}</span>
              <span className="num font-medium text-red-600">
                {v.stock} / {v.reorderLevel}
              </span>
            </div>
          ))}
          {(data?.low ?? []).length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("noData")}
            </p>
          )}
        </ChartCard>
      </div>

      {rt === "product" && (
        <>
          <ChartCard title={t("topProducts")}>
            <BarList
              items={(data?.rows ?? []).slice(0, 8).map((r) => ({
                label: r.name,
                value: r.revenue,
                sub: `· ${r.qty}`,
              }))}
              format={fmt}
            />
          </ChartCard>
          <Card className="flex h-96 flex-col overflow-hidden">
            <CardContent className="flex h-full flex-col p-4">
              <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{t("salesByProduct")}</h2>
                <Input
                  type="search"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder={t("search") || "Search product or SKU..."}
                  className="h-8 w-56 text-xs"
                />
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-card">
                    <tr className={tableHead}>
                      <th className="py-1.5">{t("sku")}</th>
                      <th className="py-1.5">{t("name")}</th>
                      <th className="py-1.5">{t("qty")}</th>
                      <th className="py-1.5">{t("revenue")}</th>
                      <th className="py-1.5">{t("profit")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.map((r) => (
                      <tr key={r.sku} className="border-b last:border-0">
                        <td className="num py-1.5 text-xs text-muted-foreground">
                          {r.sku}
                        </td>
                        <td className="py-1.5">{r.name}</td>
                        <td className="num py-1.5">{r.qty}</td>
                        <td className="num py-1.5">{money(r.revenue, cur)}</td>
                        <td className="num py-1.5 text-emerald-600">
                          {money(r.profit, cur)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredProducts.length === 0 && (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    {qProd
                      ? t("noResults") || "No matching products"
                      : t("noData")}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {rt === "sales" && (
        <Card className="flex h-[32rem] flex-col overflow-hidden">
          <CardContent className="flex h-full flex-col p-4">
            <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{t("allSales")}</h2>
              <Input
                type="search"
                value={salesSearch}
                onChange={(e) => setSalesSearch(e.target.value)}
                placeholder={
                  t("searchSales") || "Search receipt, customer, item..."
                }
                className="h-8 w-60 text-xs"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-card">
                  <tr className={tableHead}>
                    <th className="py-1.5">{t("receiptNo")}</th>
                    <th className="py-1.5">{t("date")}</th>
                    <th className="py-1.5">{t("customer")}</th>
                    <th className="py-1.5">{t("items")}</th>
                    <th className="py-1.5">{t("method")}</th>
                    <th className="py-1.5 text-right">{t("total")}</th>
                    <th className="w-16" />
                  </tr>
                </thead>
                <tbody>
                  {filteredSales.map((s) => (
                    <tr key={s.id} className="border-b last:border-0">
                      <td className="num py-1.5 text-xs">
                        {s.receiptNo ?? `#${s.id}`}
                      </td>
                      <td className="num py-1.5 text-xs text-muted-foreground">
                        {new Date(s.ts).toLocaleString("en-GB")}
                      </td>
                      <td className="max-w-40 truncate py-1.5">
                        {s.customerName ?? t("walkIn")}
                        {s.customerPhone && (
                          <span className="num block text-xs text-muted-foreground">
                            {s.customerPhone}
                          </span>
                        )}
                      </td>
                      <td className="num py-1.5">
                        {s.items.reduce((a, i) => a + i.qty, 0)}
                      </td>
                      <td className="py-1.5 text-xs">
                        {s.payments.map((p) => t(p.method)).join("+")}
                      </td>
                      <td className="num py-1.5 text-right font-medium">
                        {money(s.total, cur)}
                      </td>
                      <td className="py-1.5 text-right whitespace-nowrap">
                        {whatsappOn && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-7"
                            title={t("whatsapp")}
                            onClick={() => shareReceiptOnWhatsApp(s, branding)}
                          >
                            <MessageCircle className="size-3.5" />
                          </Button>
                        )}
                        {s.status === "paid" && (
                          <ReturnSaleButton saleId={s.id!} className="size-7" />
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          title={t("print")}
                          onClick={() => openPreview(s)}
                        >
                          <Printer className="size-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredSales.length === 0 && (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {qSales ? t("noResults") || "No matching sales" : t("noData")}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {rt === "customer" && (
        <>
          <ChartCard title={t("topCustomers")}>
            <BarList
              color={CHART_COLORS.indigo}
              items={(data?.byCust ?? []).slice(0, 8).map((c) => ({
                label: c.name,
                value: c.spent,
                sub: `· ${c.bills} ${t("bills")}`,
              }))}
              format={fmt}
            />
          </ChartCard>
          <Card className="flex h-96 flex-col overflow-hidden">
            <CardContent className="flex h-full flex-col p-4">
              <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {t("salesByCustomer")}
                </h2>
                <Input
                  type="search"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder={t("searchCustomer") || "Search name or phone..."}
                  className="h-8 w-56 text-xs"
                />
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-card">
                    <tr className={tableHead}>
                      <th className="py-1.5">{t("name")}</th>
                      <th className="py-1.5">{t("phone")}</th>
                      <th className="py-1.5">{t("bills")}</th>
                      <th className="py-1.5">{t("items")}</th>
                      <th className="py-1.5 text-right">{t("totalSpent")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCustomers.map((c) => (
                      <tr
                        key={c.phone || c.name}
                        className="border-b last:border-0"
                      >
                        <td className="py-1.5">{c.name}</td>
                        <td className="num py-1.5 text-xs text-muted-foreground">
                          {c.phone}
                        </td>
                        <td className="num py-1.5">{c.bills}</td>
                        <td className="num py-1.5">{c.items}</td>
                        <td className="num py-1.5 text-right font-medium">
                          {money(c.spent, cur)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredCustomers.length === 0 && (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    {qCust
                      ? t("noResults") || "No matching customers"
                      : t("noData")}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <ReceiptPreviewModal
        sale={previewSale}
        branding={receiptBranding}
        onClose={closePreview}
        onConfirmPrint={confirmPrint}
      />
      {holder}
    </div>
  );
}
