import { useEffect, useMemo, useRef, useState } from 'react';
import type { Block, Scene } from './core';
import {
  collapsePositionRanges,
  collapseToRanges,
  computeViewportThumbLayout,
  getMarkerBoundsPercent,
  getPositionMarkerBoundsPercent,
} from './scrollbarOverview';

const MIN_MARKER_PX = 2;
const MIN_THUMB_PX = 18;
const SCROLL_TOP_PADDING = 14;
const SCROLL_BOTTOM_PADDING = 24;

export interface TimelineScrollbarOverlayProps {
  /** The current visible/paged list of blocks */
  items: Block[];
  /** Reference to the scrollable container to read/set scrollTop & scrollHeight */
  scrollerRef?: React.RefObject<HTMLDivElement | null>;
  /** Cumulative pixel positions from useVirtualScroll */
  positions?: Float64Array;
  /** Total estimated/measured items height from useVirtualScroll */
  totalHeight?: number;
  /** Current scrollTop from useVirtualScroll */
  scrollTop?: number;
  /** Current viewport clientHeight from useVirtualScroll */
  viewportHeight?: number;
  /** Scenes registered in the project */
  scenes?: Scene[];
  /** Set of currently selected block IDs */
  selectedIds?: Set<string>;
  /** Search predicate function when query is active */
  searchMatchPredicate?: ((b: Block) => boolean) | null;
  /** Whether search filter is currently applied (ON) */
  searchFilterActive?: boolean;
  /** Current search query string */
  query?: string;
}

