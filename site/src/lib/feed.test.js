import test from "node:test";
import assert from "node:assert/strict";

import {
  CATEGORIES,
  CATEGORY_LABELS,
  TAG_LABELS,
  buildSearchText,
  filterPlugins,
  formatTagLabel,
  isCategoryTag,
  normalizeCategory,
  normalizePlugin,
  resolvePluginCategories,
} from "./feed.js";
import { parseListFilters } from "./router.js";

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
