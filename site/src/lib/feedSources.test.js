import test from "node:test";
import assert from "node:assert/strict";

import {
  buildSourceTransportCandidates,
  fetchFeedResource,
  getSourceDescriptors,
  joinFeedUrl,
  resolveAutoSourceOrder,
  resolveOrderedSources,
  sourceOrderForPreference,
} from "./feedSources.js";
import { normalizeJsdelivrConfig, normalizeMirrorsConfig } from "./mirrors.js";

const HELLO_SHA = "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9";

function mirrorDoc() {
  return normalizeMirrorsConfig({
    schema_version: 1,
    updated_at: "2026-12-22T00:00:00Z",
    probe: {
      github_raw_target: "https://raw.githubusercontent.com/a/b/main/probe.txt",
      github_release_target: "https://github.com/a/b/releases/download/v1/probe.bin",
      expected_sha256: HELLO_SHA,
      max_bytes: 4096,
      timeout_ms: 4000,
    },
    mirrors: [
      {
        id: "direct",
        name: "Direct",
        type: "direct",
        applies_to: ["github.com", "raw.githubusercontent.com"],
        cors_hint: "raw_only",
        region: "global",
        priority: 100,
        enabled: true,
      },
      {
        id: "gh-proxy-com",
        name: "GH-Proxy",
        type: "prefix",
        base_url: "https://gh-proxy.com/",
        applies_to: ["github.com", "raw.githubusercontent.com"],
        cors_hint: "supported",
        region: "cn",
        priority: 10,
        enabled: true,
      },
    ],
  });
}

function jsdelivrDoc() {
  return normalizeJsdelivrConfig({
    schema_version: 1,
    updated_at: "2026-12-22T00:00:00Z",
    feed_base_template: "https://{host}/gh/OlivOS-Team/OlivOSPluginHub@market-index-jsdelivr/api/v1/feed/",
    probe: {
      url_template: "https://{host}/gh/OlivOS-Team/OlivOSPluginHub@main/config/probe.txt",
      expected_sha256: HELLO_SHA,
      max_bytes: 4096,
      timeout_ms: 4000,
    },
    mirrors: [
      { id: "jsdelivr-cdn", name: "CDN", host: "cdn.jsdelivr.net", region: "global", priority: 10, enabled: true },
      { id: "jsdelivr-gcore", name: "GCore", host: "gcore.jsdelivr.net", region: "global", priority: 20, enabled: true },
    ],
  });
}

test("sourceOrderForPreference respects auto and manual ordering", () => {
  assert.deepEqual(sourceOrderForPreference("auto"), ["official", "raw", "jsdelivr"]);
  assert.deepEqual(sourceOrderForPreference("jsdelivr"), ["jsdelivr", "official", "raw"]);
  assert.deepEqual(sourceOrderForPreference("unknown"), ["official", "raw", "jsdelivr"]);
});

test("resolveAutoSourceOrder chooses the fastest healthy source across all three sources", () => {
  const order = resolveAutoSourceOrder({
    officialProbe: { ok: true, rtt_ms: 180 },
    mirrorsDoc: mirrorDoc(),
    mirrorsProbes: { "gh-proxy-com": { ok: true, rtt_ms: 120 } },
    jsdelivrDoc: jsdelivrDoc(),
    jsdelivrProbes: {
      "jsdelivr-cdn": { ok: true, rtt_ms: 150 },
      "jsdelivr-gcore": { ok: false, error: "Timeout" },
    },
  });
  assert.deepEqual(order, ["raw", "jsdelivr", "official"]);
});

test("resolveAutoSourceOrder falls back healthy, then unprobed, then failed sources", () => {
  const order = resolveAutoSourceOrder({
    officialProbe: { ok: false, error: "Timeout" },
    mirrorsDoc: mirrorDoc(),
    mirrorsProbes: {},
    jsdelivrDoc: jsdelivrDoc(),
    jsdelivrProbes: {
      "jsdelivr-cdn": { ok: false, error: "Timeout" },
      "jsdelivr-gcore": { ok: false, error: "Timeout" },
    },
  });
  assert.deepEqual(order, ["raw", "official", "jsdelivr"]);
});

test("resolveOrderedSources honors explicit sourceOrder and keeps active source first", () => {
  const config = { feed_base: "./api/v1/feed/" };
  const ordered = resolveOrderedSources({
    config,
    preference: "auto",
    sourceOrder: ["jsdelivr", "raw", "official"],
  });
  assert.deepEqual(ordered.map((item) => item.id), ["jsdelivr", "raw", "official"]);
  const withActive = resolveOrderedSources({
    config,
    preference: "auto",
    activeSourceId: "raw",
    sourceOrder: ["jsdelivr", "raw", "official"],
  });
  assert.deepEqual(withActive.map((item) => item.id), ["raw", "jsdelivr", "official"]);
});

test("joinFeedUrl and getSourceDescriptors produce expected bases", () => {
  assert.equal(joinFeedUrl("https://a.example/feed", "plugins/X.json"), "https://a.example/feed/plugins/X.json");
  assert.equal(joinFeedUrl("./api/v1/feed/", "mirrors.json"), "./api/v1/feed/mirrors.json");
  const config = { feed_base: "./api/v1/feed/" };
  const descriptors = getSourceDescriptors(config, jsdelivrDoc());
  assert.equal(descriptors.official.baseUrl, "./api/v1/feed/");
  assert.equal(descriptors.raw.baseUrl, "https://raw.githubusercontent.com/OlivOS-Team/OlivOSPluginHub/market-index/api/v1/feed/");
  assert.equal(
    descriptors.jsdelivr.baseUrl,
    "https://cdn.jsdelivr.net/gh/OlivOS-Team/OlivOSPluginHub@market-index-jsdelivr/api/v1/feed/"
  );
});

