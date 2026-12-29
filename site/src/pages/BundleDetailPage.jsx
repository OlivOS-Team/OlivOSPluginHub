import { useEffect, useMemo, useState } from "react";
import {
  BUNDLE_SCREENSHOT_LIMIT,
  CATEGORY_LABELS,
  DEFAULT_SORT,
  STATUS_LABELS,
  collectBundleScreenshots,
  formatTagLabel,
  isCategoryTag,
  resolveBundleMembers,
  resolveLatestStableDownload,
  safeUrl,
} from "../lib/feed.js";
import { hashForFilters, navigate } from "../lib/router.js";
import { useMarketNetwork } from "../lib/MarketNetworkContext.jsx";
import { ExternalLink, StateBox, TrustBadge } from "../components/Common.jsx";
import StarMapTrigger from "../components/StarMapTrigger.jsx";
import StarMapModal from "../components/StarMapModal.jsx";
import ScreenshotGallery from "../components/ScreenshotGallery.jsx";

const bundleDetailCache = new Map();
const memberDetailCache = new Map();
const bundleScreenshotCache = new Map();

function filterHref(overrides) {
  return hashForFilters({
    q: "",
    categories: [],
    tiers: [],
    statuses: ["active"],
    tags: [],
    sort: DEFAULT_SORT,
    page: 1,
    ...overrides,
  });
}

