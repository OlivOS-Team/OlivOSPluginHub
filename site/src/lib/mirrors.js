import { isHttpsUrlText } from "./marketConfig.js";

export const RAW_FEED_BASE =
  "https://raw.githubusercontent.com/OlivOS-Team/OlivOSPluginHub/market-index/api/v1/feed/";
export const DEFAULT_JSDELIVR_FEED_BASE =
  "https://cdn.jsdelivr.net/gh/OlivOS-Team/OlivOSPluginHub@market-index-jsdelivr/api/v1/feed/";
export const RTT_PRIORITY_BAND_MS = 80;

const MIRROR_TYPES = new Set(["direct", "prefix", "template"]);
const CORS_HINTS = new Set(["supported", "blocked", "raw_only", "unknown"]);
const SHA256_RE = /^[0-9a-f]{64}$/;
const MIRROR_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const HOST_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampInt(value, min, max, fallback) {
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function getInjectedDefaultMirrors() {
  if (typeof __OLIVOS_DEFAULT_MIRRORS__ === "undefined") return null;
  return __OLIVOS_DEFAULT_MIRRORS__;
}

export function getInjectedDefaultJsdelivr() {
  if (typeof __OLIVOS_DEFAULT_JSDELIVR__ === "undefined") return null;
  return __OLIVOS_DEFAULT_JSDELIVR__;
}

function normalizeMirrorEntry(raw, seenIds) {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!MIRROR_ID_RE.test(id) || seenIds.has(id)) return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) return null;
  const type = typeof raw.type === "string" ? raw.type : "";
  if (!MIRROR_TYPES.has(type)) return null;
  let baseUrl = "";
  let template = "";
  if (type === "prefix") {
    if (!isHttpsUrlText(raw.base_url)) return null;
    baseUrl = raw.base_url.trim();
  } else if (type === "template") {
    if (!isHttpsUrlText(raw.template)) return null;
    template = raw.template.trim();
    if (!template.includes("{url}") && !template.includes("{url_encoded}")) return null;
  }
  const appliesTo = Array.isArray(raw.applies_to)
    ? raw.applies_to
        .filter((item) => typeof item === "string" && item.trim())
        .map((item) => item.trim().toLowerCase())
    : [];
  if (!appliesTo.length) return null;
  const corsHint = CORS_HINTS.has(raw.cors_hint) ? raw.cors_hint : "unknown";
  const region = typeof raw.region === "string" && raw.region.trim() ? raw.region.trim() : "global";
  const priority = clampInt(raw.priority, 0, 1000, 100);
  const enabled = typeof raw.enabled === "boolean" ? raw.enabled : true;
  const note = typeof raw.note === "string" ? raw.note : "";
  seenIds.add(id);
  return {
    id,
    name,
    type,
    base_url: baseUrl,
    template,
    applies_to: appliesTo,
    cors_hint: corsHint,
    region,
    priority,
    enabled,
    note,
  };
}

export function normalizeMirrorsConfig(raw) {
  if (!isPlainObject(raw) || raw.schema_version !== 1 || !Array.isArray(raw.mirrors)) return null;
  const probeRaw = raw.probe;
  if (!isPlainObject(probeRaw)) return null;
  const rawTarget = isHttpsUrlText(probeRaw.github_raw_target) ? probeRaw.github_raw_target.trim() : "";
  const releaseTarget = isHttpsUrlText(probeRaw.github_release_target)
    ? probeRaw.github_release_target.trim()
    : "";
  if (!rawTarget && !releaseTarget) return null;
  const expected = typeof probeRaw.expected_sha256 === "string" ? probeRaw.expected_sha256.toLowerCase() : "";
  if (!SHA256_RE.test(expected)) return null;
  const maxBytes = clampInt(probeRaw.max_bytes, 64, 65536, null);
  const timeoutMs = clampInt(probeRaw.timeout_ms, 500, 30000, null);
  if (maxBytes === null || timeoutMs === null) return null;
  const seenIds = new Set();
  const mirrors = [];
  for (const item of raw.mirrors) {
    const normalized = normalizeMirrorEntry(item, seenIds);
    if (normalized) mirrors.push(normalized);
  }
  if (!mirrors.length) return null;
  return {
    schema_version: 1,
    updated_at: typeof raw.updated_at === "string" ? raw.updated_at : "",
    probe: {
      github_raw_target: rawTarget,
      github_release_target: releaseTarget,
      expected_sha256: expected,
      max_bytes: maxBytes,
      timeout_ms: timeoutMs,
    },
    mirrors,
  };
}

