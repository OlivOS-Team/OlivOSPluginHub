import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const ZOOM_STEPS = [1, 1.5, 2, 2.5, 3, 4];
const MIN_SCALE = ZOOM_STEPS[0];
const MAX_SCALE = ZOOM_STEPS[ZOOM_STEPS.length - 1];
const EPSILON = 0.001;
const SWIPE_THRESHOLD = 56;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function nextZoomStep(scale, direction) {
  if (direction > 0) {
    return ZOOM_STEPS.find((step) => step > scale + EPSILON) || MAX_SCALE;
  }
  return [...ZOOM_STEPS].reverse().find((step) => step < scale - EPSILON) || MIN_SCALE;
}

function CloseIcon() {
  return (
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
  );
}

function ChevronIcon({ direction }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {direction === "left" ? (
        <polyline points="15 18 9 12 15 6" />
      ) : (
        <polyline points="9 18 15 12 9 6" />
      )}
    </svg>
  );
}

function ZoomIcon({ direction }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <line x1="5" y1="12" x2="19" y2="12" />
      {direction === "in" ? <line x1="12" y1="5" x2="12" y2="19" /> : null}
    </svg>
  );
}

export default function ImageLightbox({ items, index, onIndexChange, onClose }) {
  const count = items.length;
  const safeIndex = clamp(index, 0, Math.max(0, count - 1));
  const current = items[safeIndex] || null;

  const [scale, setScale] = useState(MIN_SCALE);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [broken, setBroken] = useState(false);

  const dialogRef = useRef(null);
  const stageRef = useRef(null);
  const imageRef = useRef(null);
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;

  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const panRef = useRef(pan);
  panRef.current = pan;
  const indexRef = useRef(safeIndex);
  indexRef.current = safeIndex;
  const countRef = useRef(count);
  countRef.current = count;

  const pointersRef = useRef(new Map());
  const gestureRef = useRef(null);
  const suppressClickUntilRef = useRef(0);

  const clampPan = useCallback((nextScale, nextPan) => {
    const stage = stageRef.current;
    const image = imageRef.current;
    if (!stage || !image || nextScale <= MIN_SCALE + EPSILON) {
      return { x: 0, y: 0 };
    }
    const maxX = Math.max(0, (image.offsetWidth * nextScale - stage.clientWidth) / 2);
    const maxY = Math.max(0, (image.offsetHeight * nextScale - stage.clientHeight) / 2);
    return {
      x: clamp(nextPan?.x || 0, -maxX, maxX),
      y: clamp(nextPan?.y || 0, -maxY, maxY),
    };
  }, []);

  const resetZoom = useCallback(() => {
    setScale(MIN_SCALE);
    setPan({ x: 0, y: 0 });
  }, []);

  const resetForSlide = useCallback(() => {
    resetZoom();
    setBroken(false);
    setDragging(false);
    pointersRef.current.clear();
    gestureRef.current = null;
  }, [resetZoom]);

  useLayoutEffect(() => {
    resetForSlide();
  }, [safeIndex, resetForSlide]);

  const zoomTo = useCallback(
    (nextScale, focalPoint = null) => {
      const currentScale = scaleRef.current;
      const targetScale = clamp(nextScale, MIN_SCALE, MAX_SCALE);
      if (Math.abs(targetScale - currentScale) < EPSILON) return;
      if (targetScale <= MIN_SCALE + EPSILON) {
        setScale(MIN_SCALE);
        setPan({ x: 0, y: 0 });
        return;
      }
      let nextPan = panRef.current;
      const stage = stageRef.current;
      if (focalPoint && stage) {
        const rect = stage.getBoundingClientRect();
        const cx = focalPoint.x - (rect.left + rect.width / 2);
        const cy = focalPoint.y - (rect.top + rect.height / 2);
        const ratio = targetScale / currentScale;
        nextPan = {
          x: cx - (cx - panRef.current.x) * ratio,
          y: cy - (cy - panRef.current.y) * ratio,
        };
      }
      setScale(targetScale);
      setPan(clampPan(targetScale, nextPan));
    },
    [clampPan]
  );

  const zoomByDirection = useCallback(
    (direction, focalPoint = null) => {
      zoomTo(nextZoomStep(scaleRef.current, direction), focalPoint);
    },
    [zoomTo]
  );

  const stageCenterPoint = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return null;
    const rect = stage.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, []);

  const goTo = useCallback((nextIndex) => {
    const total = countRef.current;
    if (total <= 1) return;
    const wrapped = ((nextIndex % total) + total) % total;
    onIndexChangeRef.current?.(wrapped);
  }, []);

  const latestRef = useRef({});
  latestRef.current = {
    index: safeIndex,
    goTo,
    zoomByDirection: (direction, focalPoint = null) =>
      zoomByDirection(direction, focalPoint || stageCenterPoint()),
    resetZoom,
  };

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 0);

    const onKeyDown = (event) => {
      const latest = latestRef.current;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        latest.goTo(latest.index - 1);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        latest.goTo(latest.index + 1);
        return;
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        latest.zoomByDirection(1);
        return;
      }
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        latest.zoomByDirection(-1);
        return;
      }
      if (event.key === "0") {
        event.preventDefault();
        latest.resetZoom();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = [
        ...dialog.querySelectorAll(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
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
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      if (!event.deltaY) return;
      latestRef.current.zoomByDirection(event.deltaY < 0 ? 1 : -1, {
        x: event.clientX,
        y: event.clientY,
      });
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, []);

  const markSuppressClick = () => {
    suppressClickUntilRef.current = Date.now() + 350;
  };

  const handlePointerDown = (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const pointers = pointersRef.current;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      gestureRef.current = {
        type: scaleRef.current > MIN_SCALE + EPSILON ? "pan" : "swipe",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        originPan: { ...panRef.current },
        moved: false,
      };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      gestureRef.current = {
        type: "pinch",
        pointerId: event.pointerId,
        startDistance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startScale: scaleRef.current,
        moved: true,
      };
      setDragging(false);
    }
  };

  const handlePointerMove = (event) => {
    const pointers = pointersRef.current;
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const gesture = gestureRef.current;
    if (!gesture) return;
    if (pointers.size >= 2) {
      if (gesture.type !== "pinch") return;
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const nextScale = clamp(
        gesture.startScale * (distance / gesture.startDistance),
        MIN_SCALE,
        MAX_SCALE
      );
      setScale(nextScale);
      setPan((previous) => clampPan(nextScale, previous));
      return;
    }
    if (gesture.type === "pinch") return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (gesture.type === "pan") {
      if (!gesture.moved) {
        if (Math.hypot(dx, dy) <= 4) return;
        gesture.moved = true;
        setDragging(true);
        markSuppressClick();
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch (_error) {
          // 忽略指针捕获失败的场景
        }
      }
      setPan(
        clampPan(scaleRef.current, {
          x: gesture.originPan.x + dx,
          y: gesture.originPan.y + dy,
        })
      );
      return;
    }
    if (gesture.type === "swipe" && gesture.pointerType !== "mouse") {
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) gesture.moved = true;
    }
  };

  const finishPointer = (event, cancelled) => {
    const pointers = pointersRef.current;
    const last = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    const gesture = gestureRef.current;
    if (!gesture) return;
    if (gesture.type === "pinch") {
      if (pointers.size < 2) {
        gestureRef.current = null;
        if (pointers.size === 0) setDragging(false);
      }
      return;
    }
    if (event.pointerId !== gesture.pointerId) return;
    const dx = (last ? last.x : event.clientX) - gesture.startX;
    const dy = (last ? last.y : event.clientY) - gesture.startY;
    if (gesture.moved) {
      markSuppressClick();
    }
    if (!cancelled && gesture.type === "swipe" && gesture.moved && countRef.current > 1) {
      if (Math.abs(dx) >= SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
        goTo(dx < 0 ? indexRef.current + 1 : indexRef.current - 1);
      }
    }
    if (pointers.size === 0) {
      gestureRef.current = null;
      setDragging(false);
    }
  };

  const handleImageLoad = () => {
    setBroken(false);
    setPan((previous) => clampPan(scaleRef.current, previous));
  };

  const handleDoubleClick = (event) => {
    event.preventDefault();
    if (scaleRef.current > MIN_SCALE + EPSILON) {
      resetZoom();
      return;
    }
    zoomTo(2, { x: event.clientX, y: event.clientY });
  };

  const handleStageClick = (event) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    if (event.target === stageRef.current) {
      onCloseRef.current?.();
    }
  };

  if (!current) return null;

  const zoomed = scale > MIN_SCALE + EPSILON;
  const caption = current.caption || current.alt || "预览图";
  const alt = current.alt || caption;

  return createPortal(
    <div className="lightbox-overlay">
      <div
        ref={dialogRef}
        className="lightbox-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`预览图查看：${caption}`}
        tabIndex={-1}
      >
        <header className="lightbox-topbar">
          <div className="lightbox-caption" title={caption}>
            {caption}
          </div>
          <div className="lightbox-topbar-actions">
            {count > 1 ? (
              <span className="lightbox-counter" aria-live="polite">
                {safeIndex + 1} / {count}
              </span>
            ) : null}
            <button
              ref={closeButtonRef}
              type="button"
              className="lightbox-btn lightbox-close"
              onClick={() => onCloseRef.current?.()}
              aria-label="关闭预览"
              title="关闭预览（Esc）"
            >
              <CloseIcon />
            </button>
          </div>
        </header>

        {count > 1 ? (
          <>
            <button
              type="button"
              className="lightbox-nav is-prev"
              onClick={() => goTo(safeIndex - 1)}
              aria-label="上一张预览图"
              title="上一张（←）"
            >
              <ChevronIcon direction="left" />
            </button>
            <button
              type="button"
              className="lightbox-nav is-next"
              onClick={() => goTo(safeIndex + 1)}
              aria-label="下一张预览图"
              title="下一张（→）"
            >
              <ChevronIcon direction="right" />
            </button>
          </>
        ) : null}

        <div
          ref={stageRef}
          className={`lightbox-stage${zoomed ? " is-zoomed" : ""}${
            dragging ? " is-dragging" : ""
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(event) => finishPointer(event, false)}
          onPointerCancel={(event) => finishPointer(event, true)}
          onClick={handleStageClick}
        >
          {broken ? (
            <div className="lightbox-image-error" role="status">
              图片加载失败
            </div>
          ) : (
            <img
              key={`${safeIndex}:${current.url}`}
              ref={imageRef}
              className="lightbox-image"
              src={current.url}
              alt={alt}
              draggable="false"
              referrerPolicy="no-referrer"
              style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})` }}
              onLoad={handleImageLoad}
              onError={() => setBroken(true)}
              onDoubleClick={handleDoubleClick}
            />
          )}
        </div>

        <footer className="lightbox-toolbar" aria-label="预览图缩放">
          <button
            type="button"
            className="lightbox-toolbtn"
            onClick={() => zoomByDirection(-1, stageCenterPoint())}
            disabled={!zoomed}
            aria-label="缩小"
            title="缩小（-）"
          >
            <ZoomIcon direction="out" />
          </button>
          <button
            type="button"
            className="lightbox-scale"
            onClick={resetZoom}
            aria-label={`当前缩放 ${Math.round(scale * 100)}%，点击适应窗口`}
            title="适应窗口（0）"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            className="lightbox-toolbtn"
            onClick={() => zoomByDirection(1, stageCenterPoint())}
            disabled={scale >= MAX_SCALE - EPSILON}
            aria-label="放大"
            title="放大（+）"
          >
            <ZoomIcon direction="in" />
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}
