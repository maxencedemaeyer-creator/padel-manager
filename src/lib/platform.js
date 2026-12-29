// Devine le téléphone d'après le navigateur. Chrome Android masque souvent le
// modèle : en cas de doute le joueur peut changer d'onglet à la main.
export function detectPlatform() {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent || "";
  const isIOS =
    /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIOS) return "ios";
  if (!/Android/i.test(ua)) return null; // ordinateur : pas de fenêtre d'installation
  if (/SamsungBrowser|SAMSUNG|SM-[A-Z0-9]/i.test(ua)) return "samsung";
  if (/MiuiBrowser|XiaoMi|Xiaomi|Redmi|POCO|HyperOS|\bMI \w/i.test(ua)) return "xiaomi";
  if (/Pixel/i.test(ua)) return "pixel";
  return "android";
}