export function normalizeJsdelivrConfig(raw) {
  if (
    !isPlainObject(raw) ||
    raw.schema_version !== 1 ||
    typeof raw.feed_base_template !== "string" ||
    !isHttpsUrlText(raw.feed_base_template) ||
    !raw.feed_base_template.includes("{host}") ||
    !Array.isArray(raw.mirrors)
  ) {
    return null;
  }
  const probeRaw = raw.probe;
  if (
    !isPlainObject(probeRaw) ||
    typeof probeRaw.url_template !== "string" ||
    !isHttpsUrlText(probeRaw.url_template) ||
    !probeRaw.url_template.includes("{host}")
  ) {
    return null;
  }
  const expected = typeof probeRaw.expected_sha256 === "string" ? probeRaw.expected_sha256.toLowerCase() : "";
  if (!SHA256_RE.test(expected)) return null;
  const maxBytes = clampInt(probeRaw.max_bytes, 64, 65536, null);
  const timeoutMs = clampInt(probeRaw.timeout_ms, 500, 30000, null);
  if (maxBytes === null || timeoutMs === null) return null;
  const seenIds = new Set();
  const seenHosts = new Set();
  const mirrors = [];
  for (const item of raw.mirrors) {
    if (!isPlainObject(item)) continue;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const host = typeof item.host === "string" ? item.host.trim().toLowerCase() : "";
    if (
      !MIRROR_ID_RE.test(id) ||
      !name ||
      !HOST_RE.test(host) ||
      seenIds.has(id) ||
      seenHosts.has(host)
    ) {
      continue;
    }
    const region = typeof item.region === "string" && item.region.trim() ? item.region.trim() : "global";
    const priority = clampInt(item.priority, 0, 1000, 100);
    const enabled = typeof item.enabled === "boolean" ? item.enabled : true;
    const note = typeof item.note === "string" ? item.note : "";
    seenIds.add(id);
    seenHosts.add(host);
    mirrors.push({ id, name, host, region, priority, enabled, note });
  }
  if (!mirrors.length) return null;
  return {
    schema_version: 1,
    updated_at: typeof raw.updated_at === "string" ? raw.updated_at : "",
    feed_base_template: raw.feed_base_template.replace(/\/?$/, "/"),
    probe: {
      url_template: probeRaw.url_template.trim(),
      expected_sha256: expected,
      max_bytes: maxBytes,
      timeout_ms: timeoutMs,
    },
    mirrors,
  };
}

export function getDefaultMirrorsConfig() {
  return normalizeMirrorsConfig(getInjectedDefaultMirrors());
}

export function getDefaultJsdelivrConfig() {
  return normalizeJsdelivrConfig(getInjectedDefaultJsdelivr());
}

export function rewriteMirrorUrl(originUrl, mirror) {
  if (!mirror || mirror.type === "direct") return originUrl;
  if (mirror.type === "prefix") {
    const base = String(mirror.base_url || "");
    return `${base.endsWith("/") ? base : `${base}/`}${originUrl}`;
  }
  if (mirror.type === "template") {
    return String(mirror.template || "")
      .replaceAll("{url_encoded}", encodeURIComponent(originUrl))
      .replaceAll("{url}", originUrl);
  }
  return originUrl;
}

function hostnameOf(url) {
  try {
    return new URL(url, typeof window !== "undefined" ? window.location.href : "https://example.invalid/")
      .hostname.toLowerCase();
  } catch (_error) {
    return "";
  }
}

