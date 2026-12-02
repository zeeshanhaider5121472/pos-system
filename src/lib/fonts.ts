// Font catalog for Settings → Fonts. The CSS variables come from
// next/font/google in src/app/layout.tsx (self-hosted at build time).
// Key = what is stored in the kv table; css = the variable applied to <html>.
export const EN_FONTS: Record<string, { label: string; css: string }> = {
  inter: { label: "Inter (default)", css: "var(--font-inter)" },
  poppins: { label: "Poppins", css: "var(--font-poppins)" },
  roboto: { label: "Roboto", css: "var(--font-roboto)" },
  lora: { label: "Lora (serif)", css: "var(--font-lora)" },
};
export const UR_FONTS: Record<string, { label: string; css: string }> = {
  nastaliq: { label: "Noto Nastaliq Urdu (default)", css: "var(--font-nastaliq)" },
  naskh: { label: "Noto Naskh Arabic", css: "var(--font-naskh)" },
  gulzar: { label: "Gulzar", css: "var(--font-gulzar)" },
};

export const fontCss = (
  map: Record<string, { label: string; css: string }>,
  key: unknown,
) => map[String(key ?? "")]?.css;

/** Root font size in px for each step (Settings → Font Size) */
export const FONT_SIZES: Record<string, number> = {
  xs: 14,
  sm: 16,
  md: 18,
  lg: 22,
  xl: 24,
};

/** Apply a saved fontScale value to <html>. Values <= 30 are px (new format);
 *  larger values are legacy percentages (80–140%) converted to px. */
export function applyFontScale(v: unknown) {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return;
  const px = n > 30 ? (n / 100) * 16 : n; // legacy % → px
  document.documentElement.style.fontSize = `${px}px`;
}

/** Apply the chosen font pair to <html> (falls back to the defaults). */
export function applyFonts(enKey: unknown, urKey: unknown) {
  const en = fontCss(EN_FONTS, enKey) ?? EN_FONTS.inter.css;
  const ur = fontCss(UR_FONTS, urKey) ?? UR_FONTS.nastaliq.css;
  document.documentElement.style.setProperty("--font-app", en);
  document.documentElement.style.setProperty("--font-ur-app", ur);
}
