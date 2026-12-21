import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 页面构建时从仓库配置文件读取默认代理与 jsDelivr 域名列表，避免在前端代码中硬编码。
const readConfig = (relativePath) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8"));
const mirrorsConfig = readConfig("../config/mirrors.json");
const jsdelivrConfig = readConfig("../config/jsdelivr.json");

export default defineConfig({
  plugins: [react()],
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
