// Read an image file chosen by the user, downscale it so it stays small
// enough for the local database, and return a data URL.
// PNG keeps transparency (logos); falls back to JPEG only if the PNG is huge.
export function fileToLogoDataUrl(
  file: File,
  maxDim: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("NOT_IMAGE"));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.getContext("2d")!.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        let out = c.toDataURL("image/png");
        if (out.length > 300_000) out = c.toDataURL("image/jpeg", 0.85);
        resolve(out);
      } catch (e) {
        reject(e as Error);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("BAD_IMAGE"));
    };
    img.src = url;
  });
}
