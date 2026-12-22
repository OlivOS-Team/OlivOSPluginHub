export function registerServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const env = import.meta.env || {};
  if (!env.PROD) return;
  const register = () => {
    let swUrl;
    try {
      swUrl = new URL("./sw.js", document.baseURI).href;
    } catch (_error) {
      return;
    }
    navigator.serviceWorker.register(swUrl).catch((error) => {
      console.warn("Service Worker 注册失败：", error);
    });
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
