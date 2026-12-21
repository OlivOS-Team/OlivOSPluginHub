import { fetchJsonText } from "./feed.js";
import { FEED_SOURCE_IDS, isHttpsUrlText } from "./marketConfig.js";
import {
  DEFAULT_JSDELIVR_FEED_BASE,
  RAW_FEED_BASE,
  buildJsdelivrFeedBase,
  isCorsBlockedForFrontend,
  orderMirrorsByProbeHealth,
  resolveAutoJsdelivrEntry,
  resolveAutoMirrorEntry,
  rewriteMirrorUrl,
} from "./mirrors.js";

export const OFFICIAL_SITE_URL = "https://plugin.olivos.run/";
export const OFFICIAL_FEED_URL = "https://plugin.olivos.run/api/v1/feed/";
export const OFFICIAL_REPO_URL = "https://github.com/OlivOS-Team/OlivOSPluginHub";

export const FEED_SOURCE_LABELS = {
  official: "官方源",
  raw: "官方 raw 源",
  jsdelivr: "官方 jsDelivr 源",
};

export const FEED_SOURCE_DESCRIPTIONS = {
  official: "直连官方站接口",
  raw: "官方的 raw 备用源",
  jsdelivr: "官方的 jsDelivr 备用源",
};

export function sourceOrderForPreference(preference = "auto") {
  if (FEED_SOURCE_IDS.includes(preference)) {
    return [preference, ...FEED_SOURCE_IDS.filter((id) => id !== preference)];
  }
  return [...FEED_SOURCE_IDS];
}

function healthyProbeRtt(probe) {
  return probe &&
    probe.ok === true &&
    typeof probe.rtt_ms === "number" &&
    Number.isFinite(probe.rtt_ms) &&
    probe.rtt_ms >= 0
    ? probe.rtt_ms
    : null;
}

export function getSourceProbeEntries(context = {}) {
  const {
    officialProbe = null,
    mirrorsDoc = null,
    mirrorsProbes = {},
    jsdelivrDoc = null,
    jsdelivrProbes = {},
  } = context || {};
  const rawEntry = resolveAutoMirrorEntry(mirrorsDoc, mirrorsProbes, {
    targetHost: "raw.githubusercontent.com",
  });
  const rawProbe = rawEntry ? mirrorsProbes?.[rawEntry.id] || null : null;
  const jsdelivrEntry = resolveAutoJsdelivrEntry(jsdelivrDoc, jsdelivrProbes);
  const jsdelivrProbe = jsdelivrEntry ? jsdelivrProbes?.[jsdelivrEntry.id] || null : null;
  return {
    official: { probe: officialProbe, rtt_ms: healthyProbeRtt(officialProbe) },
    raw: { probe: rawProbe, entry: rawEntry, rtt_ms: healthyProbeRtt(rawProbe) },
    jsdelivr: {
      probe: jsdelivrProbe,
      entry: jsdelivrEntry,
      rtt_ms: healthyProbeRtt(jsdelivrProbe),
    },
  };
}

export function resolveAutoSourceOrder(context = {}, baseOrder = FEED_SOURCE_IDS) {
  const order = Array.isArray(baseOrder) && baseOrder.length ? baseOrder : FEED_SOURCE_IDS;
  const entries = getSourceProbeEntries(context);
  const healthy = [];
  const unprobed = [];
  const failed = [];
  order.forEach((id, index) => {
    const entry = entries[id];
    if (!entry) return;
    if (entry.rtt_ms !== null) {
      healthy.push({ id, rtt_ms: entry.rtt_ms, index });
    } else if (entry.probe) {
      failed.push(id);
    } else {
      unprobed.push(id);
    }
  });
  healthy.sort((a, b) => a.rtt_ms - b.rtt_ms || a.index - b.index);
  return [...healthy.map((item) => item.id), ...unprobed, ...failed];
}

export function joinFeedUrl(base, path = "") {
  if (!base) return "";
  const normalizedBase = String(base).endsWith("/") ? String(base) : `${base}/`;
  const normalizedPath = String(path || "").replace(/^\/+/, "");
  return `${normalizedBase}${normalizedPath}`;
}

function getJsdelivrPrimaryHost(jsdelivrDoc) {
  const mirrors = Array.isArray(jsdelivrDoc?.mirrors) ? jsdelivrDoc.mirrors : [];
  const enabled = mirrors.filter((mirror) => mirror.enabled !== false);
  const host = enabled[0]?.host || mirrors[0]?.host || "cdn.jsdelivr.net";
  return host;
}

export function getSourceDescriptors(config, jsdelivrDoc = null) {
  const officialBase = config?.feed_base || "./api/v1/feed/";
  const jsdelivrBase =
    buildJsdelivrFeedBase(jsdelivrDoc, getJsdelivrPrimaryHost(jsdelivrDoc)) ||
    DEFAULT_JSDELIVR_FEED_BASE;
  return {
    official: {
      id: "official",
      label: FEED_SOURCE_LABELS.official,
      description: FEED_SOURCE_DESCRIPTIONS.official,
      baseUrl: officialBase,
    },
    raw: {
      id: "raw",
      label: FEED_SOURCE_LABELS.raw,
      description: FEED_SOURCE_DESCRIPTIONS.raw,
      baseUrl: RAW_FEED_BASE,
    },
    jsdelivr: {
      id: "jsdelivr",
      label: FEED_SOURCE_LABELS.jsdelivr,
      description: FEED_SOURCE_DESCRIPTIONS.jsdelivr,
      baseUrl: jsdelivrBase,
    },
  };
}

