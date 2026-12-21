export const DEFAULT_FEED_BASE = "api/v1/feed/";
export const FEED_SOURCE_IDS = ["official", "raw", "jsdelivr"];
export const FEED_SOURCE_PREFERENCES = ["auto", ...FEED_SOURCE_IDS];
export const SITE_MODES = ["official", "mirror"];

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isHttpsUrlText(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:";
  } catch (_error) {
    return false;
  }
}

export function normalizeFeedBase(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    let url;
    try {
      url = new URL(trimmed);
    } catch (_error) {
      return null;
    }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      return null;
    }
    const path = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
    return `${url.origin}${path}`;
  }
  if (trimmed.startsWith("//") || /\s/.test(trimmed)) return null;
  return trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
}

export function normalizeConfigUrl(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.protocol !== "https:" || url.username || url.password) return "";
      return url.href;
    } catch (_error) {
      return "";
    }
  }
  if (trimmed.startsWith("//") || /\s/.test(trimmed)) return "";
  return trimmed;
}

export function validateRuntimeConfig(raw) {
  if (!isPlainObject(raw)) throw new Error("market-config.json 必须是 JSON 对象");
  if (raw.schema_version !== 1) throw new Error("market-config.json 的 schema_version 必须为 1");
  const feedBase = normalizeFeedBase(raw.feed_base === undefined ? DEFAULT_FEED_BASE : raw.feed_base);
  if (!feedBase) throw new Error("market-config.json 的 feed_base 必须是 https:// 地址或相对路径");
  let siteMode;
  if (raw.site_mode !== undefined) {
    if (!SITE_MODES.includes(raw.site_mode)) {
      throw new Error("market-config.json 的 site_mode 必须为 official 或 mirror");
    }
    siteMode = raw.site_mode;
  } else {
    siteMode = /^https:\/\//i.test(feedBase) ? "mirror" : "official";
  }
  let preferredFeedSource = "auto";
  if (raw.preferred_feed_source !== undefined) {
    if (!FEED_SOURCE_PREFERENCES.includes(raw.preferred_feed_source)) {
      throw new Error("market-config.json 的 preferred_feed_source 无效");
    }
    preferredFeedSource = raw.preferred_feed_source;
  }
  let mirrorsUrl = "";
  if (raw.mirrors_url !== undefined && raw.mirrors_url !== null && raw.mirrors_url !== "") {
    mirrorsUrl = normalizeConfigUrl(raw.mirrors_url);
    if (!mirrorsUrl) throw new Error("market-config.json 的 mirrors_url 必须是 https:// 地址或相对路径");
  }
  let mirrorsUpdate = true;
  if (raw.mirrors_update !== undefined) {
    if (typeof raw.mirrors_update !== "boolean") {
      throw new Error("market-config.json 的 mirrors_update 必须为布尔值");
    }
    mirrorsUpdate = raw.mirrors_update;
  }
  return {
    schema_version: 1,
    feed_base: feedBase,
    site_mode: siteMode,
    preferred_feed_source: preferredFeedSource,
    mirrors_url: mirrorsUrl,
    mirrors_update: mirrorsUpdate,
  };
}

function readEnv() {
  try {
    return import.meta.env || {};
  } catch (_error) {
    return {};
  }
}

export async function loadRuntimeConfig(options = {}) {
  const globalObject =
    options.globalObject || (typeof window !== "undefined" ? window : {});
  if (isPlainObject(globalObject.__OLIVOS_MARKET_CONFIG__)) {
    return {
      ...validateRuntimeConfig(globalObject.__OLIVOS_MARKET_CONFIG__),
      source: "inline",
    };
  }
  const fetchImpl = options.fetchImpl || fetch;
  let raw = null;
  let source = "default";
  let response;
  try {
    response = await fetchImpl("./market-config.json", { cache: "no-store" });
  } catch (_error) {
    response = null;
  }
  if (response) {
    if (response.ok) {
      let parsed;
      try {
        parsed = JSON.parse(await response.text());
      } catch (_error) {
        throw new Error("market-config.json 不是合法 JSON");
      }
      raw = parsed;
      source = "file";
    } else if (response.status && response.status !== 404) {
      throw new Error(`market-config.json 加载失败（HTTP ${response.status}）`);
    }
  }
  if (raw === null) {
    const env = readEnv();
    const envConfig = {};
    if (typeof env.VITE_FEED_BASE === "string" && env.VITE_FEED_BASE) {
      envConfig.feed_base = env.VITE_FEED_BASE;
    }
    if (typeof env.VITE_SITE_MODE === "string" && env.VITE_SITE_MODE) {
      envConfig.site_mode = env.VITE_SITE_MODE;
    }
    raw = {
      schema_version: 1,
      feed_base: DEFAULT_FEED_BASE,
      preferred_feed_source: "auto",
      mirrors_update: true,
      ...envConfig,
    };
  }
  return { ...validateRuntimeConfig(raw), source };
}
