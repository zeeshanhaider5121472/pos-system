"use client";
// Small client hook: true while the license forbids editing (grace/locked).
// The license is re-verified offline on every mount — cheap (local read +
// one Ed25519 signature check) and always fresh.
import { canSell, evaluateLicense } from "./license";
import { useEffect, useState } from "react";

export function useReadOnly() {
  const [ro, setRo] = useState(false);
  useEffect(() => {
    let live = true;
    evaluateLicense().then((r) => live && setRo(!canSell(r.state)));
    return () => {
      live = false;
    };
  }, []);
  return ro;
}
