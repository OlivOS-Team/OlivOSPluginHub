import test from "node:test";
import assert from "node:assert/strict";

import {
  buildJsdelivrFeedBase,
  buildJsdelivrProbeUrl,
  isCorsBlockedForFrontend,
  normalizeJsdelivrConfig,
  normalizeMirrorsConfig,
  orderMirrorsByProbeHealth,
  probeJsdelivrDoc,
  probeMirrorsDoc,
  probeResourceUrl,
  resolveAssetDownload,
  resolveAutoJsdelivrEntry,
  resolveAutoMirrorEntry,
  rewriteMirrorUrl,
  sortMirrorsByRtt,
} from "./mirrors.js";

const EMPTY_SHA = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const HELLO_SHA = "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9";

function sampleMirrorsRaw() {
  return {
    schema_version: 1,
    updated_at: "2026-12-22T00:00:00Z",
    probe: {
      github_raw_target: "https://raw.githubusercontent.com/OlivOS-Team/OlivOSPluginHub/main/config/probe.txt",
      github_release_target: "https://github.com/OlivOS-Team/OlivOSPluginHub/releases/download/probe/probe.bin",
      expected_sha256: HELLO_SHA,
      max_bytes: 4096,
      timeout_ms: 4000,
    },
    mirrors: [
      {
        id: "direct",
        name: "GitHub 直连",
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
      {
        id: "custom-template",
        name: "Template",
        type: "template",
        template: "https://mirror.example.com/proxy?url={url_encoded}",
        applies_to: ["github.com"],
        cors_hint: "unknown",
        region: "custom",
        priority: 40,
        enabled: true,
      },
      {
        id: "broken-prefix",
        name: "Broken",
        type: "prefix",
        base_url: "http://insecure.example.com/",
        applies_to: ["github.com"],
        cors_hint: "supported",
        region: "cn",
        priority: 1,
        enabled: true,
      },
    ],
  };
}

function sampleJsdelivrRaw() {
  return {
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
      { id: "jsdelivr-cdn", name: "jsDelivr CDN", host: "cdn.jsdelivr.net", region: "global", priority: 10, enabled: true },
      { id: "jsdelivr-fastly", name: "Fastly", host: "fastly.jsdelivr.net", region: "global", priority: 20, enabled: true },
      { id: "bad-host", name: "Bad", host: "not a host", region: "global", priority: 30, enabled: true },
      { id: "dup-host", name: "Dup", host: "cdn.jsdelivr.net", region: "global", priority: 40, enabled: true },
    ],
  };
}

