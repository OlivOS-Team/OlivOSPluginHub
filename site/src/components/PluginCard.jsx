import {
  CATEGORY_LABELS,
  DEFAULT_SORT,
  STATUS_LABELS,
  formatTagLabel,
  isCategoryTag,
  resolveLatestStableDownload,
} from "../lib/feed.js";
import { useMarketNetwork } from "../lib/MarketNetworkContext.jsx";
import { hashForFilters, navigate } from "../lib/router.js";
import { ExternalLink, TrustBadge } from "./Common.jsx";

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

export default function PluginCard({ plugin }) {
  const { resolveDownloadAsset } = useMarketNetwork();
  const latest = plugin.latest;
  const detailHref = `#/plugin/${encodeURIComponent(plugin.namespace)}`;
  const download = resolveLatestStableDownload(plugin, resolveDownloadAsset);
  const mirrorInfo = download && download.mirror;
  const mirrorLine =
    mirrorInfo && mirrorInfo.mirrorName
      ? ` · 线路：${mirrorInfo.mirrorName}${
          typeof mirrorInfo.rttMs === "number" ? `（${Math.round(mirrorInfo.rttMs)}ms）` : ""
        }`
      : "";
  const flags = [];
  if (plugin.status !== "active") {
    flags.push(
      <span
        key="status"
        className={`flag ${plugin.status === "blocked" ? "flag-danger" : "flag-warn"}`}
      >
        {STATUS_LABELS[plugin.status] || plugin.status}
      </span>
    );
  }
  if (latest.features.has_webui) {
    flags.push(
      <span key="webui" className="flag">
        含 WebUI
      </span>
    );
  }
  if (latest.audit.has_binaries) {
    flags.push(
      <span key="bin" className="flag flag-warn">
        含二进制文件
      </span>
    );
  }

  const openDetail = (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.target.closest("a, button, input, select, textarea")) return;
    const selection = window.getSelection ? String(window.getSelection()).trim() : "";
    if (selection) return;
    navigate(detailHref);
  };

  return (
    <article className="plugin-card is-clickable" data-spotlight onClick={openDetail}>
      <div className="card-head">
        <h3 className="card-title">
          <a href={detailHref}>{plugin.name}</a>
        </h3>
        <TrustBadge trustTier={plugin.trust_tier} />
      </div>
      <p className="card-meta">
        {plugin.namespace} · {plugin.author || "未知作者"}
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
        {plugin.tags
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
      {flags.length ? <div className="flag-row">{flags}</div> : null}
      <p className="card-version">
        v{latest.version || "?"}({latest.svn !== null ? latest.svn : "?"})
      </p>
      {plugin.status !== "active" && plugin.status_reason ? (
        <p className="card-version">{plugin.status_reason}</p>
      ) : null}
      <div className="card-actions">
        <a href={detailHref}>查看详情</a>
        <ExternalLink href={plugin.links.repository}>源码仓库</ExternalLink>
        {download ? (
          <a
            className="btn btn-sm btn-primary card-download-btn"
            href={download.url}
            download={download.filename || undefined}
            title={`下载稳定版 v${download.version || "?"}${download.svn !== null ? `(${download.svn})` : ""}${mirrorLine}`}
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
}
