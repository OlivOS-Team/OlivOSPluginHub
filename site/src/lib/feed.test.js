import test from "node:test";
import assert from "node:assert/strict";

import {
  BUNDLE_SCREENSHOT_LIMIT,
  CATEGORIES,
  CATEGORY_LABELS,
  DEFAULT_SORT,
  SORT_OPTIONS,
  TAG_LABELS,
  buildSearchText,
  collectBundleScreenshots,
  filterPlugins,
  formatDate,
  formatDateTime,
  formatTagLabel,
  isCategoryTag,
  normalizeCategory,
  normalizePlugin,
  resolvePluginCategories,
  sortPlugins,
} from "./feed.js";
import { hashForFilters, parseListFilters } from "./router.js";

test("category display labels align with OlivOS wording", () => {
  assert.deepEqual(CATEGORIES, [
    { id: "core", label: "核心与前置" },
    { id: "trpg", label: "跑团与骰点" },
    { id: "utility", label: "实用工具" },
    { id: "entertainment", label: "娱乐互动" },
    { id: "admin", label: "群管与运维" },
    { id: "adapter", label: "平台与桥接" },
    { id: "webui", label: "WebUI 扩展" },
    { id: "other", label: "其他" },
  ]);
  assert.equal(CATEGORIES.some((item) => item.id === "protocol"), false);
  assert.equal(CATEGORY_LABELS.adapter, "平台与桥接");
  assert.equal(CATEGORY_LABELS.protocol, undefined);
});

test("adapter and protocol share the platform-bridge display category", () => {
  for (const raw of [
    "adapter",
    "platform",
    "protocol",
    "平台扩展",
    "协议供应",
    "平台与桥接",
  ]) {
    assert.equal(normalizeCategory(raw), "adapter", raw);
    assert.equal(isCategoryTag(raw), true, raw);
  }
  assert.deepEqual(resolvePluginCategories("protocol", ["协议供应", "bridge"]), ["adapter"]);
  assert.deepEqual(resolvePluginCategories("协议供应", []), ["adapter"]);
});

test("legacy Chinese category names remain aliases", () => {
  const cases = [
    ["核心组件", "core"],
    ["跑团与规则", "trpg"],
    ["实用工具", "utility"],
    ["娱乐互动", "entertainment"],
    ["群管与运维", "admin"],
    ["界面增强", "webui"],
    ["其他", "other"],
  ];
  for (const [raw, expected] of cases) {
    assert.equal(normalizeCategory(raw), expected, raw);
    assert.equal(isCategoryTag(raw), true, raw);
  }
});

test("new display labels are not category aliases", () => {
  for (const raw of ["核心与前置", "跑团与骰点", "WebUI 扩展"]) {
    assert.equal(isCategoryTag(raw), false, raw);
    assert.equal(normalizeCategory(raw), raw, raw);
  }
});

test("tag display labels align with OlivOS wording", () => {
  assert.deepEqual(TAG_LABELS, {
    olivadice: "青果骰",
    olivos: "青果",
    official: "官方",
    ai: "人工智能",
    dice: "骰子",
  });
  assert.equal(formatTagLabel("olivadice"), "青果骰");
  assert.equal(formatTagLabel("ai"), "人工智能");
  assert.equal(formatTagLabel("unknown-tag"), "unknown-tag");
});

test("search text uses aligned category and tag display labels", () => {
  const plugin = normalizePlugin({
    namespace: "SearchDemo",
    name: "搜索示例",
    category: "trpg",
    tags: ["ai"],
    latest: {},
    versions: [],
  });
  const text = buildSearchText(plugin);
  assert.match(text, /跑团与骰点/);
  assert.match(text, /trpg/);
  assert.match(text, /人工智能/);
  assert.match(text, /ai/);
  assert.doesNotMatch(text, /跑团与规则/);
});

test("normalized plugins and filters treat protocol as adapter", () => {
  const plugin = normalizePlugin({
    namespace: "Proto",
    category: "protocol",
    tags: ["bridge"],
    latest: {},
    versions: [],
  });
  assert.equal(plugin.category, "adapter");
  assert.deepEqual(plugin.categories, ["adapter"]);
  assert.deepEqual(plugin.tags, ["bridge"]);
  assert.deepEqual(
    filterPlugins([plugin], { categories: ["adapter"] }).map((item) => item.namespace),
    ["Proto"],
  );
  assert.deepEqual(
    filterPlugins([plugin], { categories: ["protocol"] }).map((item) => item.namespace),
    ["Proto"],
  );
});

test("legacy protocol query parameter maps to adapter filter", () => {
  const filters = parseListFilters(new URLSearchParams("category=protocol,adapter,unknown"));
  assert.deepEqual(filters.categories, ["adapter"]);
  const legacy = parseListFilters(new URLSearchParams("category=核心组件,平台与桥接,unknown"));
  assert.deepEqual(legacy.categories, ["core", "adapter"]);
});

