/* OlivOS 插件市场 Service Worker
 * 构建时由 site/vite.config.js 注入缓存版本与预缓存清单。
 * 缓存策略：
 * - 页面导航：网络优先，离线回退到预缓存的 index.html；
 * - 带 hash 的构建资源（assets/）：缓存优先；
 * - 同源其他静态文件：stale-while-revalidate；
 * - market-config.json 与插件市场接口（含跨域的官方 raw/jsDelivr 源）：网络优先，离线回退缓存；
 * - 测速探针与 Release/OPK 下载不拦截。
 */
const SW_VERSION = "__SW_VERSION__";
const PRECACHE_URLS = __SW_PRECACHE_URLS__;

const CACHE_PREFIX = "olivos-market-";
const STATIC_CACHE = `${CACHE_PREFIX}static-${SW_VERSION}`;
const FEED_CACHE = `${CACHE_PREFIX}feed-${SW_VERSION}`;
const NETWORK_TIMEOUT_MS = 8000;
const NAVIGATION_TIMEOUT_MS = 6000;

const scopeBase = new URL("./", self.location.href);
const indexUrl = new URL("index.html", scopeBase).href;
const assetsPath = new URL("assets/", scopeBase).pathname;

function resolveUrl(path) {
  return new URL(path, scopeBase).href;
}

function decodeHref(url) {
  try {
    return decodeURIComponent(url.href);
  } catch (_error) {
    return url.href;
  }
}

function isProbeRequest(url) {
  const href = decodeHref(url).toLowerCase();
  return (
    href.includes("/probe.txt") ||
    href.includes("/probe.bin") ||
    href.includes("/probe.json")
  );
}

function isFeedRequest(url) {
  if (isProbeRequest(url)) return false;
  return decodeHref(url).includes("/api/v1/feed/");
}

function isAppNavigation(url) {
  if (url.origin !== self.location.origin) return false;
  return (
    url.pathname === scopeBase.pathname ||
    url.pathname === new URL("index.html", scopeBase).pathname
  );
}

function isHashedAsset(url) {
  return url.pathname.startsWith(assetsPath);
}

function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function precache() {
  const cache = await caches.open(STATIC_CACHE);
  const urls = [...new Set(PRECACHE_URLS.map(resolveUrl))];
  await Promise.all(
    urls.map(async (url) => {
      try {
        const response = await fetch(url, { cache: "no-cache" });
        if (response && response.ok) {
          await cache.put(url, response);
        }
      } catch (_error) {
        // 单个资源预缓存失败不阻塞安装，运行时仍会按需缓存
      }
    })
  );
}

async function handleNavigation(request) {
  const cache = await caches.open(STATIC_CACHE);
  try {
    const response = await fetchWithTimeout(request, NAVIGATION_TIMEOUT_MS);
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (response && response.ok && contentType.includes("text/html")) {
      try {
        await cache.put(indexUrl, response.clone());
      } catch (_error) {
        // 忽略缓存失败
      }
    }
    return response;
  } catch (error) {
    const cached =
      (await cache.match(indexUrl, { ignoreVary: true })) ||
      (await cache.match(request, { ignoreVary: true }));
    if (cached) return cached;
    throw error;
  }
}

async function networkFirst(request, cacheName, timeoutMs = NETWORK_TIMEOUT_MS) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetchWithTimeout(request, timeoutMs);
    if (response && response.ok) {
      try {
        await cache.put(request, response.clone());
      } catch (_error) {
        // 忽略无法缓存的响应（如 Vary: *）
      }
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;
    throw error;
  }
}

function cacheFirst(event, request) {
  event.respondWith(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(request, { ignoreVary: true });
      if (cached) return cached;
      const response = await fetch(request);
      if (response && response.ok) {
        try {
          await cache.put(request, response.clone());
        } catch (_error) {
          // 忽略缓存失败
        }
      }
      return response;
    })()
  );
}

function staleWhileRevalidate(event, request) {
  let cachePromise = null;
  const getCache = () => {
    if (!cachePromise) cachePromise = caches.open(STATIC_CACHE);
    return cachePromise;
  };
  const networkPromise = fetch(request)
    .then(async (response) => {
      if (response && response.ok) {
        try {
          const cache = await getCache();
          await cache.put(request, response.clone());
        } catch (_error) {
          // 忽略缓存失败
        }
      }
      return response;
    })
    .catch(() => null);
  event.waitUntil(networkPromise);
  event.respondWith(
    (async () => {
      const cache = await getCache();
      const cached = await cache.match(request, { ignoreVary: true });
      if (cached) return cached;
      const response = await networkPromise;
      if (response) return response;
      throw new TypeError("Network request failed");
    })()
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    precache().then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const keep = new Set([STATIC_CACHE, FEED_CACHE]);
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && !keep.has(key))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch (_error) {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (isProbeRequest(url)) return;

  if (request.mode === "navigate") {
    if (isAppNavigation(url)) {
      event.respondWith(handleNavigation(request));
    }
    return;
  }

  if (request.headers.has("range")) return;

  if (url.origin === self.location.origin) {
    if (!url.pathname.startsWith(scopeBase.pathname)) return;
    if (url.pathname.endsWith("/market-config.json")) {
      event.respondWith(networkFirst(request, STATIC_CACHE));
      return;
    }
    if (isFeedRequest(url)) {
      event.respondWith(networkFirst(request, FEED_CACHE));
      return;
    }
    if (isHashedAsset(url)) {
      cacheFirst(event, request);
      return;
    }
    staleWhileRevalidate(event, request);
    return;
  }

  if (isFeedRequest(url)) {
    event.respondWith(networkFirst(request, FEED_CACHE));
  }
});