function responseWithBytes(text, { ok = true, status = 200 } = {}) {
  const bytes = new TextEncoder().encode(text);
  return {
    ok,
    status,
    body: null,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

test("normalizeMirrorsConfig validates and filters mirrors", () => {
  const doc = normalizeMirrorsConfig(sampleMirrorsRaw());
  assert.ok(doc);
  assert.deepEqual(
    doc.mirrors.map((item) => item.id),
    ["direct", "gh-proxy-com", "custom-template"]
  );
  assert.equal(doc.probe.expected_sha256, HELLO_SHA);
  assert.equal(normalizeMirrorsConfig({ ...sampleMirrorsRaw(), schema_version: 2 }), null);
  assert.equal(
    normalizeMirrorsConfig({
      ...sampleMirrorsRaw(),
      probe: { ...sampleMirrorsRaw().probe, expected_sha256: "bad" },
    }),
    null
  );
  assert.equal(
    normalizeMirrorsConfig({
      ...sampleMirrorsRaw(),
      mirrors: [{ ...sampleMirrorsRaw().mirrors[2], template: "https://x/no-placeholder" }],
    }),
    null
  );
});

test("normalizeJsdelivrConfig validates hosts and templates", () => {
  const doc = normalizeJsdelivrConfig(sampleJsdelivrRaw());
  assert.ok(doc);
  assert.deepEqual(
    doc.mirrors.map((item) => item.id),
    ["jsdelivr-cdn", "jsdelivr-fastly"]
  );
  assert.equal(buildJsdelivrFeedBase(doc, "cdn.jsdelivr.net"), "https://cdn.jsdelivr.net/gh/OlivOS-Team/OlivOSPluginHub@market-index-jsdelivr/api/v1/feed/");
  assert.equal(buildJsdelivrProbeUrl(doc, "cdn.jsdelivr.net"), "https://cdn.jsdelivr.net/gh/OlivOS-Team/OlivOSPluginHub@main/config/probe.txt");
  assert.equal(normalizeJsdelivrConfig({ ...sampleJsdelivrRaw(), feed_base_template: "https://cdn.jsdelivr.net/x/" }), null);
  assert.equal(
    normalizeJsdelivrConfig({
      ...sampleJsdelivrRaw(),
      mirrors: [{ ...sampleJsdelivrRaw().mirrors[0], host: "bad host" }],
    }),
    null
  );
});

test("rewriteMirrorUrl and CORS rules", () => {
  const origin = "https://github.com/OlivOS-Team/Demo/releases/download/v1/Demo.opk";
  assert.equal(
    rewriteMirrorUrl(origin, { type: "prefix", base_url: "https://gh-proxy.com/" }),
    `https://gh-proxy.com/${origin}`
  );
  assert.equal(
    rewriteMirrorUrl(origin, { type: "template", template: "https://m.example/?u={url_encoded}" }),
    `https://m.example/?u=${encodeURIComponent(origin)}`
  );
  assert.equal(rewriteMirrorUrl(origin, { type: "direct" }), origin);
  assert.equal(isCorsBlockedForFrontend(origin), true);
  assert.equal(isCorsBlockedForFrontend(origin, { cors_hint: "supported" }), false);
  assert.equal(isCorsBlockedForFrontend("https://raw.githubusercontent.com/a/b", { cors_hint: "raw_only" }), false);
  assert.equal(isCorsBlockedForFrontend(origin, { cors_hint: "raw_only" }), true);
  assert.equal(isCorsBlockedForFrontend(origin, { cors_hint: "blocked" }), true);
});

test("sortMirrorsByRtt applies RTT with 80ms priority band", () => {
  const mirrors = [
    { id: "a", priority: 100 },
    { id: "b", priority: 10 },
    { id: "c", priority: 0 },
    { id: "d", priority: 5 },
  ];
  const probes = {
    a: { ok: true, rtt_ms: 100 },
    b: { ok: true, rtt_ms: 150 },
    c: { ok: true, rtt_ms: 400 },
    d: { ok: false, rtt_ms: null },
  };
  const ordered = sortMirrorsByRtt(mirrors, probes).map((item) => item.id);
  assert.deepEqual(ordered, ["b", "a", "c", "d"]);
});

test("orderMirrorsByProbeHealth and auto selection prefer healthy, unprobed, then failed", () => {
  const mirrors = [
    { id: "failed", priority: 1, applies_to: ["github.com"] },
    { id: "direct", type: "direct", priority: 100, applies_to: ["github.com"] },
    { id: "healthy-slow", priority: 50, applies_to: ["github.com"] },
    { id: "healthy-fast", priority: 60, applies_to: ["github.com"] },
  ];
  const probes = {
    failed: { ok: false, error: "Timeout" },
    "healthy-slow": { ok: true, rtt_ms: 200 },
    "healthy-fast": { ok: true, rtt_ms: 20 },
  };
  assert.deepEqual(
    orderMirrorsByProbeHealth(mirrors, probes).map((item) => item.id),
    ["healthy-fast", "healthy-slow", "direct", "failed"]
  );
  const doc = { mirrors };
  assert.equal(resolveAutoMirrorEntry(doc, probes).id, "healthy-fast");
  assert.equal(
    resolveAutoMirrorEntry(doc, { ...probes, "healthy-fast": { ok: false }, "healthy-slow": { ok: false } }).id,
    "direct"
  );
  assert.equal(resolveAutoJsdelivrEntry({ mirrors: [{ id: "a", enabled: true }, { id: "b", enabled: true }] }, { b: { ok: true, rtt_ms: 5 } }).id, "b");
});

test("resolveAssetDownload chooses direct, proxy, manual, direct-only and fallback", () => {
  const mirrorDoc = normalizeMirrorsConfig(sampleMirrorsRaw());
  const origin = "https://github.com/OlivOS-Team/Demo/releases/download/v1/Demo.opk";
  const baseAsset = {
    origin_url: origin,
    direct_urls: [],
    allow_proxy_rewrite: true,
  };
  const probes = {
    "gh-proxy-com": { ok: true, rtt_ms: 30 },
    "custom-template": { ok: true, rtt_ms: 120 },
  };
  const auto = resolveAssetDownload(baseAsset, { mirrorDoc, probes, selection: "auto" });
  assert.equal(auto.url, `https://gh-proxy.com/${origin}`);
  assert.equal(auto.mirrorId, "gh-proxy-com");
  assert.equal(auto.strategy, "auto");

  const manual = resolveAssetDownload(baseAsset, { mirrorDoc, probes, selection: "custom-template" });
  assert.equal(manual.url, `https://mirror.example.com/proxy?url=${encodeURIComponent(origin)}`);

  const direct = resolveAssetDownload(baseAsset, { mirrorDoc, probes, selection: "direct" });
  assert.equal(direct.url, origin);
  assert.equal(direct.strategy, "origin");

  const directUrls = resolveAssetDownload(
    { ...baseAsset, direct_urls: ["https://cos.example.com/Demo.opk"] },
    { mirrorDoc, probes, selection: "gh-proxy-com" }
  );
  assert.equal(directUrls.url, "https://cos.example.com/Demo.opk");
  assert.equal(directUrls.strategy, "direct_url");

  const noRewrite = resolveAssetDownload(
    { ...baseAsset, allow_proxy_rewrite: false },
    { mirrorDoc, probes, selection: "auto" }
  );
  assert.equal(noRewrite.url, origin);

  const failed = resolveAssetDownload(baseAsset, {
    mirrorDoc,
    probes: { "gh-proxy-com": { ok: false, error: "Timeout" } },
    selection: "auto",
  });
  assert.equal(failed.url, origin);
  assert.equal(failed.strategy, "origin");
});

test("probeMirrorsDoc and probeJsdelivrDoc validate sha256 and rewrite hosts", async () => {
  const mirrorDoc = normalizeMirrorsConfig(sampleMirrorsRaw());
  const jsdelivrDoc = normalizeJsdelivrConfig(sampleJsdelivrRaw());
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    if (url.includes("fail")) throw new TypeError("Failed to fetch");
    if (url.includes("badsha")) return responseWithBytes("tampered");
    return responseWithBytes("hello world");
  };
  const mirrorsProbes = await probeMirrorsDoc(mirrorDoc, {
    fetchImpl,
    cryptoImpl: globalThis.crypto,
  });
  assert.equal(mirrorsProbes["gh-proxy-com"].ok, true);
  assert.equal(typeof mirrorsProbes["gh-proxy-com"].rtt_ms, "number");
  assert.equal(typeof mirrorsProbes["gh-proxy-com"].speed_bps, "number");
  assert.ok(mirrorsProbes["gh-proxy-com"].speed_bps > 0);
  assert.equal(mirrorsProbes["direct"], undefined);
  assert.equal(seen.some((url) => url.startsWith("https://gh-proxy.com/https://raw.githubusercontent.com/")), true);

  const jsProbes = await probeJsdelivrDoc(jsdelivrDoc, {
    fetchImpl,
    cryptoImpl: globalThis.crypto,
  });
  assert.equal(jsProbes["jsdelivr-cdn"].ok, true);
  assert.equal(jsProbes["jsdelivr-fastly"].ok, true);
  assert.equal(seen.some((url) => url === "https://cdn.jsdelivr.net/gh/OlivOS-Team/OlivOSPluginHub@main/config/probe.txt"), true);

  const mismatchDoc = {
    ...mirrorDoc,
    mirrors: [
      {
        id: "badsha",
        name: "Bad SHA",
        type: "prefix",
        base_url: "https://badsha.example.com/",
        applies_to: ["github.com"],
        cors_hint: "supported",
        region: "global",
        priority: 10,
        enabled: true,
      },
    ],
  };
  const mismatch = await probeMirrorsDoc(mismatchDoc, {
    fetchImpl,
    cryptoImpl: globalThis.crypto,
  });
  assert.equal(mismatch.badsha.ok, false);
  assert.equal(mismatch.badsha.error, "SHA-256 mismatch");

  const resource = await probeResourceUrl(
    "https://example.test/mirrors.json",
    { timeout_ms: 2000, max_bytes: 4096 },
    { fetchImpl: async () => responseWithBytes("hello world"), cryptoImpl: null }
  );
  assert.equal(resource.ok, true);
  assert.equal(typeof resource.rtt_ms, "number");
  assert.ok(resource.speed_bps > 0);
});