export function isCorsBlockedForFrontend(url, mirror = null) {
  const host = hostnameOf(url);
  if (mirror) {
    if (mirror.cors_hint === "blocked") return true;
    if (mirror.cors_hint === "raw_only") return host !== "raw.githubusercontent.com";
    return false;
  }
  return (
    host === "github.com" ||
    host === "www.github.com" ||
    host === "objects.githubusercontent.com" ||
    host === "release-assets.githubusercontent.com"
  );
}

export function sortMirrorsByRtt(mirrors, probeMap = {}) {
  const withRtt = [];
  const withoutRtt = [];
  for (const mirror of Array.isArray(mirrors) ? mirrors : []) {
    const probe = probeMap && probeMap[mirror.id];
    const rtt = probe && probe.ok && typeof probe.rtt_ms === "number" && probe.rtt_ms >= 0 ? probe.rtt_ms : null;
    if (rtt !== null) withRtt.push([rtt, mirror]);
    else withoutRtt.push(mirror);
  }
  withRtt.sort(
    (a, b) =>
      a[0] - b[0] ||
      (a[1].priority ?? 100) - (b[1].priority ?? 100) ||
      String(a[1].id).localeCompare(String(b[1].id))
  );
  const ordered = [];
  let band = [];
  let anchor = null;
  const flush = () => {
    if (!band.length) return;
    band.sort(
      (a, b) =>
        (a[1].priority ?? 100) - (b[1].priority ?? 100) ||
        a[0] - b[0] ||
        String(a[1].id).localeCompare(String(b[1].id))
    );
    for (const pair of band) ordered.push(pair[1]);
    band = [];
  };
  for (const pair of withRtt) {
    if (anchor === null || pair[0] - anchor <= RTT_PRIORITY_BAND_MS) {
      if (anchor === null) anchor = pair[0];
      band.push(pair);
    } else {
      flush();
      band.push(pair);
      anchor = pair[0];
    }
  }
  flush();
  withoutRtt.sort(
    (a, b) =>
      (a.priority ?? 100) - (b.priority ?? 100) || String(a.id).localeCompare(String(b.id))
  );
  return [...ordered, ...withoutRtt];
}

export function orderMirrorsByProbeHealth(mirrors, probeMap = {}) {
  const list = Array.isArray(mirrors) ? mirrors.filter(Boolean) : [];
  if (!probeMap || Object.keys(probeMap).length === 0) {
    return sortMirrorsByRtt(list, {});
  }
  const healthy = list.filter((mirror) => probeMap[mirror.id] && probeMap[mirror.id].ok === true);
  const unprobed = list.filter((mirror) => !probeMap[mirror.id]);
  const failed = list.filter((mirror) => probeMap[mirror.id] && probeMap[mirror.id].ok !== true);
  return [
    ...sortMirrorsByRtt(healthy, probeMap),
    ...sortMirrorsByRtt(unprobed, {}),
    ...sortMirrorsByRtt(failed, {}),
  ];
}

export function resolveAutoMirrorEntry(mirrorDoc, probeMap = {}, options = {}) {
  const targetHost = options.targetHost === undefined ? "github.com" : options.targetHost;
  const mirrors = (mirrorDoc?.mirrors || []).filter(
    (mirror) =>
      mirror.enabled !== false &&
      (!targetHost ||
        (Array.isArray(mirror.applies_to) &&
          mirror.applies_to.map((item) => String(item).toLowerCase()).includes(String(targetHost).toLowerCase())))
  );
  return orderMirrorsByProbeHealth(mirrors, probeMap)[0] || null;
}

export function resolveAutoJsdelivrEntry(jsdelivrDoc, probeMap = {}) {
  const mirrors = (jsdelivrDoc?.mirrors || []).filter((mirror) => mirror.enabled !== false);
  return orderMirrorsByProbeHealth(mirrors, probeMap)[0] || null;
}

export function buildJsdelivrFeedBase(config, host) {
  if (!config || !host) return "";
  const value = String(config.feed_base_template || "").replaceAll("{host}", host);
  if (!isHttpsUrlText(value)) return "";
  return value.endsWith("/") ? value : `${value}/`;
}

