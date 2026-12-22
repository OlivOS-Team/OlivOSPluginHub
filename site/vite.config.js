import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 页面构建时从仓库配置文件读取默认代理与 jsDelivr 域名列表，避免在前端代码中硬编码。
const readConfig = (relativePath) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8"));
const mirrorsConfig = readConfig("../config/mirrors.json");
const jsdelivrConfig = readConfig("../config/jsdelivr.json");

const SW_TEMPLATE_PATH = fileURLToPath(new URL("./pwa/sw.js", import.meta.url));
const PUBLIC_PRECACHE_PATHS = [
  "./manifest.json",
  "./favicon.png",
  "./apple-touch-icon.png",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
];

function pwaServiceWorker() {
  return {
    name: "olivos-pwa-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const template = readFileSync(SW_TEMPLATE_PATH, "utf8");
      const bundleUrls = Object.keys(bundle)
        .filter((fileName) => fileName !== "index.html" && fileName !== "sw.js")
        .sort()
        .map((fileName) => `./${fileName}`);
      const precacheUrls = ["./index.html", ...bundleUrls, ...PUBLIC_PRECACHE_PATHS];
      const version = createHash("sha256")
        .update(JSON.stringify(precacheUrls))
        .update(template)
        .digest("hex")
        .slice(0, 12);
      const source = template
        .replace("__SW_VERSION__", version)
        .replace("__SW_PRECACHE_URLS__", JSON.stringify(precacheUrls));
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), pwaServiceWorker()],
  base: "./",
  define: {
    __OLIVOS_DEFAULT_MIRRORS__: JSON.stringify(mirrorsConfig),
    __OLIVOS_DEFAULT_JSDELIVR__: JSON.stringify(jsdelivrConfig),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