test("buildSourceTransportCandidates handles official, raw proxies and jsdelivr hosts", () => {
  const config = { feed_base: "./api/v1/feed/" };
  const descriptors = getSourceDescriptors(config, jsdelivrDoc());
  const md = mirrorDoc();
  const jd = jsdelivrDoc();
  assert.deepEqual(buildSourceTransportCandidates(descriptors.official, {}), ["./api/v1/feed/"]);
  const rawCandidates = buildSourceTransportCandidates(descriptors.raw, {
    mirrorDoc: md,
    mirrorsProbes: { "gh-proxy-com": { ok: true, rtt_ms: 20 } },
    jsdelivrDoc: jd,
    jsdelivrProbes: {},
  });
  assert.equal(rawCandidates[0], "https://gh-proxy.com/https://raw.githubusercontent.com/OlivOS-Team/OlivOSPluginHub/market-index/api/v1/feed/");
  assert.equal(rawCandidates.includes(descriptors.raw.baseUrl), true);
  const jsCandidates = buildSourceTransportCandidates(descriptors.jsdelivr, {
    jsdelivrDoc: jd,
    jsdelivrProbes: { "jsdelivr-gcore": { ok: true, rtt_ms: 10 } },
  });
  assert.equal(jsCandidates[0], "https://gcore.jsdelivr.net/gh/OlivOS-Team/OlivOSPluginHub@market-index-jsdelivr/api/v1/feed/");
  assert.equal(jsCandidates.length, 2);
});

test("buildSourceTransportCandidates prioritizes manual mirror/jsDelivr selections", () => {
  const config = { feed_base: "./api/v1/feed/" };
  const descriptors = getSourceDescriptors(config, jsdelivrDoc());
  const md = mirrorDoc();
  const jd = jsdelivrDoc();
  const rawManual = buildSourceTransportCandidates(descriptors.raw, {
    mirrorDoc: md,
    mirrorsProbes: { "gh-proxy-com": { ok: true, rtt_ms: 20 } },
    mirrorSelection: "direct",
  });
  assert.equal(rawManual[0], descriptors.raw.baseUrl);
  const jsManual = buildSourceTransportCandidates(descriptors.jsdelivr, {
    jsdelivrDoc: jd,
    jsdelivrProbes: { "jsdelivr-cdn": { ok: true, rtt_ms: 10 } },
    jsdelivrSelection: "jsdelivr-gcore",
  });
  assert.equal(jsManual[0], "https://gcore.jsdelivr.net/gh/OlivOS-Team/OlivOSPluginHub@market-index-jsdelivr/api/v1/feed/");
});

test("fetchFeedResource falls back from official to raw to jsdelivr", async () => {
  const config = { feed_base: "./api/v1/feed/" };
  const md = mirrorDoc();
  const jd = jsdelivrDoc();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.startsWith("https://cdn.jsdelivr.net/")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ schema_version: 1, plugins: [] }) };
    }
    return { ok: false, status: 503, text: async () => "" };
  };
  const result = await fetchFeedResource("index.html", {
    config,
    preference: "auto",
    mirrorDoc: md,
    mirrorsProbes: {},
    jsdelivrDoc: jd,
    jsdelivrProbes: {},
    fetchImpl,
  });
  assert.equal(result.source.id, "jsdelivr");
  assert.equal(result.data.schema_version, 1);
  assert.equal(calls[0], "./api/v1/feed/index.html");
  assert.equal(calls.some((url) => url.startsWith("https://raw.githubusercontent.com/") || url.startsWith("https://gh-proxy.com/")), true);
});

test("fetchFeedResource prioritizes active source and throws when all fail", async () => {
  const config = { feed_base: "./api/v1/feed/" };
  const md = mirrorDoc();
  const orders = [];
  const fetchImpl = async (url) => {
    orders.push(url);
    if (url.startsWith("https://gh-proxy.com/") || url.startsWith("https://raw.githubusercontent.com/")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ schema_version: 1, plugins: [{ namespace: "Raw" }] }) };
    }
    return { ok: false, status: 500, text: async () => "" };
  };
  const result = await fetchFeedResource("index.html", {
    config,
    preference: "auto",
    activeSourceId: "raw",
    mirrorDoc: md,
    mirrorsProbes: {},
    jsdelivrDoc: jsdelivrDoc(),
    jsdelivrProbes: {},
    fetchImpl,
  });
  assert.equal(result.source.id, "raw");
  assert.equal(orders[0].startsWith("https://gh-proxy.com/") || orders[0].startsWith("https://raw.githubusercontent.com/"), true);

  await assert.rejects(
    () =>
      fetchFeedResource("index.html", {
        config,
        preference: "official",
        mirrorDoc: md,
        jsdelivrDoc: jsdelivrDoc(),
        fetchImpl: async () => ({ ok: false, status: 500, text: async () => "" }),
      }),
    /无法读取插件市场接口/
  );
});