export function buildSourceTransportCandidates(source, context = {}) {
  if (!source) return [];
  const {
    mirrorDoc = null,
    mirrorsProbes = {},
    jsdelivrDoc = null,
    jsdelivrProbes = {},
    mirrorSelection = "auto",
    jsdelivrSelection = "auto",
  } = context || {};
  const moveSelectedFirst = (ordered, selection) => {
    if (!selection || selection === "auto") return ordered;
    const chosen = ordered.find((mirror) => mirror.id === selection);
    if (!chosen) return ordered;
    return [chosen, ...ordered.filter((mirror) => mirror !== chosen)];
  };
  if (source.id === "official") {
    return source.baseUrl ? [source.baseUrl] : [];
  }
  if (source.id === "raw") {
    const base = source.baseUrl || RAW_FEED_BASE;
    const mirrors = Array.isArray(mirrorDoc?.mirrors) ? mirrorDoc.mirrors : [];
    const eligible = mirrors.filter(
      (mirror) =>
        mirror.enabled !== false &&
        Array.isArray(mirror.applies_to) &&
        mirror.applies_to.map((item) => String(item).toLowerCase()).includes("raw.githubusercontent.com") &&
        !isCorsBlockedForFrontend(base, mirror)
    );
    const ordered = moveSelectedFirst(orderMirrorsByProbeHealth(eligible, mirrorsProbes || {}), mirrorSelection);
    const urls = [];
    const seen = new Set();
    const push = (url) => {
      if (isHttpsUrlText(url) && !seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    };
    for (const mirror of ordered) {
      push(rewriteMirrorUrl(base, mirror));
    }
    push(base);
    return urls;
  }
  if (source.id === "jsdelivr") {
    const doc = jsdelivrDoc;
    const mirrors = Array.isArray(doc?.mirrors) ? doc.mirrors.filter((mirror) => mirror.enabled !== false) : [];
    const ordered = moveSelectedFirst(orderMirrorsByProbeHealth(mirrors, jsdelivrProbes || {}), jsdelivrSelection);
    const urls = [];
    const seen = new Set();
    const push = (url) => {
      if (isHttpsUrlText(url) && !seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    };
    for (const mirror of ordered) {
      push(buildJsdelivrFeedBase(doc, mirror.host));
    }
    if (!urls.length) push(source.baseUrl || DEFAULT_JSDELIVR_FEED_BASE);
    return urls;
  }
  return source.baseUrl ? [source.baseUrl] : [];
}

export function resolveOrderedSources({
  config,
  preference = "auto",
  activeSourceId = null,
  jsdelivrDoc = null,
  restrictSourceId = null,
  sourceOrder = null,
}) {
  const descriptors = getSourceDescriptors(config, jsdelivrDoc);
  if (restrictSourceId) {
    return descriptors[restrictSourceId] ? [descriptors[restrictSourceId]] : [];
  }
  const order =
    Array.isArray(sourceOrder) && sourceOrder.length
      ? sourceOrder.filter((id) => descriptors[id])
      : sourceOrderForPreference(preference);
  if (activeSourceId && descriptors[activeSourceId]) {
    const filtered = order.filter((id) => id !== activeSourceId);
    return [descriptors[activeSourceId], ...filtered.map((id) => descriptors[id])];
  }
  return order.map((id) => descriptors[id]);
}

export async function fetchFeedResource(path, options = {}) {
  const {
    config,
    preference = "auto",
    activeSourceId = null,
    restrictSourceId = null,
    mirrorDoc = null,
    mirrorsProbes = {},
    jsdelivrDoc = null,
    jsdelivrProbes = {},
    mirrorSelection = "auto",
    jsdelivrSelection = "auto",
    sourceOrder = null,
    timeoutMs = 12000,
    fetchImpl,
  } = options;
  const sources = resolveOrderedSources({
    config,
    preference,
    activeSourceId,
    jsdelivrDoc,
    restrictSourceId,
    sourceOrder,
  });
  const context = {
    mirrorDoc,
    mirrorsProbes,
    jsdelivrDoc,
    jsdelivrProbes,
    mirrorSelection,
    jsdelivrSelection,
  };
  const attempts = [];
  let lastError = null;
  for (const source of sources) {
    const candidates = buildSourceTransportCandidates(source, context);
    for (const baseUrl of candidates) {
      const url = joinFeedUrl(baseUrl, path);
      if (!url) continue;
      try {
        const data = await fetchJsonText(url, { timeoutMs, fetchImpl });
        return {
          data,
          source: {
            id: source.id,
            label: source.label,
            baseUrl: source.baseUrl,
            transportUrl: url,
          },
          attempts,
        };
      } catch (error) {
        lastError = error;
        attempts.push({
          sourceId: source.id,
          url,
          error: error && error.message ? error.message : "请求失败",
        });
      }
    }
  }
  const error = new Error(
    `无法读取插件市场接口（已尝试 ${attempts.length} 个线路）${
      lastError && lastError.message ? `：${lastError.message}` : ""
    }`
  );
  error.attempts = attempts;
  throw error;
}

export function resolveCanonicalSourceUrl(source, config) {
  if (!source) return config?.feed_base || "./api/v1/feed/";
  return source.baseUrl || config?.feed_base || "./api/v1/feed/";
}
