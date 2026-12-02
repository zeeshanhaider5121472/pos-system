// Full-sale return: marks the sale refunded, puts every item back into
// stock, logs "return" stock moves and reverses khata (credit) balance.
// Reports only aggregate status === "paid" sales, so revenue, profit,
// per-product and per-customer figures roll back automatically.
import { db } from "./db";

export async function returnSale(saleId: number): Promise<void> {
  await db.transaction(
    "rw",
    db.sales,
    db.variants,
    db.moves,
    db.customers,
    async () => {
      const s = await db.sales.get(saleId);
      // only a completed (paid) sale can be returned — never twice,
      // and not a held bill (nothing left the stock yet)
      if (!s || s.status !== "paid") throw new Error("NOT_RETURNABLE");
      const now = Date.now();
      await db.sales.update(saleId, { status: "refunded", returnedAt: now });
      for (const i of s.items) {
        const v = await db.variants.get(i.variantId);
        // variant may have been deleted since — still mark the sale returned
        if (v)
          await db.variants.update(i.variantId, { stock: v.stock + i.qty });
        await db.moves.add({
          ts: now,
          variantId: i.variantId,
          qty: i.qty,
          type: "return",
          ref: `RT${saleId}`,
        });
      }
      // reverse the khata credit if this bill was sold on credit
      const credit = s.payments.find((p) => p.method === "credit");
      if (credit && credit.amount > 0) {
        let cid = s.customerId;
        if (!cid && s.customerPhone) {
          const c = await db.customers
            .where("phone")
            .equals(s.customerPhone)
            .first();
          cid = c?.id;
        }
        if (cid) {
          const c = await db.customers.get(cid);
          if (c)
            await db.customers.update(cid, {
              balance: Math.max(0, c.balance - credit.amount),
            });
        }
      }
    },
  );
}