export function TimelineScrollbarOverlay({
  items,
  scrollerRef,
  positions,
  totalHeight = 0,
  scrollTop = 0,
  viewportHeight = 0,
  scenes,
  selectedIds,
  searchMatchPredicate,
  searchFilterActive = false,
  query = '',
}: TimelineScrollbarOverlayProps) {
  const total = items.length;
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackHeight, setTrackHeight] = useState(600);
  const [dragging, setDragging] = useState(false);
  const dragStateRef = useRef<{ grabOffsetPx: number } | null>(null);

  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const measure = () => {
      const th = trackEl.clientHeight;
      if (th > 0) {
        setTrackHeight((prev) => (prev === th ? prev : th));
      }
    };

    const rafId = requestAnimationFrame(measure);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(trackEl);
    }
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [total]);

  const hasPositions = Boolean(positions && positions.length === total + 1 && totalHeight > 0);
  const effectiveViewportHeight = viewportHeight > 0 ? viewportHeight : trackHeight;
  const rawScrollerHeight = scrollerRef?.current?.scrollHeight ?? 0;
  const contentHeight = hasPositions
    ? Math.max(
        effectiveViewportHeight,
        totalHeight + SCROLL_TOP_PADDING + SCROLL_BOTTOM_PADDING,
        rawScrollerHeight,
      )
    : Math.max(effectiveViewportHeight, rawScrollerHeight);

  const thumb = computeViewportThumbLayout(
    scrollTop,
    effectiveViewportHeight,
    contentHeight,
    trackHeight,
    MIN_THUMB_PX,
  );

  const searchRanges = useMemo(() => {
    if (searchFilterActive || !query.trim() || !searchMatchPredicate || total === 0) {
      return [];
    }
    const matched: number[] = [];
    for (let i = 0; i < total; i++) {
      if (searchMatchPredicate(items[i])) {
        matched.push(i);
      }
    }
    if (hasPositions && positions) {
      return collapsePositionRanges(matched, positions, {
        contentHeightPx: contentHeight,
        topPaddingPx: SCROLL_TOP_PADDING,
        trackHeightPx: trackHeight,
        minMarkerPx: MIN_MARKER_PX,
      });
    }
    return collapseToRanges(matched, {
      totalCount: total,
      trackHeightPx: trackHeight,
      minMarkerPx: MIN_MARKER_PX,
    });
  }, [
    items,
    searchMatchPredicate,
    searchFilterActive,
    query,
    total,
    hasPositions,
    positions,
    contentHeight,
    trackHeight,
  ]);

  const selectedRanges = useMemo(() => {
    if (!selectedIds || selectedIds.size === 0 || total === 0) {
      return [];
    }
    const selectedIndices: number[] = [];
    for (let i = 0; i < total; i++) {
      if (selectedIds.has(items[i].id)) {
        selectedIndices.push(i);
      }
    }
    if (hasPositions && positions) {
      return collapsePositionRanges(selectedIndices, positions, {
        contentHeightPx: contentHeight,
        topPaddingPx: SCROLL_TOP_PADDING,
        trackHeightPx: trackHeight,
        minMarkerPx: MIN_MARKER_PX,
      });
    }
    return collapseToRanges(selectedIndices, {
      totalCount: total,
      trackHeightPx: trackHeight,
      minMarkerPx: MIN_MARKER_PX,
    });
  }, [items, selectedIds, total, hasPositions, positions, contentHeight, trackHeight]);

  const sceneMarkers = useMemo(() => {
    if (!scenes?.length || total === 0) {
      return [];
    }
    const idToIndex = new Map<string, number>();
    for (let i = 0; i < total; i++) {
      idToIndex.set(items[i].id, i);
    }
    const markers: { index: number; sceneId: string; name: string }[] = [];
    for (const s of scenes) {
      const idx = idToIndex.get(s.messageId);
      if (idx !== undefined) {
        markers.push({ index: idx, sceneId: s.id, name: s.name });
      }
    }
    return markers;
  }, [items, scenes, total]);

  if (total === 0) return null;

  const getBounds = (startIndex: number, endIndex: number) =>
    hasPositions && positions
      ? getPositionMarkerBoundsPercent(
          startIndex,
          endIndex,
          positions,
          contentHeight,
          SCROLL_TOP_PADDING,
        )
      : getMarkerBoundsPercent(startIndex, endIndex, total);

  function applyScrollFromPointer(clientY: number, grabOffsetPx: number) {
    const scroller = scrollerRef?.current;
    const trackEl = trackRef.current;
    if (!scroller || !trackEl || !thumb.visible) return;
    const trackRect = trackEl.getBoundingClientRect();
    const travel = Math.max(1, trackRect.height - thumb.heightPx);
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    if (maxScroll <= 0) return;
    const targetThumbTop = Math.max(
      0,
      Math.min(travel, clientY - trackRect.top - grabOffsetPx),
    );
    scroller.scrollTop = (targetThumbTop / travel) * maxScroll;
  }

  return (
    <div
      ref={trackRef}
      className={`scrollbar-marker-track is-interactive${dragging ? ' is-dragging' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0 || !thumb.visible) return;
        const trackEl = trackRef.current;
        if (!trackEl) return;
        e.preventDefault();
        const rect = trackEl.getBoundingClientRect();
        const localY = e.clientY - rect.top;
        const hitThumb =
          localY >= thumb.topPx && localY <= thumb.topPx + thumb.heightPx;
        const grabOffsetPx = hitThumb ? localY - thumb.topPx : thumb.heightPx / 2;
        dragStateRef.current = { grabOffsetPx };
        setDragging(true);
        trackEl.setPointerCapture?.(e.pointerId);
        if (!hitThumb) {
          applyScrollFromPointer(e.clientY, grabOffsetPx);
        }
      }}
      onPointerMove={(e) => {
        const drag = dragStateRef.current;
        if (!drag) return;
        applyScrollFromPointer(e.clientY, drag.grabOffsetPx);
      }}
      onPointerUp={(e) => {
        if (!dragStateRef.current) return;
        dragStateRef.current = null;
        setDragging(false);
        trackRef.current?.releasePointerCapture?.(e.pointerId);
      }}
      onPointerCancel={() => {
        dragStateRef.current = null;
        setDragging(false);
      }}
      onWheel={(e) => {
        const scroller = scrollerRef?.current;
        if (!scroller) return;
        scroller.scrollTop += e.deltaY;
      }}
    >
      {/* 0. Current Viewport Thumb (White translucent slider) */}
      {thumb.visible && (
        <div
          className="scrollbar-thumb"
          style={{
            transform: `translateY(${thumb.topPx}px)`,
            height: `${thumb.heightPx}px`,
          }}
        />
      )}

      {/* 1. Search Matches: Green translucent bands */}
      {searchRanges.map((r, i) => {
        const { topPercent, heightPercent } = getBounds(r.start, r.end);
        return (
          <div
            key={`search-${r.start}-${r.end}-${i}`}
            className="scrollbar-marker marker-search"
            style={{
              top: `${topPercent}%`,
              height: `max(${MIN_MARKER_PX}px, ${heightPercent}%)`,
            }}
          />
        );
      })}

      {/* 2. Selected Messages: Blue translucent bands */}
      {selectedRanges.map((r, i) => {
        const { topPercent, heightPercent } = getBounds(r.start, r.end);
        return (
          <div
            key={`sel-${r.start}-${r.end}-${i}`}
            className="scrollbar-marker marker-selected"
            style={{
              top: `${topPercent}%`,
              height: `max(${MIN_MARKER_PX}px, ${heightPercent}%)`,
            }}
          />
        );
      })}

      {/* 3. Scene Bookmarks: Yellow prominent ticks */}
      {sceneMarkers.map((m) => {
        const { topPercent } = getBounds(m.index, m.index);
        return (
          <div
            key={`scene-${m.sceneId}`}
            className="scrollbar-marker marker-scene"
            style={{
              top: `${topPercent}%`,
            }}
            title={m.name}
          />
        );
      })}
    </div>
  );
}
