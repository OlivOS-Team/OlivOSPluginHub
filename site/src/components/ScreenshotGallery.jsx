import { useEffect, useState } from "react";
import ImageLightbox from "./ImageLightbox.jsx";

function ZoomHintIcon() {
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
      <circle cx="11" cy="11" r="6" />
      <line x1="15.5" y1="15.5" x2="21" y2="21" />
      <line x1="11" y1="8.5" x2="11" y2="13.5" />
      <line x1="8.5" y1="11" x2="13.5" y2="11" />
    </svg>
  );
}

export default function ScreenshotGallery({ items }) {
  const [failedUrls, setFailedUrls] = useState(() => new Set());
  const [activeIndex, setActiveIndex] = useState(null);
  const list = Array.isArray(items) ? items : [];
  const visibleItems = list.filter(
    (item) => item && typeof item.url === "string" && item.url && !failedUrls.has(item.url)
  );

  useEffect(() => {
    if (activeIndex !== null && activeIndex >= visibleItems.length) {
      setActiveIndex(null);
    }
  }, [activeIndex, visibleItems.length]);

  if (!visibleItems.length) return null;

  return (
    <>
      <div className="screenshot-grid">
        {visibleItems.map((item, indexNo) => {
          const label = item.alt || item.caption || `预览图 ${indexNo + 1}`;
          return (
            <figure key={`${item.url}-${indexNo}`}>
              <button
                type="button"
                className="screenshot-thumb"
                onClick={() => setActiveIndex(indexNo)}
                aria-label={`放大查看：${label}`}
              >
                <img
                  src={item.url}
                  alt={item.alt || `预览图 ${indexNo + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedUrls((previous) => {
                      const next = new Set(previous);
                      next.add(item.url);
                      return next;
                    })
                  }
                />
                <span className="screenshot-zoom-hint" aria-hidden="true">
                  <ZoomHintIcon />
                </span>
              </button>
            </figure>
          );
        })}
      </div>
      {activeIndex !== null && activeIndex < visibleItems.length ? (
        <ImageLightbox
          items={visibleItems}
          index={activeIndex}
          onIndexChange={setActiveIndex}
          onClose={() => setActiveIndex(null)}
        />
      ) : null}
    </>
  );
}
