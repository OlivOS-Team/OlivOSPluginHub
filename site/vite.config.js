import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 页面构建时从仓库配置文件读取 jsDelivr 镜像列表，避免在前端代码中硬编码域名列表。
const jsdelivrConfig = JSON.parse(
  readFileSync(fileURLToPath(new URL("../config/jsdelivr.json", import.meta.url)), "utf8")
);

export default defineConfig({
  plugins: [react()],
  base: "./",
  define: {
    __OLIVOS_DEFAULT_JSDELIVR__: JSON.stringify(jsdelivrConfig),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
