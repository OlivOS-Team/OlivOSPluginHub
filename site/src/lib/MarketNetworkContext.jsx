import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { FEED_SOURCE_IDS, loadRuntimeConfig } from "./marketConfig.js";
import { fetchJsonText, normalizeBundle, normalizeIndex } from "./feed.js";
import {
  getDefaultJsdelivrConfig,
  getDefaultMirrorsConfig,
  normalizeJsdelivrConfig,
  normalizeMirrorsConfig,
  probeJsdelivrDoc,
  probeMirrorsDoc,
  probeResourceUrl,
  resolveAssetDownload,
} from "./mirrors.js";
import {
  FEED_SOURCE_LABELS,
  buildSourceTransportCandidates,
  fetchFeedResource,
  getSourceDescriptors,
  joinFeedUrl,
  resolveAutoSourceOrder,
  resolveCanonicalSourceUrl,
  resolveOrderedSources,
  sourceOrderForPreference,
} from "./feedSources.js";

const FEED_SOURCE_STORAGE_KEY = "olivos-market-feed-source";
const MIRROR_SELECTION_STORAGE_KEY = "olivos-market-mirror-selection";
const JSDELIVR_SELECTION_STORAGE_KEY = "olivos-market-jsdelivr-selection";

const NetworkContext = createContext(null);

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (_error) {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (_error) {
    // 忽略无存储环境的异常
  }
}

function mirrorsDocKey(doc) {
  if (!doc) return "";
  return `${doc.updated_at}|${doc.probe.expected_sha256}|${doc.mirrors
    .map((mirror) => `${mirror.id}:${mirror.enabled ? 1 : 0}`)
    .join(",")}`;
}

function jsdelivrDocKey(doc) {
  if (!doc) return "";
  return `${doc.updated_at}|${doc.probe.expected_sha256}|${doc.mirrors
    .map((mirror) => `${mirror.id}:${mirror.host}:${mirror.enabled ? 1 : 0}`)
    .join(",")}`;
}

function autoSourceOrderFromState(state) {
  return resolveAutoSourceOrder({
    officialProbe: state.officialProbe,
    mirrorsDoc: state.mirrorsDoc,
    mirrorsProbes: state.mirrorsProbes,
    jsdelivrDoc: state.jsdelivrDoc,
    jsdelivrProbes: state.jsdelivrProbes,
  });
}

function validMirrorSelection(state, selection) {
  if (!selection || selection === "auto") return "auto";
  const exists = Array.isArray(state.mirrorsDoc?.mirrors)
    ? state.mirrorsDoc.mirrors.some(
        (mirror) => mirror.id === selection && mirror.enabled !== false
      )
    : false;
  return exists ? selection : "auto";
}

function validJsdelivrSelection(state, selection) {
  if (!selection || selection === "auto") return "auto";
  const exists = Array.isArray(state.jsdelivrDoc?.mirrors)
    ? state.jsdelivrDoc.mirrors.some(
        (mirror) => mirror.id === selection && mirror.enabled !== false
      )
    : false;
  return exists ? selection : "auto";
}

function effectiveSelectionsFor(state, sourceId) {
  const mirrorSelectable =
    (sourceId === "raw" || sourceId === "jsdelivr") && state.feedSourcePreference === sourceId;
  const jsdelivrSelectable =
    sourceId === "jsdelivr" && state.feedSourcePreference === "jsdelivr";
  return {
    mirrorSelection: mirrorSelectable ? validMirrorSelection(state, state.mirrorSelection) : "auto",
    jsdelivrSelection: jsdelivrSelectable
      ? validJsdelivrSelection(state, state.jsdelivrSelection)
      : "auto",
  };
}

async function fetchFirstConfigDoc(urls, normalizeFn) {
  let lastError = "";
  const uniqueUrls = [...new Set(urls.filter((url) => typeof url === "string" && url.trim()))];
  for (const url of uniqueUrls.slice(0, 24)) {
    try {
      const raw = await fetchJsonText(url, { timeoutMs: 8000 });
      const doc = normalizeFn(raw);
      if (doc) return { doc, url, error: "" };
      lastError = "配置格式无效";
    } catch (error) {
      lastError = error && error.message ? error.message : "请求失败";
    }
  }
  return { doc: null, url: "", error: lastError || "没有可用的配置接口" };
}