export function buildJsdelivrProbeUrl(config, host) {
  if (!config || !host) return "";
  const value = String(config.probe?.url_template || "").replaceAll("{host}", host);
  return isHttpsUrlText(value) ? value : "";
}

async function readBoundedBytes(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== "function") {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) throw new Error("Response size exceeded");
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch (_error) {
          // ignore cancel errors
        }
        throw new Error("Response size exceeded");
      }
      chunks.push(chunk);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch (_error) {
      // ignore release errors
    }
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function computeSha256Hex(bytes, cryptoImpl) {
  const subtle = (cryptoImpl || (typeof crypto !== "undefined" ? crypto : null))?.subtle;
  if (!subtle) throw new Error("WebCrypto 不可用");
  const digest = await subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function probeErrorMessage(error) {
  if (!error) return "Unknown error";
  if (error.name === "AbortError") return "Timeout";
  const message = String(error.message || error);
  if (/Failed to fetch|NetworkError|Load failed|CORS/i.test(message)) {
    return "CORS / Network error";
  }
  return message;
}

async function probeUrl(url, probeCfg, { fetchImpl, cryptoImpl, name, id }) {
  const testedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), probeCfg.timeout_ms);
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const started = now();
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      try {
        await response.body?.cancel?.();
      } catch (_error) {
        // ignore cancel errors
      }
      return {
        id,
        name,
        ok: false,
        rtt_ms: null,
        speed_bps: null,
        bytes: 0,
        error: `HTTP ${response.status}`,
        tested_at: testedAt,
      };
    }
    const bytes = await readBoundedBytes(response, probeCfg.max_bytes);
    const elapsedMs = Math.max(now() - started, 0.001);
    const rtt = Math.round(elapsedMs * 10) / 10;
    const speedBps = Math.max(1, Math.round((bytes.byteLength / elapsedMs) * 1000));
    if (probeCfg.expected_sha256) {
      const sha = await computeSha256Hex(bytes, cryptoImpl);
      if (sha.toLowerCase() !== probeCfg.expected_sha256) {
        return {
          id,
          name,
          ok: false,
          rtt_ms: null,
          speed_bps: null,
          bytes: bytes.byteLength,
          error: "SHA-256 mismatch",
          tested_at: testedAt,
        };
      }
    }
    return {
      id,
      name,
      ok: true,
      rtt_ms: rtt,
      speed_bps: speedBps,
      bytes: bytes.byteLength,
      error: null,
      tested_at: testedAt,
    };
  } catch (error) {
    return {
      id,
      name,
      ok: false,
      rtt_ms: null,
      speed_bps: null,
      bytes: 0,
      error: probeErrorMessage(error),
      tested_at: testedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function probeResourceUrl(url, config = {}, options = {}) {
  const probeCfg = {
    timeout_ms: clampInt(config.timeout_ms, 500, 30000, 4000),
    max_bytes: clampInt(config.max_bytes, 64, 65536, 65536),
    expected_sha256:
      typeof config.expected_sha256 === "string" ? config.expected_sha256.toLowerCase() : "",
  };
  return probeUrl(url, probeCfg, {
    fetchImpl: options.fetchImpl || fetch,
    cryptoImpl: options.cryptoImpl || (typeof crypto !== "undefined" ? crypto : null),
    id: options.id || "resource",
    name: options.name || "resource",
  });
}

export async function probeMirrorsDoc(doc, options = {}) {
  if (!doc || !Array.isArray(doc.mirrors)) return {};
  const fetchImpl = options.fetchImpl || fetch;
  const cryptoImpl = options.cryptoImpl || (typeof crypto !== "undefined" ? crypto : null);
  const target = doc.probe.github_raw_target || doc.probe.github_release_target;
  const mirrors = doc.mirrors.filter(
    (mirror) =>
      mirror.enabled !== false &&
      mirror.type !== "direct" &&
      !isCorsBlockedForFrontend(target, mirror)
  );
  const results = await mapWithConcurrency(mirrors, 6, (mirror) =>
    probeUrl(rewriteMirrorUrl(target, mirror), doc.probe, {
      fetchImpl,
      cryptoImpl,
      id: mirror.id,
      name: mirror.name,
    })
  );
  return Object.fromEntries(results.map((item) => [item.id, item]));
}

export async function probeJsdelivrDoc(doc, options = {}) {
  if (!doc || !Array.isArray(doc.mirrors)) return {};
  const fetchImpl = options.fetchImpl || fetch;
  const cryptoImpl = options.cryptoImpl || (typeof crypto !== "undefined" ? crypto : null);
  const mirrors = doc.mirrors.filter((mirror) => mirror.enabled !== false);
  const results = await mapWithConcurrency(mirrors, 6, (mirror) =>
    probeUrl(buildJsdelivrProbeUrl(doc, mirror.host), doc.probe, {
      fetchImpl,
      cryptoImpl,
      id: mirror.id,
      name: mirror.name,
    })
  );
  return Object.fromEntries(results.map((item) => [item.id, item]));
}

export function resolveAssetDownload(asset, context = {}) {
  const { mirrorDoc = null, probes = {}, selection = "auto" } = context || {};
  const rawAsset = isPlainObject(asset) ? asset : {};
  const directUrls = Array.isArray(rawAsset.direct_urls)
    ? rawAsset.direct_urls.filter(isHttpsUrlText)
    : [];
  const originUrl = isHttpsUrlText(rawAsset.origin_url) ? rawAsset.origin_url : "";
  const directFallback = directUrls[0]
    ? { url: directUrls[0], mirrorId: null, mirrorName: "直链下载", rttMs: null, strategy: "direct_url" }
    : originUrl
      ? { url: originUrl, mirrorId: null, mirrorName: "GitHub 直连", rttMs: null, strategy: "origin" }
      : null;
  if (!directFallback) return null;
  if (directUrls.length) return directFallback;
  if (!originUrl || rawAsset.allow_proxy_rewrite !== true) return directFallback;
  const mirrors = mirrorDoc && Array.isArray(mirrorDoc.mirrors) ? mirrorDoc.mirrors : [];
  const originHost = hostnameOf(originUrl);
  const eligible = mirrors.filter(
    (mirror) =>
      mirror &&
      mirror.enabled !== false &&
      mirror.type !== "direct" &&
      Array.isArray(mirror.applies_to) &&
      mirror.applies_to.map((item) => String(item).toLowerCase()).includes(originHost) &&
      !isCorsBlockedForFrontend(originUrl, mirror)
  );
  if (!eligible.length) return directFallback;
  if (selection === "direct") return directFallback;
  if (typeof selection === "string" && selection !== "auto") {
    const chosenRaw = mirrors.find((mirror) => mirror && mirror.enabled !== false && mirror.id === selection);
    if (chosenRaw) {
      if (chosenRaw.type === "direct") return directFallback;
      const chosen = eligible.find((mirror) => mirror.id === selection);
      if (chosen) {
        const probe = probes && probes[chosen.id];
        return {
          url: rewriteMirrorUrl(originUrl, chosen),
          mirrorId: chosen.id,
          mirrorName: chosen.name,
          rttMs: probe && probe.ok && typeof probe.rtt_ms === "number" ? probe.rtt_ms : null,
          strategy: "manual",
        };
      }
    }
  }
  const hasProbes = probes && Object.keys(probes).length > 0;
  const healthy = hasProbes
    ? eligible.filter((mirror) => probes[mirror.id] && probes[mirror.id].ok === true)
    : eligible;
  if (!healthy.length) return directFallback;
  const sorted = sortMirrorsByRtt(healthy, hasProbes ? probes : {});
  const top = sorted[0];
  const probe = probes && probes[top.id];
  return {
    url: rewriteMirrorUrl(originUrl, top),
    mirrorId: top.id,
    mirrorName: top.name,
    rttMs: probe && probe.ok && typeof probe.rtt_ms === "number" ? probe.rtt_ms : null,
    strategy: "auto",
  };
}
