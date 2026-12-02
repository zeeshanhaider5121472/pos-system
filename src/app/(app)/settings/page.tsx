"use client";
import { AdminLoginForm, LockBar } from "@/components/AdminGate";
import { Receipt } from "@/components/Receipt";
import { ReceiptPreviewModal } from "@/components/ReceiptPreviewModal";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { db, getSetting, LOCAL_TABLES, setSetting, type Sale } from "@/lib/db";
import {
  applyFonts,
  applyFontScale,
  EN_FONTS,
  FONT_SIZES,
  UR_FONTS,
} from "@/lib/fonts";
import { download, ymd } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { fileToLogoDataUrl } from "@/lib/image";
import { getLicense } from "@/lib/license";
import { useShopLockConfigured, useShopUnlocked } from "@/lib/shop-auth";
import { useReadOnly } from "@/lib/use-lic";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Download,
  EyeOff,
  ImagePlus,
  LockKeyhole,
  Printer,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

// fixed timestamp for the test receipt (rendered on every Settings mount)
const TEST_TS = Date.now();

export default function Settings() {
  const { t, lang, setLang } = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  const appLogoRef = useRef<HTMLInputElement>(null);
  const receiptLogoRef = useRef<HTMLInputElement>(null);
  const lic = useLiveQuery(() => getLicense(), undefined);
  const branding = lic?.branding ?? {};
  const [showTestPreview, setShowTestPreview] = useState(false);
  const [rLang, setRLang] = useState<string>("en");
  useLiveQuery(
    async () => setRLang(((await getSetting("receiptLang")) ?? "en") as string),
    [],
  );

  const lastBackup = useLiveQuery(
    async () => (await getSetting("lastBackupAt")) as number | undefined,
    [],
  );

  // shop-owner admin lock
  const lockConfigured = useShopLockConfigured();
  const unlocked = useShopUnlocked();

  // read-only while the subscription is in grace / locked
  const ro = useReadOnly();

  // font size — stored in px (14/16/18/22/24); legacy % values are converted
  const [sizePx, setSizePx] = useState(16);
  useLiveQuery(async () => {
    const s = await getSetting("fontScale");
    if (typeof s === "number" && s > 0) setSizePx(s > 30 ? (s / 100) * 16 : s);
  }, []);
  function applySize(px: number) {
    setSizePx(px);
    setSetting("fontScale", px);
    applyFontScale(px);
    window.dispatchEvent(new CustomEvent("fontscale", { detail: px }));
  }

  // font pair
  const [fontEn, setFontEn] = useState("inter");
  const [fontUr, setFontUr] = useState("nastaliq");
  useLiveQuery(async () => {
    const en = await getSetting("fontEn");
    if (typeof en === "string" && EN_FONTS[en]) setFontEn(en);
    const ur = await getSetting("fontUr");
    if (typeof ur === "string" && UR_FONTS[ur]) setFontUr(ur);
  }, []);
  function pickFont(kind: "en" | "ur", key: string) {
    if (kind === "en") setFontEn(key);
    else setFontUr(key);
    setSetting(kind === "en" ? "fontEn" : "fontUr", key);
    applyFonts(kind === "en" ? key : fontEn, kind === "ur" ? key : fontUr);
    window.dispatchEvent(new Event("fontchange"));
  }

  // logos (local overrides of the owner's branding)
  const appLogo = useLiveQuery(async () => {
    const s = await getSetting("appLogo");
    return typeof s === "string" ? s : "";
  }, []);
  const receiptLogo = useLiveQuery(async () => {
    const s = await getSetting("receiptLogo");
    return typeof s === "string" ? s : "";
  }, []);
  async function uploadLogo(kind: "appLogo" | "receiptLogo", file: File) {
    try {
      const data = await fileToLogoDataUrl(
        file,
        kind === "appLogo" ? 256 : 384,
      );
      await setSetting(kind, data);
      toast.success(t("saved"));
    } catch (e: any) {
      toast.error(
        e?.message === "NOT_IMAGE" ? t("imagesOnly") : t("invalidImage"),
      );
    }
  }
  async function removeLogo(kind: "appLogo" | "receiptLogo") {
    await setSetting(kind, "");
    toast.success(t("saved"));
  }

  async function exportBackup() {
    const data: any = {};
    for (const tb of LOCAL_TABLES) data[tb] = await (db as any)[tb].toArray();
    download(
      `pos-backup-${ymd(new Date())}.json`,
      JSON.stringify({
        app: "clothing-pos",
        v: 1,
        exportedAt: Date.now(),
        data,
      }),
      "application/json",
    );
    await setSetting("lastBackupAt", Date.now());
    toast.success(t("saved"));
  }
  async function importBackup(file: File) {
    const j = JSON.parse(await file.text());
    if (j.app !== "clothing-pos" || !j.data)
      return toast.error("Invalid backup file");
    await db.transaction("rw", db.tables, async () => {
      for (const tb of LOCAL_TABLES) {
        await (db as any)[tb].clear();
        await (db as any)[tb].bulkAdd(j.data[tb] ?? []);
      }
    });
    toast.success(t("saved"));
    location.reload();
  }
  const testSale: Sale = {
    ts: TEST_TS,
    receiptNo: "R-TEST",
    customerName: "Test Customer",
    customerPhone: "0300 1234567",
    customerAddress: "Main Bazar, Lahore",
    items: [
      {
        variantId: 0,
        sku: "TEST-001",
        name: "Test Item",
        size: "M",
        color: "Black",
        qty: 1,
        unitPrice: 500,
        cost: 350,
        discount: 0,
      },
    ],
    subtotal: 500,
    discount: 0,
    tax: 0,
    total: 500,
    payments: [{ method: "cash", amount: 1000 }],
    status: "paid",
    receiptLang: (rLang as any) ?? "en",
  };
  const print = () => window.print(); // test receipt uses the same @media print rules
  // the test receipt honours the shop's own uploaded receipt logo

  const receiptBranding = receiptLogo
    ? { ...branding, logoUrl: receiptLogo }
    : branding;

  if (lockConfigured === null)
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <RefreshCw className="size-6 animate-spin text-muted-foreground" />
      </div>
    );

  if (lockConfigured && !unlocked)
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <div className="w-full max-w-sm space-y-4 rounded-xl border bg-background p-6 shadow-sm">
          <LockKeyhole className="mx-auto size-8 text-muted-foreground" />
          <p className="text-center text-sm font-medium">
            {t("settingsNeeded")}
          </p>
          <AdminLoginForm onSuccess={() => undefined} />
        </div>
      </div>
    );

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {ro && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 md:col-span-2">
          <EyeOff className="mt-0.5 size-3.5 shrink-0" />
          {t("readOnlyMode")}
        </div>
      )}
      {lockConfigured === false && (
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 md:col-span-2">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
          {t("lockNotConfigured")}
        </div>
      )}

      <Card>
        <CardContent className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("language")}</h2>
          <div className="flex gap-2">
            <Button
              variant={lang === "en" ? "default" : "outline"}
              onClick={() => setLang("en")}
            >
              English
            </Button>
            <Button
              variant={lang === "ur" ? "default" : "outline"}
              className="urdu"
              onClick={() => setLang("ur")}
            >
              اردو
            </Button>
          </div>
          <h2 className="pt-2 text-sm font-semibold">{t("receiptLanguage")}</h2>
          <Select
            value={rLang}
            onValueChange={(v) => {
              if (!v) return;
              setRLang(v);
              setSetting("receiptLang", v);
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="en">{t("en")}</SelectItem>
              <SelectItem value="ur">{t("ur")}</SelectItem>
              <SelectItem value="both">{t("both")}</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("fontSize")}</h2>
          <p className="text-xs text-muted-foreground">{t("fontSizeHint")}</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(FONT_SIZES).map(([k, px]) => (
              <Button
                key={k}
                size="sm"
                variant={Math.abs(sizePx - px) < 0.5 ? "default" : "outline"}
                onClick={() => applySize(px)}
              >
                <span className="uppercase">{k}</span>
                <span className="num ml-1 text-[11px] opacity-70">{px}</span>
              </Button>
            ))}
          </div>
          <p
            className="text-sm text-muted-foreground"
            style={{ fontSize: `${sizePx}px` }}
          >
            {t("appName")} — 1234567890
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("fontsTitle")}</h2>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">{t("appFont")}</p>
            <Select
              value={fontEn}
              onValueChange={(v) => v && pickFont("en", v)}
            >
              <SelectTrigger className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(EN_FONTS).map(([k, f]) => (
                  <SelectItem key={k} value={k}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              {t("urduFont")}
            </p>
            <Select
              value={fontUr}
              onValueChange={(v) => v && pickFont("ur", v)}
            >
              <SelectTrigger className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(UR_FONTS).map(([k, f]) => (
                  <SelectItem key={k} value={k}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("appName")} · <span className="urdu">کلاتھنگ پوز</span>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-4 p-4">
          <div>
            <h2 className="text-sm font-semibold">{t("logosTitle")}</h2>
            <p className="text-xs text-muted-foreground">{t("logosHint")}</p>
          </div>
          {(
            [
              {
                key: "appLogo" as const,
                title: t("appLogo"),
                hint: t("logoHintApp"),
                ref: appLogoRef,
                current: appLogo,
                fallback: (
                  <div className="grid size-16 place-items-center rounded-md border border-dashed text-muted-foreground">
                    <ImagePlus className="size-5" />
                  </div>
                ),
              },
              {
                key: "receiptLogo" as const,
                title: t("receiptLogo"),
                hint: t("logoHintReceipt"),
                ref: receiptLogoRef,
                current: receiptLogo,
                fallback: branding.logoUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={String(branding.logoUrl)}
                    alt="owner logo"
                    className="grid h-16 place-items-center rounded-md border border-dashed object-contain p-1"
                  />
                ) : (
                  <div className="grid size-16 place-items-center rounded-md border border-dashed text-muted-foreground">
                    <ImagePlus className="size-5" />
                  </div>
                ),
              },
            ] as const
          ).map((L) => (
            <div
              key={L.key}
              className="flex flex-wrap items-center gap-3 border-t pt-3 first:border-t-0 first:pt-0"
            >
              {L.current ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={L.current}
                  alt={L.title}
                  className="h-16 max-w-[120px] rounded-md border object-contain p-1"
                />
              ) : (
                L.fallback
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-medium">{L.title}</p>
                <p className="text-xs text-muted-foreground">{L.hint}</p>
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={ro}
                    onClick={() => L.ref.current?.click()}
                  >
                    <Upload className="mr-1.5 size-3.5" />
                    {t("chooseImage")}
                  </Button>
                  {L.current && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600 hover:text-red-700"
                      disabled={ro}
                      onClick={() => removeLogo(L.key)}
                    >
                      <Trash2 className="mr-1.5 size-3.5" />
                      {t("remove")}
                    </Button>
                  )}
                  <input
                    ref={L.ref}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) uploadLogo(L.key, f);
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 p-4">
          <h2 className="text-sm font-semibold">{t("branding")}</h2>
          <p className="text-sm">{String(branding.shopName ?? "—")}</p>
          <p className="urdu text-sm">{String(branding.shopNameUr ?? "")}</p>
          <p className="text-xs text-muted-foreground">
            {String(branding.address ?? "")} · {String(branding.phone ?? "")}
          </p>
          <p className="num text-xs text-muted-foreground">
            {String(branding.currency ?? "Rs")} · {t("tax")}{" "}
            {String(branding.taxRate ?? 0)}%
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("licenseInfo")}</h2>
          <p className="num text-sm">
            {t("shopId")}: {lic?.cid || "—"}
          </p>
          <p className="num text-sm">
            {t("expiry")}: {lic?.exp || "—"} · {t("plan")}: {lic?.plan || "—"}
          </p>
          <p className="text-sm">
            {t("status")}: {lic?.status || "—"}
          </p>
          <a
            href="/activation"
            className="text-sm font-medium text-emerald-600 hover:underline"
          >
            {t("updateSubscription")} →
          </a>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("backup")}</h2>
          <p className="text-xs text-muted-foreground">
            {t("lastBackup")}:{" "}
            {lastBackup ? new Date(lastBackup).toLocaleString("en-GB") : "—"}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={exportBackup}>
              <Download className="mr-1.5 size-4" />
              {t("backupNow")}
            </Button>
            <Button
              variant="outline"
              disabled={ro}
              title={ro ? t("readOnlyMode") : undefined}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="mr-1.5 size-4" />
              {t("restore")}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (ro) {
                  toast.error(t("readOnlyMode"));
                  return;
                }
                importBackup(f);
              }}
            />
            <Button variant="outline" onClick={() => setShowTestPreview(true)}>
              <Printer className="mr-1.5 size-4" />
              {t("testReceipt")}
            </Button>
          </div>
          <ReceiptPreviewModal
            sale={showTestPreview ? testSale : null}
            branding={receiptBranding}
            onClose={() => setShowTestPreview(false)}
            onConfirmPrint={print}
          />
          <div className="receipt-holder">
            <div id="receipt-print">
              {showTestPreview && (
                <Receipt sale={testSale} branding={receiptBranding} />
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <LockBar />
    </div>
  );
}
