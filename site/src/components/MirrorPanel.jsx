import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useMarketNetwork } from "../lib/MarketNetworkContext.jsx";
import { formatDateTime } from "../lib/feed.js";
import { resolveAutoJsdelivrEntry, resolveAutoMirrorEntry } from "../lib/mirrors.js";
import { resolveAutoSourceOrder } from "../lib/feedSources.js";

const FEED_SOURCE_LABELS = {
  auto: "自动",
  official: "官方源",
  raw: "官方 raw 源",
  jsdelivr: "官方 jsDelivr 源",
};

const FEED_SOURCE_DESCRIPTIONS = {
  auto: "自动检测并选择",
  official: "直连官方站接口",
  raw: "官方的 raw 备用源",
  jsdelivr: "官方的 jsDelivr 备用源",
};

function formatSpeed(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "";
  if (value < 1024) return `${Math.round(value)} B/s`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB/s`;
  return `${(value / 1024 / 1024).toFixed(2)} MiB/s`;
}

function probeMetricsText(probe) {
  if (!probe || !probe.ok) return "";
  const parts = [];
  if (typeof probe.rtt_ms === "number") parts.push(`${probe.rtt_ms} ms`);
  const speed = formatSpeed(probe.speed_bps);
  if (speed) parts.push(speed);
  return parts.join(" · ");
}

function probeStatusText(probe, probeState, enabled = true, direct = false) {
  if (enabled === false) return { text: "已禁用", className: "is-pending" };
  if (direct) return { text: "直连（不参与测速）", className: "is-pending" };
  if (probe && probe.ok) {
    return { text: probeMetricsText(probe) || "可用", className: "is-ok" };
  }
  if (probe && !probe.ok) {
    return { text: `失败：${probe.error || "未知错误"}`, className: "is-fail" };
  }
  if (probeState === "probing") return { text: "测速中…", className: "is-pending" };
  return { text: "未测速", className: "is-pending" };
}

function metaText(meta, fallbackUpdatedAt, probedAt) {
  const sourceLabel = meta?.source === "remote" ? "接口更新" : "内置默认";
  const updatedAt = meta?.updatedAt || fallbackUpdatedAt || "";
  const parts = [`${sourceLabel}${updatedAt ? ` · ${formatDateTime(updatedAt)}` : ""}`];
  if (probedAt) parts.push(`测速：${formatDateTime(probedAt)}`);
  return parts.join(" · ");
}

function BoardSelectionSummary({ selectable, selection, autoTarget, probe }) {
  if (selectable && selection !== "auto") {
    const chosen = autoTarget && autoTarget.id === selection ? autoTarget : null;
    return <>{`当前选择：${chosen ? chosen.name : selection}`}</>;
  }
  if (autoTarget) {
    const metrics = probeMetricsText(probe);
    return <>{`自动选择：${autoTarget.name}${metrics ? ` · ${metrics}` : ""}`}</>;
  }
  return <>暂无可用项</>;
}

function OptionBoard({
  title,
  ariaLabel,
  meta,
  metaError,
  selectable,
  selection,
  onSelect,
  autoTarget,
  autoProbe,
  options,
  probeState,
}) {
  const autoTargetId = autoTarget ? autoTarget.id : "";
  return (
    <section className="mirror-section" aria-label={ariaLabel}>
      <div className="mirror-section-head">
        <h3>{title}</h3>
        <span className="mirror-meta">{meta}</span>
      </div>
      <p className="mirror-board-selection">
        <BoardSelectionSummary
          selectable={selectable}
          selection={selection}
          autoTarget={autoTarget}
          probe={autoProbe}
        />
        {!selectable ? "（不可手动选择，由接口来源自动决定）" : ""}
      </p>
      {metaError ? (
        <p className="mirror-note">列表更新失败：{metaError}（已使用当前列表）</p>
      ) : null}
      <div className="mirror-choice-list">
        {selectable ? (
          <button
            type="button"
            className={`mirror-choice${selection === "auto" ? " is-active" : ""}`}
            onClick={() => onSelect("auto")}
            aria-pressed={selection === "auto"}
          >
            <span className="mirror-choice-row">
              <strong>自动</strong>
              <span className={`mirror-status ${selection === "auto" ? "is-ok" : "is-pending"}`}>
                {autoTarget ? `→ ${autoTarget.name}` : "按测速选优"}
              </span>
            </span>
            <small>自动检测并选择</small>
          </button>
        ) : null}
        {options.map((option) => {
          const selected = selectable && selection === option.id;
          const isAutoTarget = autoTargetId === option.id;
          const showAutoBadge = isAutoTarget && (selection === "auto" || !selectable);
          const status = probeStatusText(option.probe, probeState, option.enabled, option.direct);
          const content = (
            <>
              <span className="mirror-choice-row">
                <strong>{option.name}</strong>
                <span>
                  {showAutoBadge ? <span className="mirror-auto-badge">自动选择</span> : null}
                  <span className={`mirror-status ${status.className}`}>{status.text}</span>
                </span>
              </span>
              <small>{option.description}</small>
            </>
          );
          if (selectable && option.enabled !== false) {
            return (
              <button
                key={option.id}
                type="button"
                className={`mirror-choice${selected ? " is-active" : ""}${
                  isAutoTarget && selection === "auto" ? " is-auto-target" : ""
                }`}
                onClick={() => onSelect(option.id)}
                aria-pressed={selected}
              >
                {content}
              </button>
            );
          }
          return (
            <div
              key={option.id}
              className={`mirror-choice is-readonly${isAutoTarget ? " is-auto-target" : ""}${
                option.enabled === false ? " is-disabled" : ""
              }`}
            >
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function MirrorPanel({ open, onClose }) {
  const {
    status,
    activeSource,
    pendingSourceId,
    feedSourcePreference,
    mirrorSelection,
    jsdelivrSelection,
    mirrorsDoc,
    mirrorsMeta,
    jsdelivrDoc,
    jsdelivrMeta,
    mirrorsProbes,
    jsdelivrProbes,
    officialProbe,
    officialProbeState,
    officialProbedAt,
    mirrorsProbeState,
    jsdelivrProbeState,
    mirrorsProbedAt,
    jsdelivrProbedAt,
    resolutionStage,
    probeError,
    setFeedSourcePreference,
    setMirrorSelection,
    setJsdelivrSelection,
    reloadCatalog,
    refreshLists,
    probeAll,
  } = useMarketNetwork();
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 0);
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = [
        ...dialog.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        ),
      ].filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus && typeof previousFocus.focus === "function") {
        previousFocus.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const activeId = activeSource?.id || "";
  const preference = feedSourcePreference;
  const boardSourceId = preference === "auto" ? activeId : activeId || preference;
  const showMirrorBoard = boardSourceId === "raw" || boardSourceId === "jsdelivr";
  const showJsdelivrBoard = boardSourceId === "jsdelivr";
  const manualSourceActive = preference !== "auto" && boardSourceId === preference;
  const mirrorSelectable = manualSourceActive && showMirrorBoard;
  const jsdelivrSelectable = manualSourceActive && showJsdelivrBoard;

  const mirrors = mirrorsDoc?.mirrors || [];
  const jsdelivrMirrors = jsdelivrDoc?.mirrors || [];
  const validMirrorSelection =
    mirrorSelection === "auto" ||
    mirrors.some((mirror) => mirror.id === mirrorSelection && mirror.enabled !== false)
      ? mirrorSelection
      : "auto";
  const validJsdelivrSelection =
    jsdelivrSelection === "auto" ||
    jsdelivrMirrors.some((mirror) => mirror.id === jsdelivrSelection && mirror.enabled !== false)
      ? jsdelivrSelection
      : "auto";
  const boardMirrorSelection = mirrorSelectable ? validMirrorSelection : "auto";
  const boardJsdelivrSelection = jsdelivrSelectable ? validJsdelivrSelection : "auto";

  const autoMirror = resolveAutoMirrorEntry(mirrorsDoc, mirrorsProbes, {
    targetHost: boardSourceId === "raw" ? "raw.githubusercontent.com" : "github.com",
  });
  const autoJsdelivr = resolveAutoJsdelivrEntry(jsdelivrDoc, jsdelivrProbes);
  const autoMirrorProbe = autoMirror ? mirrorsProbes?.[autoMirror.id] : null;
  const autoJsdelivrProbe = autoJsdelivr ? jsdelivrProbes?.[autoJsdelivr.id] : null;
  const rawFastestMirror = resolveAutoMirrorEntry(mirrorsDoc, mirrorsProbes, {
    targetHost: "raw.githubusercontent.com",
  });
  const rawFastestProbe = rawFastestMirror ? mirrorsProbes?.[rawFastestMirror.id] : null;
  const sourceMetricFor = (id) => {
    const toMetric = (probe, probing) => {
      if (probing && !(probe && probe.ok)) return { text: "测速中…", className: "is-pending" };
      const text = probeMetricsText(probe);
      return text ? { text, className: "is-ok" } : null;
    };
    if (id === "official") {
      return toMetric(officialProbe, officialProbeState === "probing");
    }
    if (id === "raw") {
      return toMetric(rawFastestProbe, mirrorsProbeState === "probing");
    }
    if (id === "jsdelivr") {
      return toMetric(autoJsdelivrProbe, jsdelivrProbeState === "probing");
    }
    return null;
  };

  const mirrorOptions = mirrors.map((mirror) => ({
    id: mirror.id,
    name: mirror.name,
    description: `${mirror.id} · ${mirror.type} · ${mirror.region}${
      mirror.note ? ` · ${mirror.note}` : ""
    }`,
    enabled: mirror.enabled !== false,
    direct: mirror.type === "direct",
    probe: mirrorsProbes?.[mirror.id] || null,
  }));
  const jsdelivrOptions = jsdelivrMirrors.map((mirror) => ({
    id: mirror.id,
    name: mirror.name,
    description: `${mirror.host} · ${mirror.region}${mirror.note ? ` · ${mirror.note}` : ""}`,
    enabled: mirror.enabled !== false,
    direct: false,
    probe: jsdelivrProbes?.[mirror.id] || null,
  }));

  const probing =
    officialProbeState === "probing" ||
    mirrorsProbeState === "probing" ||
    jsdelivrProbeState === "probing";
  const canProbe =
    probing ||
    feedSourcePreference === "auto" ||
    Boolean(activeSource && activeSource.id !== "official");
  const autoSourceOrder = resolveAutoSourceOrder({
    officialProbe,
    mirrorsDoc,
    mirrorsProbes,
    jsdelivrDoc,
    jsdelivrProbes,
  });
  const hasAnyProbeResult = Boolean(
    officialProbe ||
      Object.keys(mirrorsProbes || {}).length ||
      Object.keys(jsdelivrProbes || {}).length ||
      officialProbeState === "ready" ||
      mirrorsProbeState === "ready" ||
      jsdelivrProbeState === "ready"
  );
  const autoDecidedSourceId =
    preference === "auto" && activeSource?.id
      ? activeSource.id
      : !probing && hasAnyProbeResult
        ? autoSourceOrder[0] || ""
        : "";
  const autoDecidedLabel = autoDecidedSourceId
    ? FEED_SOURCE_LABELS[autoDecidedSourceId] || autoDecidedSourceId
    : "";

  const statusSourceId = activeSource?.id || pendingSourceId || "";
  const isTesting = status === "loading" || probing;
  const statusParts = [];
  if (!statusSourceId) {
    statusParts.push(isTesting ? "测速中" : "未确定");
  } else if (statusSourceId === "official") {
    statusParts.push(isTesting ? "测速中" : "官方源");
  } else {
    statusParts.push(FEED_SOURCE_LABELS[statusSourceId] || statusSourceId);
    if (statusSourceId === "jsdelivr") {
      const manualJs =
        preference === statusSourceId && validJsdelivrSelection !== "auto"
          ? jsdelivrMirrors.find((mirror) => mirror.id === validJsdelivrSelection)
          : null;
      const hasJsResults =
        Object.keys(jsdelivrProbes || {}).length > 0 || jsdelivrProbeState !== "probing";
      const jsTarget = manualJs || (hasJsResults ? autoJsdelivr : null);
      if (jsTarget) statusParts.push(jsTarget.name);
    }
    const manualMirror =
      preference === statusSourceId && validMirrorSelection !== "auto"
        ? mirrors.find((mirror) => mirror.id === validMirrorSelection)
        : null;
    const hasMirrorResults =
      Object.keys(mirrorsProbes || {}).length > 0 || mirrorsProbeState !== "probing";
    const mirrorTarget = manualMirror || (hasMirrorResults ? autoMirror : null);
    if (mirrorTarget) statusParts.push(mirrorTarget.name);
    if (isTesting) statusParts.push("测速中");
  }
  const statusText = statusParts.join(" · ");

  return createPortal(
    <div
      className="mirror-panel-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current?.();
      }}
    >
      <div
        ref={dialogRef}
        className="mirror-panel-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mirror-panel-title"
      >
        <header className="mirror-panel-header">
          <h2 id="mirror-panel-title">访问线路</h2>
          <button
            ref={closeButtonRef}
            type="button"
            className="mirror-panel-close"
            onClick={() => onCloseRef.current?.()}
            aria-label="关闭访问线路"
            title="关闭访问线路"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </header>

        <div className="mirror-panel-body">
          <div className="mirror-actions">
            <button type="button" className="btn btn-sm" onClick={() => reloadCatalog()}>
              刷新接口数据
            </button>
            <button type="button" className="btn btn-sm" onClick={() => refreshLists()}>
              刷新线路列表
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => probeAll()}
              disabled={probing || !canProbe}
            >
              {probing ? "测速中…" : "重新测速"}
            </button>
          </div>
          <p className="mirror-meta">{statusText}</p>
          {probeError ? <p className="mirror-note">测速异常：{probeError}</p> : null}

          <section className="mirror-section" aria-label="接口来源">
            <div className="mirror-section-head">
              <h3>接口来源</h3>
              <span className="mirror-meta">{FEED_SOURCE_LABELS[preference] || "自动"}</span>
            </div>
            <div className="mirror-choice-list">
              {["auto", "official", "raw", "jsdelivr"].map((id) => {
                const detail = FEED_SOURCE_DESCRIPTIONS[id];
                const isConnected = activeSource?.id === id;
                const isAutoSelectedTarget = isConnected && preference === "auto";
                const isAutoRow = id === "auto";
                const sourceMetric = sourceMetricFor(id);
                const sourceMetricTitle =
                  id === "official"
                    ? "官方源接口 probe.txt"
                    : id === "raw" && rawFastestMirror
                      ? `最快代理：${rawFastestMirror.name}`
                      : id === "jsdelivr" && autoJsdelivr
                        ? `最快 jsDelivr 域名：${autoJsdelivr.name}`
                        : undefined;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`mirror-choice${preference === id ? " is-active" : ""}${
                      isAutoSelectedTarget ? " is-auto-target" : ""
                    }`}
                    onClick={() => setFeedSourcePreference(id)}
                    aria-pressed={preference === id}
                  >
                    <span className="mirror-choice-row">
                      <strong>{FEED_SOURCE_LABELS[id]}</strong>
                      {isAutoRow || isAutoSelectedTarget || sourceMetric ? (
                        <span className="mirror-source-side">
                          {isAutoRow ? (
                            <span
                              className={`mirror-status ${
                                preference === "auto" ? "is-ok" : "is-pending"
                              }`}
                            >
                              {autoDecidedLabel ? `→ ${autoDecidedLabel}` : "测速中…"}
                            </span>
                          ) : null}
                          {isAutoSelectedTarget ? (
                            <span className="mirror-auto-badge">自动选择</span>
                          ) : null}
                          {!isAutoRow && sourceMetric ? (
                            <span
                              className={`mirror-status ${sourceMetric.className}`}
                              title={sourceMetricTitle}
                            >
                              {sourceMetric.text}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </span>
                    <small>{detail}</small>
                  </button>
                );
              })}
            </div>
          </section>

          {showJsdelivrBoard ? (
            <OptionBoard
              title="jsDelivr 域名"
              ariaLabel="jsDelivr 域名线路"
              meta={metaText(jsdelivrMeta, jsdelivrDoc?.updated_at, jsdelivrProbedAt)}
              metaError={jsdelivrMeta?.error}
              selectable={jsdelivrSelectable}
              selection={boardJsdelivrSelection}
              onSelect={setJsdelivrSelection}
              autoTarget={autoJsdelivr}
              autoProbe={autoJsdelivrProbe}
              options={jsdelivrOptions}
              probeState={jsdelivrProbeState}
            />
          ) : null}

          {showMirrorBoard ? (
            <OptionBoard
              title="代理镜像"
              ariaLabel="代理镜像线路"
              meta={metaText(mirrorsMeta, mirrorsDoc?.updated_at, mirrorsProbedAt)}
              metaError={mirrorsMeta?.error}
              selectable={mirrorSelectable}
              selection={boardMirrorSelection}
              onSelect={setMirrorSelection}
              autoTarget={autoMirror}
              autoProbe={autoMirrorProbe}
              options={mirrorOptions}
              probeState={mirrorsProbeState}
            />
          ) : null}

          {!showMirrorBoard && !showJsdelivrBoard ? (
            <section className="mirror-section" aria-label="线路说明">
              <p className="mirror-note">
                {resolutionStage
                  ? resolutionStage
                  : boardSourceId === "official"
                    ? "当前接口来源为官方源"
                    : "正在确定接口来源…"}
              </p>
            </section>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
