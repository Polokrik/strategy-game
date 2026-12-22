/** Installation sur l'écran d'accueil et jeu hors ligne. Chargé seulement en ligne (le fichier unique n'en a pas besoin). */
export function registerPwa(): void {
  const manifest = document.createElement("link");
  manifest.rel = "manifest";
  manifest.href = "./manifest.webmanifest";
  const touch = document.createElement("link");
  touch.rel = "apple-touch-icon";
  touch.href = "./icon-180.png";
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.href = "./icon-192.png";
  document.head.append(manifest, touch, icon);
  if ("serviceWorker" in navigator) void navigator.serviceWorker.register("./sw.js").catch(() => undefined);
}
