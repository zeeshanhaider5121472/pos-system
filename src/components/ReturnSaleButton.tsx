"use client";
// Reusable "Return" button for full-sale returns, used next to every
// receipt (POS dialog, reports, customer history, dashboard). Asks for
// confirmation, blocks in read-only mode, then calls returnSale().
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";
import { returnSale } from "@/lib/returns";
import { useReadOnly } from "@/lib/use-lic";
import { RefreshCw, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export function ReturnSaleButton({
  saleId,
  onReturned,
  labeled = false,
  className = "",
}: {
  saleId: number;
  /** called after a successful return (e.g. refresh a local preview) */
  onReturned?: () => void;
  /** true = button with text (dialogs); false = icon-only button (tables) */
  labeled?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const ro = useReadOnly();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  async function doReturn() {
    if (busy) return;
    setBusy(true);
    try {
      await returnSale(saleId);
      toast.success(t("saleReturned"));
      setAsk(false);
      onReturned?.();
    } catch {
      toast.error(t("notReturnable"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {labeled ? (
        <Button
          variant="outline"
          className={`text-red-600 ${className}`}
          onClick={() => {
            if (ro) return toast.error(t("readOnlyMode"));
            setAsk(true);
          }}
        >
          <Undo2 className="mr-1.5 size-4" />
          {t("return")}
        </Button>
      ) : (
        <Button
          size="icon"
          variant="ghost"
          className={`size-7 text-red-600 ${className}`}
          title={t("return")}
          onClick={() => {
            if (ro) return toast.error(t("readOnlyMode"));
            setAsk(true);
          }}
        >
          <Undo2 className="size-3.5" />
        </Button>
      )}
      <Dialog open={ask} onOpenChange={(o) => !o && setAsk(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Undo2 className="size-4 text-red-600" />
              {t("returnSaleQ")}
            </DialogTitle>
            <DialogDescription>{t("returnHint")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsk(false)}>
              {t("cancel")}
            </Button>
            <Button variant="destructive" onClick={doReturn} disabled={busy}>
              {busy && <RefreshCw className="mr-1.5 size-4 animate-spin" />}
              {t("return")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
