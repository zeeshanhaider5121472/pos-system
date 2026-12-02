"use client";
// Shared receipt printer: renders an off-screen A4 print target and exposes
// print(sale). window.print() + the @media print rules in globals.css make
// only the receipt visible on paper. Works from any page (POS, dashboard,
// reports, customer history).
//
// Logo priority: the shop's own uploaded receipt logo (Settings → Logos,
// stored locally) wins over the owner's branding logoUrl from the license.
import { Receipt } from "@/components/Receipt";
import { getSetting, type Sale } from "@/lib/db";
import { useEffect, useRef, useState } from "react";

export function useReceiptPrinter(branding: Record<string, any>) {
  const [target, setTarget] = useState<{ sale: Sale; n: number } | null>(null);
  const printed = useRef(0);
  const [logo, setLogo] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    getSetting("receiptLogo").then((v) => {
      if (live) setLogo(typeof v === "string" && v ? v : undefined);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    // the ref guard makes this run once per click even in React strict mode
    if (target && target.n !== printed.current) {
      printed.current = target.n;
      window.print();
    }
  }, [target]);

  const print = (sale: Sale) =>
    setTarget((t) => ({ sale, n: (t?.n ?? 0) + 1 }));

  const merged = logo ? { ...branding, logoUrl: logo } : branding;

  const holder = (
    <div className="receipt-holder">
      <div id="receipt-print">
        {target && <Receipt sale={target.sale} branding={merged} />}
      </div>
    </div>
  );

  // also expose the merged branding so on-screen receipt previews
  // (e.g. the POS "receipt ready" dialog) show the shop's own logo too
  return { print, holder, branding: merged };
}