function BundleSection({ title, children }) {
  return (
    <section className="detail-card detail-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export default function BundleDetailPage({ index, bundleId }) {
  const { fetchBundleDetail, fetchDetail, resolveDownloadAsset, activeSourceId } = useMarketNetwork();
  const summary = index.bundles.find((item) => item.bundle_id === bundleId) || null;
  const pluginsByNamespace = useMemo(
    () => new Map(index.plugins.map((plugin) => [plugin.namespace, plugin])),
    [index.plugins]
  );
  const memberNamespaces = useMemo(
    () =>
      summary && Array.isArray(summary.plugins)
        ? summary.plugins
            .map((ref) => (typeof ref === "string" ? ref : ref && ref.namespace))
            .filter((namespace) => typeof namespace === "string" && namespace)
        : [],
    [summary]
  );
  const memberNamespaceKey = memberNamespaces.join(",");
  const [state, setState] = useState({ status: "idle", detail: null, error: "" });
  const [reloadKey, setReloadKey] = useState(0);
  const [starMapOpen, setStarMapOpen] = useState(false);
  const [memberScreenshots, setMemberScreenshots] = useState([]);
  const cacheKey = `${activeSourceId || "default"}:${bundleId}`;

  useEffect(() => {
    if (!summary) return undefined;
    const cached = bundleDetailCache.get(cacheKey);
    if (cached) {
      setState({ status: "ready", detail: cached, error: "" });
      return undefined;
    }
    let cancelled = false;
    setState({ status: "loading", detail: null, error: "" });
    fetchBundleDetail(bundleId)
      .then((detail) => {
        bundleDetailCache.set(cacheKey, detail);
        if (!cancelled) setState({ status: "ready", detail, error: "" });
      })
      .catch((error) => {
        if (!cancelled) {
          setState({
            status: "error",
            detail: null,
            error: error && error.message ? error.message : "网络请求失败",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bundleId, cacheKey, fetchBundleDetail, summary, reloadKey]);

  useEffect(() => {
    if (!summary || !memberNamespaceKey) {
      setMemberScreenshots([]);
      return undefined;
    }
    const cachedItems = bundleScreenshotCache.get(cacheKey);
    if (cachedItems) {
      setMemberScreenshots(cachedItems);
      return undefined;
    }
    let cancelled = false;
    setMemberScreenshots([]);
    const sourceKey = activeSourceId || "default";
    const requests = memberNamespaces.map((namespace) => {
      const key = `${sourceKey}:${namespace}`;
      const cachedDetail = memberDetailCache.get(key);
      if (cachedDetail) return Promise.resolve(cachedDetail);
      return fetchDetail(namespace).then((data) => {
        memberDetailCache.set(key, data);
        return data;
      });
    });
    Promise.allSettled(requests).then((results) => {
      if (cancelled) return;
      const entries = results.map((result, position) => {
        const namespace = memberNamespaces[position];
        const plugin = pluginsByNamespace.get(namespace);
        const detailData = result.status === "fulfilled" ? result.value : null;
        return {
          namespace,
          name: (plugin && plugin.name) || (detailData && detailData.name) || namespace,
          screenshots:
            detailData && Array.isArray(detailData.screenshots) ? detailData.screenshots : [],
        };
      });
      const items = collectBundleScreenshots(entries);
      if (results.every((result) => result.status === "fulfilled")) {
        bundleScreenshotCache.set(cacheKey, items);
      }
      setMemberScreenshots(items);
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeSourceId,
    cacheKey,
    fetchDetail,
    memberNamespaceKey,
    memberNamespaces,
    pluginsByNamespace,
    summary,
  ]);

  if (!summary) {
    return (
      <div className="detail-page">
        <a href="#/bundles" className="back-link section-button">
          <span aria-hidden="true">←</span>
          <span>返回组合包列表</span>
        </a>
        <StateBox
          title="未找到组合包"
          message={`当前索引中不存在组合包「${bundleId || "未指定"}」。`}
          action={
            <a href="#/bundles" className="btn">
              返回组合包列表
            </a>
          }
        />
      </div>
    );
  }

  const detail = state.detail;
  const bundle = {
    ...summary,
    ...(detail || {}),
    links: {
      ...summary.links,
      ...((detail && detail.links) || {}),
    },
    plugins: detail && detail.plugins && detail.plugins.length ? detail.plugins : summary.plugins,
  };
  const members = resolveBundleMembers(bundle, pluginsByNamespace);
  const maintainerNames = (bundle.maintainers || []).map((item) => item.name).filter(Boolean);
  const links = [
    [bundle.links.homepage, "主页"],
    [bundle.links.repository, "相关仓库"],
    [bundle.links.docs, "文档"],
  ].filter(([url]) => safeUrl(url));

  const openPluginDetail = (event, namespace) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.target.closest("a, button, input, select, textarea")) return;
    const selection = window.getSelection ? String(window.getSelection()).trim() : "";
    if (selection) return;
    navigate(`#/plugin/${encodeURIComponent(namespace)}`);
  };

  return (
    <div className="detail-page">
      <a href="#/bundles" className="back-link section-button">
        <span aria-hidden="true">←</span>
        <span>返回组合包列表</span>
      </a>

      <section className="detail-card">
        <div className="detail-header">
          <div>
            <h1>{bundle.name}</h1>
            <p className="detail-meta">
              {bundle.bundle_id} · {maintainerNames.length ? maintainerNames.join(" / ") : "未知整理者"} · {members.length} 个插件
            </p>
          </div>
        </div>
        <p className="detail-summary">{bundle.summary || "暂无简介"}</p>
        {bundle.tags.length ? (
          <div className="tags-row">
            {bundle.tags.map((tag) => (
              <a
                key={`bundle-tag-${tag}`}
                className="tag tag-link"
                href={filterHref({ tags: [tag] })}
                title={`查看「${formatTagLabel(tag)}」标签的插件`}
              >
                {formatTagLabel(tag)}
              </a>
            ))}
          </div>
        ) : null}
        {links.length ? (
          <div className="detail-links">
            {links.map(([url, label]) => (
              <ExternalLink key={label} href={url} className="btn btn-sm">
                {label}
              </ExternalLink>
            ))}
          </div>
        ) : null}
      </section>

      {state.status === "loading" ? (
        <section className="detail-card">
          <p className="muted">正在加载组合包详情…</p>
        </section>
      ) : null}

      {state.status === "error" ? (
        <BundleSection title="详情加载失败">
          <p className="muted">
            无法读取 bundles/{bundleId}.json：{state.error}。以下展示索引中已有的概要信息。
          </p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              bundleDetailCache.delete(bundleId);
              setReloadKey((key) => key + 1);
            }}
          >
            重试加载详情
          </button>
        </BundleSection>
      ) : null}

      {detail && detail.description && detail.description.trim() ? (
        <BundleSection title="简介">
          <p className="detail-description">{detail.description}</p>
        </BundleSection>
      ) : null}

      {detail && detail.maintainers && detail.maintainers.length ? (
        <BundleSection title="整理者">
          <ul className="info-list">
            {detail.maintainers.map((maintainer, indexNo) => (
              <li key={`${maintainer.name || "m"}-${indexNo}`}>
                <strong>{maintainer.name || "未命名维护者"}</strong>
                {maintainer.github ? (
                  <>
                    {" · "}
                    <ExternalLink
                      href={`https://github.com/${encodeURIComponent(maintainer.github)}`}
                    >
                      @{maintainer.github}
                    </ExternalLink>
                  </>
                ) : maintainer.url ? (
                  <>
                    {" · "}
                    <ExternalLink href={maintainer.url}>{maintainer.url}</ExternalLink>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </BundleSection>
      ) : null}

      <StarMapTrigger
        label="打开星图 - 组合包插件关系可视化"
        onClick={() => setStarMapOpen(true)}
      />

      {memberScreenshots.length ? (
        <BundleSection title="预览图">
          <p className="screenshot-source-note">
            以下预览图自动汇总自组合包成员插件
            {memberScreenshots.length >= BUNDLE_SCREENSHOT_LIMIT
              ? `（最多展示 ${BUNDLE_SCREENSHOT_LIMIT} 张）`
              : ""}
            。
          </p>
          <ScreenshotGallery items={memberScreenshots} />
        </BundleSection>
      ) : null}

      <BundleSection title={`包含插件（${members.length}）`}>
        <div className="bundle-plugin-list">
          {members.map(({ namespace, plugin, note, optional }) => {
            if (!plugin) {
              return (
                <div key={`missing-${namespace}`} className="bundle-plugin-item is-missing">
                  <strong>{namespace}</strong>
                  <p className="muted">该插件未在当前市场索引中找到，可能尚未上架或已移除。</p>
                </div>
              );
            }
            const latest = plugin.latest;
            const download = resolveLatestStableDownload(plugin, resolveDownloadAsset);
            const mirrorInfo = download && download.mirror;
            const mirrorLine =
              mirrorInfo && mirrorInfo.mirrorName
                ? ` · 线路：${mirrorInfo.mirrorName}${
                    typeof mirrorInfo.rttMs === "number"
                      ? `（${Math.round(mirrorInfo.rttMs)}ms）`
                      : ""
                  }`
                : "";
            return (
              <article
                key={`member-${namespace}`}
                className="bundle-plugin-item is-clickable"
                data-spotlight
                onClick={(event) => openPluginDetail(event, plugin.namespace)}
              >
                <div className="bundle-plugin-head">
                  <h3>
                    <a href={`#/plugin/${encodeURIComponent(plugin.namespace)}`}>{plugin.name}</a>
                  </h3>
                  <div className="bundle-plugin-badges">
                    <TrustBadge trustTier={plugin.trust_tier} />
                    {optional ? <span className="flag">可选</span> : null}
                    {plugin.status !== "active" ? (
                      <span
                        className={`flag ${
                          plugin.status === "blocked" ? "flag-danger" : "flag-warn"
                        }`}
                      >
                        {STATUS_LABELS[plugin.status] || plugin.status}
                      </span>
                    ) : null}
                  </div>
                </div>
                <p className="card-meta">
                  {plugin.namespace} · {plugin.author || "未知作者"} · v
                  {latest.version || "?"}({latest.svn !== null ? latest.svn : "?"})
                </p>
                <p className="card-summary">{plugin.summary || "暂无简介"}</p>
                <div className="tags-row">
                  {(plugin.categories || [plugin.category]).map((category) => (
                    <a
                      key={`category-${category}`}
                      className="tag tag-link"
                      href={filterHref({ categories: [category] })}
                      title={`查看「${CATEGORY_LABELS[category] || category}」分类的插件`}
                    >
                      {CATEGORY_LABELS[category] || category}
                    </a>
                  ))}
                  {(plugin.tags || [])
                    .filter((tag) => !isCategoryTag(tag))
                    .map((tag) => (
                      <a
                        key={`tag-${tag}`}
                        className="tag tag-link"
                        href={filterHref({ tags: [tag] })}
                        title={`查看「${formatTagLabel(tag)}」标签的插件`}
                      >
                        {formatTagLabel(tag)}
                      </a>
                    ))}
                </div>
                {note ? <p className="bundle-plugin-note">组合说明：{note}</p> : null}
                <div className="card-actions">
                  <a href={`#/plugin/${encodeURIComponent(plugin.namespace)}`}>查看插件详情</a>
                  {download ? (
                    <a
                      className="btn btn-sm btn-primary card-download-btn"
                      href={download.url}
                      download={download.filename || undefined}
                      title={`下载稳定版 v${download.version || "?"}${
                        download.svn !== null ? `(${download.svn})` : ""
                      }${mirrorLine}`}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="M12 3v12" />
                        <path d="m7 10 5 5 5-5" />
                        <path d="M5 21h14" />
                      </svg>
                      下载
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </BundleSection>

      {starMapOpen ? (
        <StarMapModal
          open={starMapOpen}
          onClose={() => setStarMapOpen(false)}
          plugins={index.plugins}
          rootNamespaces={bundle.plugins.map((ref) => ref.namespace).filter(Boolean)}
          title={`${bundle.name} 星图`}
          rootLegendLabel="组合包成员"
          resetLabel="回到组合包位置"
        />
      ) : null}
    </div>
  );
}
