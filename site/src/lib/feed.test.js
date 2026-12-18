import test from "node:test";
import assert from "node:assert/strict";

import {
  CATEGORIES,
  CATEGORY_LABELS,
  filterPlugins,
  normalizeCategory,
  normalizePlugin,
  resolvePluginCategories,
} from "./feed.js";
import { parseListFilters } from "./router.js";

test("platform and protocol categories merge into adapter bridge", () => {
  assert.deepEqual(CATEGORIES.find((item) => item.id === "adapter"), {
    id: "adapter",
    label: "平台与桥接",
  });
  assert.equal(CATEGORIES.some((item) => item.id === "protocol"), false);
  assert.equal(CATEGORY_LABELS.adapter, "平台与桥接");
  assert.equal(CATEGORY_LABELS.protocol, undefined);

  for (const raw of ["adapter", "platform", "protocol", "平台扩展", "协议供应", "平台与桥接"]) {
    assert.equal(normalizeCategory(raw), "adapter", raw);
  }
  assert.deepEqual(resolvePluginCategories("protocol", ["协议供应", "bridge"]), ["adapter"]);
  assert.deepEqual(resolvePluginCategories("协议供应", []), ["adapter"]);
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
});
