// components/ReceiptPreviewModal.tsx
"use client";

import { Receipt } from "@/components/Receipt";
import type { Sale } from "@/lib/db";
import { Printer, X } from "lucide-react";

export function ReceiptPreviewModal({
  sale,
  branding,
  onClose,
  onConfirmPrint,
}: {
  sale: Sale | null;
  branding: Record<string, any>;
  onClose: () => void;
  onConfirmPrint: () => void;
}) {
  if (!sale) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg bg-white shadow-xl">
        {/* Header (hidden during @media print) */}
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="text-base font-semibold">Receipt Preview</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-black/60 hover:bg-black/5 hover:text-black"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Scrollable receipt preview */}
        <div className="flex-1 overflow-y-auto bg-neutral-100 p-4">
          <div className="mx-auto max-w-[595px] bg-white shadow-sm">
            <Receipt sale={sale} branding={branding} />
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border px-4 py-2 text-sm font-medium hover:bg-black/5"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirmPrint}
            className="inline-flex items-center rounded bg-black px-4 py-2 text-sm font-medium text-white hover:bg-black/85"
          >
            <Printer className="mr-1.5 size-4" />
            Print Receipt
          </button>
        </div>
      </div>
    </div>
  );
}
