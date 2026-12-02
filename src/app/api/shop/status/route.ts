// GET /api/shop/status — is the per-shop admin lock configured?
// The shop this install belongs to is resolved in this order:
//   1. SHOP_ID env (pos-config.json) — the explicit per-build override
//   2. the ?cid= the app sends from its activated license — the normal case,
//      so the lock works out of the box without any config editing
// The lock is ON when the resolved shop's record carries login credentials
// (set in /admin). Fails CLOSED: if db.json is unreachable and not cached we
// still report configured=true — a temporary network problem must never
// silently unlock product editing.
import { readRegistryStatic } from "@/lib/server/registry";
import { connection, NextRequest, NextResponse } from "next/server";

// must run per-request (reads env + fetches db.json), never prerendered
export async function GET(req: NextRequest) {
  await connection();
  const SID =
    process.env.SHOP_ID?.trim() ||
    (req.nextUrl.searchParams.get("cid") ?? "").trim().toUpperCase();
  if (!SID) return NextResponse.json({ configured: false });
  try {
    const db = await readRegistryStatic({ allowCache: true });
    const rec = db.shops.find((s) => s.cid === SID.toUpperCase());
    // no record yet → keep the lock closed too
    return NextResponse.json({ configured: !rec || !!rec.admin });
  } catch {
    return NextResponse.json({ configured: true });
  }
}