function createInitialState() {
  const mirrorsDoc = getDefaultMirrorsConfig();
  const jsdelivrDoc = getDefaultJsdelivrConfig();
  return {
    config: null,
    configSource: "",
    siteMode: "official",
    status: "loading",
    error: "",
    resolutionStage: "",
    pendingSourceId: "",
    index: null,
    activeSource: null,
    mirrorsDoc,
    mirrorsMeta: {
      source: "builtin",
      updatedAt: mirrorsDoc?.updated_at || "",
      url: "",
      error: "",
    },
    jsdelivrDoc,
    jsdelivrMeta: {
      source: "builtin",
      updatedAt: jsdelivrDoc?.updated_at || "",
      url: "",
      error: "",
    },
    mirrorsProbes: {},
    mirrorsProbeState: "idle",
    mirrorsProbedKey: "",
    mirrorsProbedAt: "",
    jsdelivrProbes: {},
    jsdelivrProbeState: "idle",
    jsdelivrProbedKey: "",
    jsdelivrProbedAt: "",
    officialProbe: null,
    officialProbeState: "idle",
    officialProbedKey: "",
    officialProbedAt: "",
    probeError: "",
    feedSourcePreference: "auto",
    mirrorSelection: "auto",
    jsdelivrSelection: "auto",
  };
}

