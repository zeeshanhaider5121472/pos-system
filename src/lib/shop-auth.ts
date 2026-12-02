"use client";
// Client-side helper for the shop-owner admin lock.
// Credentials are PER SHOP, set by the owner in /admin and stored hashed in
// data/db.json. The shop this install belongs to comes from the activated
// license (cid) — the server also accepts an explicit SHOP_ID env override.
// /api/shop/login verifies them server-side, so no password ships in the JS
// bundle. The unlocked flag lives in sessionStorage: it survives reloads but
// is cleared when the tab/browser is closed, or when the owner presses
// "Log out Admin".
import { getLicense } from "./license";
import { useEffect, useState } from "react";

const KEY = "shop_admin_unlocked";
export const SHOP_LOCK_EVENT = "shoplockchange";

export type ShopLoginResult = "ok" | "wrong" | "not_configured" | "offline";

export function isShopUnlocked(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function broadcast() {
  window.dispatchEvent(new Event(SHOP_LOCK_EVENT));
}

export function markShopUnlocked() {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    /* ignore */
  }
  broadcast();
}

export function lockShop() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  broadcast();
}

export async function shopLogin(
  shopId: string,
  password: string,
): Promise<ShopLoginResult> {
  try {
    const lic = await getLicense();
    const r = await fetch("/api/shop/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shopId, password, cid: lic?.cid ?? "" }),
    });
    if (r.ok) {
      markShopUnlocked();
      return "ok";
    }
    if (r.status === 401) return "wrong";
    if (r.status === 503) return "not_configured";
    return "offline";
  } catch {
    return "offline";
  }
}

export async function shopLogout() {
  lockShop();
  try {
    await fetch("/api/shop/logout", { method: "POST" });
  } catch {
    /* offline is fine — sessionStorage flag is already cleared */
  }
}

/** true when the shop admin lock is active (a shop is resolved — from the
 *  license cid or SHOP_ID — AND that shop has login credentials in db.json) */
export function useShopLockConfigured() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const lic = await getLicense();
        const r = await fetch(
          `/api/shop/status?cid=${encodeURIComponent(lic?.cid ?? "")}`,
        );
        const j = await r.json();
        if (live) setConfigured(Boolean(j?.configured));
      } catch {
        if (live) setConfigured(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return configured; // null = still checking, false = lock off, true = lock on
}

/** reactive unlocked state, synced across components via the lock event */
export function useShopUnlocked() {
  const [unlocked, setUnlocked] = useState(false);
  useEffect(() => {
    const sync = () => setUnlocked(isShopUnlocked());
    sync();
    window.addEventListener(SHOP_LOCK_EVENT, sync);
    return () => window.removeEventListener(SHOP_LOCK_EVENT, sync);
  }, []);
  return unlocked;
}
