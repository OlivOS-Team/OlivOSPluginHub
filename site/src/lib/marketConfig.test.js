import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_FEED_BASE,
  loadRuntimeConfig,
  normalizeConfigUrl,
  normalizeFeedBase,
  validateRuntimeConfig,
} from "./marketConfig.js";

test("normalizeFeedBase accepts relative and https bases only", () => {
  assert.equal(normalizeFeedBase(DEFAULT_FEED_BASE), "api/v1/feed/");
  assert.equal(normalizeFeedBase("./api/v1/feed"), "./api/v1/feed/");
  assert.equal(normalizeFeedBase("https://plugin.olivos.run/api/v1/feed"), "https://plugin.olivos.run/api/v1/feed/");
  assert.equal(normalizeFeedBase("http://plugin.olivos.run/api/v1/feed/"), null);
  assert.equal(normalizeFeedBase("javascript:alert(1)"), null);
  assert.equal(normalizeFeedBase("https://user:pass@example.com/feed/"), null);
  assert.equal(normalizeFeedBase(""), null);
});

test("normalizeConfigUrl validates optional mirror override urls", () => {
  assert.equal(normalizeConfigUrl(""), "");
  assert.equal(normalizeConfigUrl("https://plugin.olivos.run/api/v1/feed/mirrors.json"), "https://plugin.olivos.run/api/v1/feed/mirrors.json");
  assert.equal(normalizeConfigUrl("./mirrors.json"), "./mirrors.json");
  assert.equal(normalizeConfigUrl("http://plugin.olivos.run/mirrors.json"), "");
});

test("validateRuntimeConfig infers site mode and validates fields", () => {
  const official = validateRuntimeConfig({
    schema_version: 1,
    feed_base: "./api/v1/feed/",
  });
  assert.equal(official.site_mode, "official");
  assert.equal(official.preferred_feed_source, "auto");
  assert.equal(official.mirrors_update, true);

  const mirror = validateRuntimeConfig({
    schema_version: 1,
    feed_base: "https://mirror.example.com/market/api/v1/feed/",
    site_mode: "mirror",
    preferred_feed_source: "jsdelivr",
    mirrors_update: false,
  });
  assert.equal(mirror.site_mode, "mirror");
  assert.equal(mirror.preferred_feed_source, "jsdelivr");
  assert.equal(mirror.mirrors_update, false);

  assert.throws(() => validateRuntimeConfig({ schema_version: 2, feed_base: "./api/v1/feed/" }));
  assert.throws(() => validateRuntimeConfig({ schema_version: 1, feed_base: "http://example.com/feed/" }));
  assert.throws(() => validateRuntimeConfig({ schema_version: 1, feed_base: "./api/v1/feed/", site_mode: "bad" }));
  assert.throws(() => validateRuntimeConfig({ schema_version: 1, feed_base: "./api/v1/feed/", preferred_feed_source: "bad" }));
  assert.throws(() => validateRuntimeConfig({ schema_version: 1, feed_base: "./api/v1/feed/", mirrors_update: "yes" }));
});

test("loadRuntimeConfig supports inline, file, missing file and invalid file", async () => {
  const inline = await loadRuntimeConfig({
    globalObject: { __OLIVOS_MARKET_CONFIG__: { schema_version: 1, feed_base: "https://plugin.olivos.run/api/v1/feed/" } },
    fetchImpl: async () => {
      throw new Error("should not fetch");
    },
  });
  assert.equal(inline.source, "inline");
  assert.equal(inline.site_mode, "mirror");

  const file = await loadRuntimeConfig({
    globalObject: {},
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ schema_version: 1, feed_base: "https://plugin.olivos.run/api/v1/feed/", site_mode: "mirror" }),
    }),
  });
  assert.equal(file.source, "file");
  assert.equal(file.feed_base, "https://plugin.olivos.run/api/v1/feed/");

  const missing = await loadRuntimeConfig({
    globalObject: {},
    fetchImpl: async () => ({ ok: false, status: 404 }),
  });
  assert.equal(missing.source, "default");
  assert.equal(missing.feed_base, DEFAULT_FEED_BASE);
  assert.equal(missing.site_mode, "official");

  await assert.rejects(
    () =>
      loadRuntimeConfig({
        globalObject: {},
        fetchImpl: async () => ({ ok: true, status: 200, text: async () => "not json" }),
      }),
    /不是合法 JSON/
  );
});