export function MarketNetworkProvider({ children }) {
  const [state, setState] = useState(createInitialState);
  const stateRef = useRef(state);
  const initializedRef = useRef(false);
  const mirrorsProbePromiseRef = useRef(null);
  const jsdelivrProbePromiseRef = useRef(null);
  const officialProbePromiseRef = useRef(null);

  const setPartial = useCallback((patch) => {
    const previous = stateRef.current;
    const next = typeof patch === "function" ? patch(previous) : { ...previous, ...patch };
    stateRef.current = next;
    setState(next);
  }, []);

  const ensureOfficialProbed = useCallback(
    async (force = false) => {
      const current = stateRef.current;
      if (current.siteMode !== "mirror" || !current.config) return null;
      const base = current.config.feed_base;
      const mirrorProbe = current.mirrorsDoc?.probe || {};
      const timeoutMs = mirrorProbe.timeout_ms || 4000;
      const maxBytes = mirrorProbe.max_bytes || 65536;
      const expectedSha = mirrorProbe.expected_sha256 || "";
      const key = `${base}|${timeoutMs}|${maxBytes}|${expectedSha}`;
      if (
        !force &&
        current.officialProbeState === "ready" &&
        current.officialProbedKey === key
      ) {
        return current.officialProbe;
      }
      if (!force && officialProbePromiseRef.current) return officialProbePromiseRef.current;
      const promise = (async () => {
        setPartial({ officialProbeState: "probing", probeError: "" });
        try {
          const normalizedBase = base.endsWith("/") ? base : `${base}/`;
          const probeConfig = {
            timeout_ms: timeoutMs,
            max_bytes: maxBytes,
            expected_sha256: expectedSha,
          };
          let result = await probeResourceUrl(
            `${normalizedBase}probe.txt`,
            probeConfig,
            { id: "official", name: "官方源" }
          );
          if (!result.ok && result.error === "HTTP 404") {
            // 兼容尚未发布 feed/probe.txt 的旧版官方站点。
            result = await probeResourceUrl(
              `${normalizedBase}mirrors.json`,
              { timeout_ms: timeoutMs, max_bytes: maxBytes },
              { id: "official", name: "官方源" }
            );
          }
          setPartial({
            officialProbe: result,
            officialProbeState: "ready",
            officialProbedKey: key,
            officialProbedAt: new Date().toISOString(),
          });
          return result;
        } catch (error) {
          setPartial({
            officialProbeState: "error",
            probeError: error && error.message ? error.message : "官方源测速失败",
          });
          return null;
        }
      })();
      officialProbePromiseRef.current = promise;
      try {
        return await promise;
      } finally {
        if (officialProbePromiseRef.current === promise) {
          officialProbePromiseRef.current = null;
        }
      }
    },
    [setPartial]
  );

  const ensureMirrorsProbed = useCallback(
    async (force = false) => {
      const current = stateRef.current;
      if (current.siteMode !== "mirror") return {};
      const doc = current.mirrorsDoc;
      if (!doc) return {};
      const key = mirrorsDocKey(doc);
      if (
        !force &&
        current.mirrorsProbeState === "ready" &&
        current.mirrorsProbedKey === key
      ) {
        return current.mirrorsProbes;
      }
      if (!force && mirrorsProbePromiseRef.current) return mirrorsProbePromiseRef.current;
      const promise = (async () => {
        setPartial({ mirrorsProbeState: "probing", resolutionStage: "正在测速代理镜像…" });
        try {
          const results = await probeMirrorsDoc(doc);
          setPartial({
            mirrorsProbes: results,
            mirrorsProbeState: "ready",
            mirrorsProbedKey: key,
            mirrorsProbedAt: new Date().toISOString(),
            probeError: "",
            resolutionStage: "",
          });
          return results;
        } catch (error) {
          setPartial({
            mirrorsProbeState: "error",
            probeError: error && error.message ? error.message : "代理镜像测速失败",
            resolutionStage: "",
          });
          return stateRef.current.mirrorsProbes || {};
        }
      })();
      mirrorsProbePromiseRef.current = promise;
      try {
        return await promise;
      } finally {
        if (mirrorsProbePromiseRef.current === promise) {
          mirrorsProbePromiseRef.current = null;
        }
      }
    },
    [setPartial]
  );

  const ensureJsdelivrProbed = useCallback(
    async (force = false) => {
      const current = stateRef.current;
      if (current.siteMode !== "mirror") return {};
      const doc = current.jsdelivrDoc;
      if (!doc) return {};
      const key = jsdelivrDocKey(doc);
      if (
        !force &&
        current.jsdelivrProbeState === "ready" &&
        current.jsdelivrProbedKey === key
      ) {
        return current.jsdelivrProbes;
      }
      if (!force && jsdelivrProbePromiseRef.current) return jsdelivrProbePromiseRef.current;
      const promise = (async () => {
        setPartial({
          jsdelivrProbeState: "probing",
          resolutionStage: "正在测速 jsDelivr 域名…",
        });
        try {
          const results = await probeJsdelivrDoc(doc);
          setPartial({
            jsdelivrProbes: results,
            jsdelivrProbeState: "ready",
            jsdelivrProbedKey: key,
            jsdelivrProbedAt: new Date().toISOString(),
            probeError: "",
            resolutionStage: "",
          });
          return results;
        } catch (error) {
          setPartial({
            jsdelivrProbeState: "error",
            probeError: error && error.message ? error.message : "jsDelivr 域名测速失败",
            resolutionStage: "",
          });
          return stateRef.current.jsdelivrProbes || {};
        }
      })();
      jsdelivrProbePromiseRef.current = promise;
      try {
        return await promise;
      } finally {
        if (jsdelivrProbePromiseRef.current === promise) {
          jsdelivrProbePromiseRef.current = null;
        }
      }
    },
    [setPartial]
  );

  const probeRelevantLayers = useCallback(
    async (force = true) => {
      const current = stateRef.current;
      if (current.siteMode !== "mirror") return;
      const sourceId = current.activeSource?.id;
      if (!sourceId || sourceId === "official") return;
      if (sourceId === "raw") {
        await ensureMirrorsProbed(force);
        await ensureOfficialProbed(force);
      } else if (sourceId === "jsdelivr") {
        await ensureJsdelivrProbed(force);
        await ensureMirrorsProbed(force);
        await ensureOfficialProbed(force);
      } else if (sourceId === "official") {
        await ensureOfficialProbed(force);
      }
    },
    [ensureJsdelivrProbed, ensureMirrorsProbed, ensureOfficialProbed]
  );

  const refreshConfigDocs = useCallback(
    async ({ index, activeSource, config, preference, forceProbe = false } = {}) => {
      const current = stateRef.current;
      const configValue = config || current.config;
      if (!configValue || configValue.site_mode !== "mirror") return;
      const active = activeSource !== undefined ? activeSource : current.activeSource;
      const activeId = active?.id;
      if (!activeId || activeId === "official") return;
      if (configValue.mirrors_update === false) {
        if (forceProbe) await probeRelevantLayers(true);
        return;
      }
      const indexValue = index || stateRef.current.index;
      const usablePreference = preference || stateRef.current.feedSourcePreference;
      const buildUrls = (path, extraUrls = []) => {
        const urls = [];
        const add = (url) => {
          if (typeof url === "string" && url.trim() && !urls.includes(url)) urls.push(url);
        };
        for (const url of extraUrls) add(url);
        const latest = stateRef.current;
        const selections = effectiveSelectionsFor(latest, activeId);
        const sources = resolveOrderedSources({
          config: configValue,
          preference: usablePreference,
          activeSourceId: activeId,
          jsdelivrDoc: latest.jsdelivrDoc,
          sourceOrder: usablePreference === "auto" ? autoSourceOrderFromState(latest) : null,
        });
        for (const source of sources) {
          const candidates = buildSourceTransportCandidates(source, {
            mirrorDoc: latest.mirrorsDoc,
            mirrorsProbes: latest.mirrorsProbes,
            jsdelivrDoc: latest.jsdelivrDoc,
            jsdelivrProbes: latest.jsdelivrProbes,
            mirrorSelection: selections.mirrorSelection,
            jsdelivrSelection: selections.jsdelivrSelection,
          });
          for (const base of candidates) {
            add(joinFeedUrl(base, path));
          }
        }
        return urls;
      };

      // 第一层：mirrors.json
      const mirrorExtra = [];
      if (configValue.mirrors_url) mirrorExtra.push(configValue.mirrors_url);
      if (indexValue?.mirrors_url) mirrorExtra.push(indexValue.mirrors_url);
      const mirrorResult = await fetchFirstConfigDoc(
        buildUrls("mirrors.json", mirrorExtra),
        normalizeMirrorsConfig
      );
      const mirrorsBeforeKey = mirrorsDocKey(stateRef.current.mirrorsDoc);
      const mirrorsPatch = {};
      if (mirrorResult.doc) {
        mirrorsPatch.mirrorsDoc = mirrorResult.doc;
        mirrorsPatch.mirrorsMeta = {
          source: "remote",
          updatedAt: mirrorResult.doc.updated_at || "",
          url: mirrorResult.url,
          error: "",
        };
      } else {
        mirrorsPatch.mirrorsMeta = {
          ...stateRef.current.mirrorsMeta,
          error: mirrorResult.error || "更新失败",
        };
      }
      setPartial(mirrorsPatch);
      if ((mirrorResult.doc && mirrorsDocKey(mirrorResult.doc) !== mirrorsBeforeKey) || forceProbe) {
        await ensureMirrorsProbed(true);
      }

      // 第二层：jsdelivr.json（仅 jsDelivr 分支来源）
      if (activeId === "jsdelivr") {
        const jsExtra = [];
        if (indexValue?.jsdelivr_url) jsExtra.push(indexValue.jsdelivr_url);
        const jsResult = await fetchFirstConfigDoc(
          buildUrls("jsdelivr.json", jsExtra),
          normalizeJsdelivrConfig
        );
        const jsBeforeKey = jsdelivrDocKey(stateRef.current.jsdelivrDoc);
        const jsPatch = {};
        if (jsResult.doc) {
          jsPatch.jsdelivrDoc = jsResult.doc;
          jsPatch.jsdelivrMeta = {
            source: "remote",
            updatedAt: jsResult.doc.updated_at || "",
            url: jsResult.url,
            error: "",
          };
        } else {
          jsPatch.jsdelivrMeta = {
            ...stateRef.current.jsdelivrMeta,
            error: jsResult.error || "更新失败",
          };
        }
        setPartial(jsPatch);
        if ((jsResult.doc && jsdelivrDocKey(jsResult.doc) !== jsBeforeKey) || forceProbe) {
          await ensureJsdelivrProbed(true);
        }
      }
    },
    [ensureJsdelivrProbed, ensureMirrorsProbed, probeRelevantLayers, setPartial]
  );

  const loadCatalog = useCallback(
    async (preferenceOverride = null) => {
      const current = stateRef.current;
      if (!current.config) {
        setPartial({ status: "error", error: "缺少运行时配置" });
        return;
      }
      const isMirrorMode = current.siteMode === "mirror";
      const preference = isMirrorMode
        ? preferenceOverride || current.feedSourcePreference
        : "official";
      setPartial({
        status: "loading",
        error: "",
        index: null,
        activeSource: null,
        pendingSourceId: "",
        resolutionStage: isMirrorMode ? "正在决定接口来源…" : "",
      });

      if (!isMirrorMode) {
        try {
          const result = await fetchFeedResource("index.html", {
            config: current.config,
            preference: "official",
            activeSourceId: null,
            restrictSourceId: "official",
            mirrorDoc: current.mirrorsDoc,
            mirrorsProbes: current.mirrorsProbes,
            jsdelivrDoc: current.jsdelivrDoc,
            jsdelivrProbes: current.jsdelivrProbes,
            timeoutMs: 15000,
          });
          const index = normalizeIndex(result.data);
          setPartial({
            status: "ready",
            index,
            activeSource: result.source,
            pendingSourceId: "",
            error: "",
            resolutionStage: "",
          });
        } catch (error) {
          setPartial({
            status: "error",
            index: null,
            activeSource: null,
            pendingSourceId: "",
            error: error && error.message ? error.message : "网络请求失败",
            resolutionStage: "",
          });
        }
        return;
      }

      const baseOrder = sourceOrderForPreference(preference);
      let order = baseOrder;
      let result = null;
      let lastError = null;
      if (preference === "auto") {
        setPartial({ resolutionStage: "正在测速接口线路…" });
        await ensureOfficialProbed(false);
        await ensureMirrorsProbed(false);
        await ensureJsdelivrProbed(false);
        order = autoSourceOrderFromState(stateRef.current);
      } else {
        void ensureOfficialProbed(false);
      }
      for (const sourceId of order) {
        try {
          setPartial({ pendingSourceId: sourceId });
          if (preference !== "auto") {
            if (sourceId === "official") {
              await ensureOfficialProbed(false);
            } else if (sourceId === "raw") {
              await ensureMirrorsProbed(false);
            } else if (sourceId === "jsdelivr") {
              await ensureJsdelivrProbed(false);
              await ensureMirrorsProbed(false);
            }
          }
          setPartial({
            resolutionStage: `正在连接 ${FEED_SOURCE_LABELS[sourceId] || sourceId}…`,
          });
          const latest = stateRef.current;
          const selections = effectiveSelectionsFor(latest, sourceId);
          const response = await fetchFeedResource("index.html", {
            config: latest.config,
            preference: sourceId,
            activeSourceId: null,
            restrictSourceId: sourceId,
            mirrorDoc: latest.mirrorsDoc,
            mirrorsProbes: latest.mirrorsProbes,
            jsdelivrDoc: latest.jsdelivrDoc,
            jsdelivrProbes: latest.jsdelivrProbes,
            mirrorSelection: selections.mirrorSelection,
            jsdelivrSelection: selections.jsdelivrSelection,
            timeoutMs: 15000,
          });
          result = response;
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!result) {
        setPartial({
          status: "error",
          index: null,
          activeSource: null,
          pendingSourceId: "",
          error: lastError && lastError.message ? lastError.message : "网络请求失败",
          resolutionStage: "",
        });
        return;
      }
      try {
        const index = normalizeIndex(result.data);
        setPartial({
          status: "ready",
          index,
          activeSource: result.source,
          pendingSourceId: "",
          error: "",
          resolutionStage: "",
        });
        void refreshConfigDocs({
          index,
          activeSource: result.source,
          config: current.config,
          preference,
        });
      } catch (error) {
        setPartial({
          status: "error",
          index: null,
          activeSource: null,
          pendingSourceId: "",
          error: error && error.message ? error.message : "索引数据格式不符合预期",
          resolutionStage: "",
        });
      }
    },
    [ensureJsdelivrProbed, ensureMirrorsProbed, ensureOfficialProbed, refreshConfigDocs, setPartial]
  );

  useEffect(() => {
    if (initializedRef.current) return undefined;
    initializedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const config = await loadRuntimeConfig();
        if (cancelled) return;
        const isMirrorMode = config.site_mode === "mirror";
        const storedFeed = isMirrorMode ? readStorage(FEED_SOURCE_STORAGE_KEY) : null;
        const preference = isMirrorMode
          ? storedFeed === "auto" || FEED_SOURCE_IDS.includes(storedFeed)
            ? storedFeed
            : config.preferred_feed_source
          : "official";
        const storedMirror = isMirrorMode ? readStorage(MIRROR_SELECTION_STORAGE_KEY) : null;
        const mirrorSelection = isMirrorMode && storedMirror ? storedMirror : "auto";
        const storedJsdelivr = isMirrorMode ? readStorage(JSDELIVR_SELECTION_STORAGE_KEY) : null;
        const jsdelivrSelection = isMirrorMode && storedJsdelivr ? storedJsdelivr : "auto";
        setPartial({
          config,
          configSource: config.source,
          siteMode: config.site_mode,
          feedSourcePreference: preference,
          mirrorSelection,
          jsdelivrSelection,
        });
        await loadCatalog(preference);
      } catch (error) {
        if (!cancelled) {
          setPartial({
            status: "error",
            error: error && error.message ? error.message : "配置加载失败",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadCatalog, setPartial]);

  const setFeedSourcePreference = useCallback(
    (preference) => {
      if (stateRef.current.siteMode !== "mirror") return;
      if (preference !== "auto" && !FEED_SOURCE_IDS.includes(preference)) return;
      writeStorage(FEED_SOURCE_STORAGE_KEY, preference);
      setPartial({ feedSourcePreference: preference });
      void loadCatalog(preference);
    },
    [loadCatalog, setPartial]
  );

  const setMirrorSelection = useCallback(
    (selection) => {
      const current = stateRef.current;
      if (current.siteMode !== "mirror") return;
      if (typeof selection !== "string" || !selection.trim()) return;
      const next = selection === "auto" ? "auto" : validMirrorSelection(current, selection);
      writeStorage(MIRROR_SELECTION_STORAGE_KEY, next);
      setPartial({ mirrorSelection: next });
    },
    [setPartial]
  );

  const setJsdelivrSelection = useCallback(
    (selection) => {
      const current = stateRef.current;
      if (current.siteMode !== "mirror") return;
      if (typeof selection !== "string" || !selection.trim()) return;
      const next =
        selection === "auto" ? "auto" : validJsdelivrSelection(current, selection);
      writeStorage(JSDELIVR_SELECTION_STORAGE_KEY, next);
      setPartial({ jsdelivrSelection: next });
    },
    [setPartial]
  );

  const reloadCatalog = useCallback(() => loadCatalog(), [loadCatalog]);
  const probeAll = useCallback(async () => {
    const current = stateRef.current;
    if (current.siteMode !== "mirror") return;
    const preference = current.feedSourcePreference;
    const autoSource = preference === "auto";
    const jsdelivrFirst =
      preference === "jsdelivr" || current.activeSource?.id === "jsdelivr";
    if (autoSource) {
      setPartial({
        officialProbe: null,
        officialProbeState: "idle",
        officialProbedKey: "",
        officialProbedAt: "",
        mirrorsProbes: {},
        mirrorsProbeState: "idle",
        mirrorsProbedKey: "",
        mirrorsProbedAt: "",
        jsdelivrProbes: {},
        jsdelivrProbeState: "idle",
        jsdelivrProbedKey: "",
        jsdelivrProbedAt: "",
        probeError: "",
      });
    }
    if (jsdelivrFirst) {
      await ensureJsdelivrProbed(true);
      await ensureMirrorsProbed(true);
      await ensureOfficialProbed(true);
    } else {
      await ensureOfficialProbed(true);
      await ensureMirrorsProbed(true);
      await ensureJsdelivrProbed(true);
    }
    if (autoSource) {
      await loadCatalog("auto");
    }
  }, [
    ensureJsdelivrProbed,
    ensureMirrorsProbed,
    ensureOfficialProbed,
    loadCatalog,
    setPartial,
  ]);
  const refreshLists = useCallback(() => {
    const current = stateRef.current;
    if (current.siteMode !== "mirror") return Promise.resolve();
    return refreshConfigDocs({
      index: current.index,
      activeSource: current.activeSource,
      config: current.config,
      preference: current.feedSourcePreference,
      forceProbe: true,
    });
  }, [refreshConfigDocs]);

  const fetchDetail = useCallback(async (namespace) => {
    const current = stateRef.current;
    const isMirrorMode = current.siteMode === "mirror";
    const preference = isMirrorMode ? current.feedSourcePreference : "official";
    const sourceId = isMirrorMode ? current.activeSource?.id || preference : "official";
    const selections = effectiveSelectionsFor(current, sourceId);
    const result = await fetchFeedResource(`plugins/${encodeURIComponent(namespace)}.json`, {
      config: current.config,
      preference,
      activeSourceId: isMirrorMode ? current.activeSource?.id || null : null,
      restrictSourceId: isMirrorMode ? null : "official",
      sourceOrder: preference === "auto" ? autoSourceOrderFromState(current) : null,
      mirrorDoc: current.mirrorsDoc,
      mirrorsProbes: current.mirrorsProbes,
      jsdelivrDoc: current.jsdelivrDoc,
      jsdelivrProbes: current.jsdelivrProbes,
      mirrorSelection: selections.mirrorSelection,
      jsdelivrSelection: selections.jsdelivrSelection,
      timeoutMs: 12000,
    });
    if (!result.data || typeof result.data !== "object") {
      throw new Error("详情数据格式不符合预期");
    }
    return result.data;
  }, []);

  const fetchBundleDetail = useCallback(async (bundleId) => {
    const current = stateRef.current;
    const isMirrorMode = current.siteMode === "mirror";
    const preference = isMirrorMode ? current.feedSourcePreference : "official";
    const sourceId = isMirrorMode ? current.activeSource?.id || preference : "official";
    const selections = effectiveSelectionsFor(current, sourceId);
    const result = await fetchFeedResource(`bundles/${encodeURIComponent(bundleId)}.json`, {
      config: current.config,
      preference,
      activeSourceId: isMirrorMode ? current.activeSource?.id || null : null,
      restrictSourceId: isMirrorMode ? null : "official",
      sourceOrder: preference === "auto" ? autoSourceOrderFromState(current) : null,
      mirrorDoc: current.mirrorsDoc,
      mirrorsProbes: current.mirrorsProbes,
      jsdelivrDoc: current.jsdelivrDoc,
      jsdelivrProbes: current.jsdelivrProbes,
      mirrorSelection: selections.mirrorSelection,
      jsdelivrSelection: selections.jsdelivrSelection,
      timeoutMs: 12000,
    });
    if (!result.data || typeof result.data !== "object") {
      throw new Error("组合包详情数据格式不符合预期");
    }
    return normalizeBundle(result.data);
  }, []);

  const resolveDownloadAsset = useCallback((asset) => {
    const current = stateRef.current;
    const activeId = current.activeSource?.id;
    if (
      current.siteMode !== "mirror" ||
      !activeId ||
      activeId === "official"
    ) {
      return resolveAssetDownload(asset, { mirrorDoc: null, probes: {}, selection: "direct" });
    }
    const selections = effectiveSelectionsFor(current, activeId);
    return resolveAssetDownload(asset, {
      mirrorDoc: current.mirrorsDoc,
      probes: current.mirrorsProbes,
      selection: selections.mirrorSelection,
    });
  }, []);

  const sourceDescriptors = useMemo(
    () => getSourceDescriptors(state.config || { feed_base: "./api/v1/feed/" }, state.jsdelivrDoc),
    [state.config, state.jsdelivrDoc]
  );

  const apiUrl = useMemo(() => {
    const base = resolveCanonicalSourceUrl(
      state.activeSource,
      state.config || { feed_base: "./api/v1/feed/" }
    );
    try {
      return new URL(base, window.location.href).href;
    } catch (_error) {
      return base;
    }
  }, [state.activeSource, state.config]);

  const value = {
    ...state,
    apiUrl,
    activeSourceId: state.activeSource ? state.activeSource.id : "",
    sourceDescriptors,
    probing:
      state.officialProbeState === "probing" ||
      state.mirrorsProbeState === "probing" ||
      state.jsdelivrProbeState === "probing",
    reloadCatalog,
    setFeedSourcePreference,
    setMirrorSelection,
    setJsdelivrSelection,
    refreshLists,
    probeAll,
    fetchDetail,
    fetchBundleDetail,
    resolveDownloadAsset,
  };

  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export function useMarketNetwork() {
  const context = useContext(NetworkContext);
  if (!context) throw new Error("useMarketNetwork 必须在 MarketNetworkProvider 内使用");
  return context;
}