test("formatDate and formatDateTime render in the user's local time zone", () => {
  const iso = "2026-12-22T23:30:45Z";
  assert.equal(formatDate(iso, "Asia/Shanghai"), "2026-12-23");
  assert.equal(formatDateTime(iso, "Asia/Shanghai"), "2026-12-23 07:30");
  assert.equal(formatDate(iso, "America/Los_Angeles"), "2026-12-22");
  assert.equal(formatDateTime(iso, "America/Los_Angeles"), "2026-12-22 15:30");
  const local = new Date(iso);
  const p = (number) => String(number).padStart(2, "0");
  const localDate = `${local.getFullYear()}-${p(local.getMonth() + 1)}-${p(local.getDate())}`;
  assert.equal(formatDate(iso), localDate);
  assert.equal(formatDateTime(iso), `${localDate} ${p(local.getHours())}:${p(local.getMinutes())}`);
  assert.equal(formatDate(""), "未知");
  assert.equal(formatDateTime("invalid-date"), "invalid-date");
});

test("sort options default to published_at and include namespace sort", () => {
  assert.equal(DEFAULT_SORT, "published_at");
  assert.deepEqual(
    SORT_OPTIONS.map((item) => item.label),
    ["按发布时间", "按名称", "按包名", "按信任等级"]
  );
  assert.equal(parseListFilters(new URLSearchParams("")).sort, "published_at");
  assert.equal(parseListFilters(new URLSearchParams("sort=default")).sort, "published_at");
  assert.equal(parseListFilters(new URLSearchParams("sort=namespace")).sort, "namespace");
  assert.equal(
    hashForFilters({ q: "", categories: [], tiers: [], statuses: ["active"], tags: [], sort: "published_at", page: 1 }),
    "#/plugins"
  );
  assert.equal(
    hashForFilters({ q: "", categories: [], tiers: [], statuses: ["active"], tags: [], sort: "namespace", page: 1 }),
    "#/plugins?sort=namespace"
  );

  const plugins = [
    { namespace: "Zeta", name: "Alpha", trust_tier: "community", latest: { published_at: "2026-01-01T00:00:00Z" } },
    { namespace: "Alpha", name: "Zeta", trust_tier: "official", latest: { published_at: "2026-03-01T00:00:00Z" } },
    { namespace: "Beta", name: "Beta", trust_tier: "verified", latest: { published_at: "2026-02-01T00:00:00Z" } },
  ];
  assert.deepEqual(sortPlugins(plugins).map((item) => item.namespace), ["Alpha", "Beta", "Zeta"]);
  assert.deepEqual(sortPlugins(plugins, "namespace").map((item) => item.namespace), ["Alpha", "Beta", "Zeta"]);
  assert.deepEqual(sortPlugins(plugins, "name").map((item) => item.name), ["Alpha", "Beta", "Zeta"]);
  assert.deepEqual(sortPlugins(plugins, "trust").map((item) => item.namespace), ["Alpha", "Beta", "Zeta"]);
});

test("collectBundleScreenshots aggregates member screenshots in order", () => {
  const items = collectBundleScreenshots(
    [
      {
        namespace: "Alpha",
        name: "插件 A",
        screenshots: [
          "https://example.com/a1.png",
          "javascript:alert(1)",
          "https://example.com/a2.png",
        ],
      },
      {
        namespace: "Beta",
        name: "插件 B",
        screenshots: [
          "https://example.com/a1.png",
          "http://example.com/b0.png",
          "https://example.com/b1.png",
        ],
      },
      { namespace: "Gamma", name: "", screenshots: null },
      null,
    ],
    { limit: 10 }
  );
  assert.deepEqual(items, [
    { url: "https://example.com/a1.png", alt: "插件 A 预览图 1", caption: "插件 A 预览图 1" },
    { url: "https://example.com/a2.png", alt: "插件 A 预览图 2", caption: "插件 A 预览图 2" },
    { url: "https://example.com/b1.png", alt: "插件 B 预览图 1", caption: "插件 B 预览图 1" },
  ]);
});

test("collectBundleScreenshots applies the default limit and tolerates invalid input", () => {
  const screenshots = Array.from(
    { length: BUNDLE_SCREENSHOT_LIMIT + 6 },
    (_, indexNo) => `https://example.com/${indexNo}.png`
  );
  const items = collectBundleScreenshots([{ namespace: "Big", name: "大插件", screenshots }]);
  assert.equal(items.length, BUNDLE_SCREENSHOT_LIMIT);
  assert.equal(items[0].alt, "大插件 预览图 1");
  assert.equal(items[items.length - 1].alt, `大插件 预览图 ${BUNDLE_SCREENSHOT_LIMIT}`);
  assert.deepEqual(collectBundleScreenshots(null), []);
  assert.deepEqual(collectBundleScreenshots([{ name: "Empty", screenshots: [] }]), []);
  assert.deepEqual(
    collectBundleScreenshots([{ namespace: "FallbackName", screenshots: ["https://example.com/x.png"] }]),
    [
      {
        url: "https://example.com/x.png",
        alt: "FallbackName 预览图 1",
        caption: "FallbackName 预览图 1",
      },
    ]
  );
});
