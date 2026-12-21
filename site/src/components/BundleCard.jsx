import { DEFAULT_SORT, formatTagLabel, resolveBundleMembers } from "../lib/feed.js";
import { hashForFilters, navigate } from "../lib/router.js";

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

export default function BundleCard({ bundle, pluginsByNamespace }) {
  const members = resolveBundleMembers(bundle, pluginsByNamespace);
  const preview = members.slice(0, 4);
  const maintainerNames = (bundle.maintainers || []).map((item) => item.name).filter(Boolean);
  const detailHref = `#/bundle/${encodeURIComponent(bundle.bundle_id)}`;
  const openDetail = (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.target.closest("a, button, input, select, textarea")) return;
    const selection = window.getSelection ? String(window.getSelection()).trim() : "";
    if (selection) return;
    navigate(detailHref);
  };

  return (
    <article
      className="plugin-card bundle-card is-clickable"
      data-spotlight
      onClick={openDetail}
    >
      <div className="card-head">
        <h3 className="card-title">
          <a href={detailHref}>{bundle.name}</a>
        </h3>
        <span className="bundle-count">{members.length} 个插件</span>
      </div>
      <p className="card-meta">
        {bundle.bundle_id} · {maintainerNames.length ? maintainerNames.join(" / ") : "未知整理者"}
      </p>
      <p className="card-summary">{bundle.summary || "暂无简介"}</p>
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
      <div className="bundle-members-preview" aria-label="成员插件预览">
        {preview.map(({ namespace, plugin, optional, note }) =>
          plugin ? (
            <a
              key={`member-${namespace}`}
              href={`#/plugin/${encodeURIComponent(namespace)}`}
              className="bundle-member-chip"
              title={note || plugin.summary || namespace}
            >
              <span>{plugin.name}</span>
              {optional ? <span className="bundle-optional">可选</span> : null}
            </a>
          ) : (
            <span
              key={`member-${namespace}`}
              className="bundle-member-chip is-missing"
              title="当前索引中未找到该插件"
            >
              {namespace}（缺失）
            </span>
          )
        )}
        {members.length > preview.length ? (
          <span className="bundle-member-more">+{members.length - preview.length}</span>
        ) : null}
      </div>
      <div className="card-actions">
        <a href={detailHref}>查看组合包</a>
        {bundle.links.repository ? (
          <a href={bundle.links.repository} target="_blank" rel="noopener noreferrer">
            相关链接
          </a>
        ) : null}
      </div>
    </article>
  );
}
