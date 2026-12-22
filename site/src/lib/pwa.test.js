import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const siteFile = (...parts) =>
  fileURLToPath(new URL(`../../${parts.join("/")}`, import.meta.url));

function readPngSize(filePath) {
  const buffer = readFileSync(filePath);
  assert.deepEqual(
    [...buffer.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
    `${filePath} 应为 PNG 文件`
  );
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

test("PWA manifest 包含可安装所需字段与图标", () => {
  const manifest = JSON.parse(readFileSync(siteFile("public", "manifest.json"), "utf8"));
  assert.equal(manifest.name, "OlivOS 插件市场");
  assert.equal(manifest.short_name, "OlivOS 市场");
  assert.equal(manifest.lang, "zh-CN");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  assert.match(manifest.theme_color, /^#[0-9a-fA-F]{6}$/);
  assert.match(manifest.background_color, /^#[0-9a-fA-F]{6}$/);
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length > 0);

  const purposeOf = (icon) => icon.purpose || "any";
  assert.ok(
    manifest.icons.some(
      (icon) => icon.sizes === "192x192" && purposeOf(icon).includes("any")
    )
  );
  assert.ok(
    manifest.icons.some(
      (icon) => icon.sizes === "512x512" && purposeOf(icon).includes("any")
    )
  );
  assert.ok(
    manifest.icons.some(
      (icon) => icon.sizes === "512x512" && purposeOf(icon).includes("maskable")
    )
  );

  for (const icon of manifest.icons) {
    assert.equal(icon.type, "image/png");
    assert.match(icon.src, /^\.\//);
    const iconPath = siteFile("public", icon.src.replace(/^\.\//, ""));
    assert.ok(existsSync(iconPath), `缺少图标文件 ${icon.src}`);
    const [width, height] = icon.sizes.split("x").map((value) => parseInt(value, 10));
    assert.deepEqual(readPngSize(iconPath), { width, height }, `${icon.src} 尺寸不符`);
  }

  const appleTouchIcon = siteFile("public", "apple-touch-icon.png");
  assert.deepEqual(readPngSize(appleTouchIcon), { width: 180, height: 180 });
});

test("index.html 声明 manifest、主题色与 iOS 主屏元数据", () => {
  const html = readFileSync(siteFile("index.html"), "utf8");
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.json">/);
  assert.match(html, /<link rel="apple-touch-icon" href="\.\/apple-touch-icon\.png">/);
  assert.match(html, /<meta name="mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="OlivOS 市场">/);
  assert.match(html, /<meta name="theme-color" content="#00A0EA" id="themeColorMeta">/);
});

test("Service Worker 模板语法有效且包含离线缓存策略", () => {
  const source = readFileSync(siteFile("pwa", "sw.js"), "utf8");
  new vm.Script(source, { filename: "sw.js" });

  assert.ok(source.includes('const SW_VERSION = "__SW_VERSION__";'));
  assert.ok(source.includes("const PRECACHE_URLS = __SW_PRECACHE_URLS__;"));
  assert.match(source, /addEventListener\("install"/);
  assert.match(source, /addEventListener\("activate"/);
  assert.match(source, /addEventListener\("fetch"/);
  assert.match(source, /skipWaiting\(\)/);
  assert.match(source, /clients\.claim\(\)/);
  assert.match(source, /\/api\/v1\/feed\//);
  assert.match(source, /probe\.txt/);
  assert.match(source, /market-config\.json/);
});

test("构建配置注入 Service Worker 预缓存清单与版本", () => {
  const config = readFileSync(siteFile("vite.config.js"), "utf8");
  assert.match(config, /pwaServiceWorker/);
  assert.match(config, /__SW_VERSION__/);
  assert.match(config, /__SW_PRECACHE_URLS__/);
  assert.match(config, /fileName: "sw\.js"/);
  const registration = readFileSync(siteFile("src", "lib", "pwa.js"), "utf8");
  assert.match(registration, /serviceWorker\.register/);
  assert.match(registration, /\.\/sw\.js/);
});
