import type { Block } from './core.ts';
import { getNodeType } from './nodes.ts';

export interface RangeSpan {
  start: number;
  end: number;
}

export interface CollapseRangeOptions {
  /** Total number of items in the list */
  totalCount?: number;
  /** Height of the scrollbar track in pixels */
  trackHeightPx?: number;
  /** Height of the scrollbar thumb in pixels (for travel range compensation) */
  thumbHeightPx?: number;
  /** Minimum visual height of a marker in pixels (default: 2) */
  minMarkerPx?: number;
}

/**
 * Estimates the native scrollbar thumb height in pixels.
 * Returns 0 when content fits without scrolling.
 */
export function computeThumbHeight(
  clientHeight: number,
  scrollHeight: number,
  trackHeight: number,
  minThumbPx = 30,
): number {
  if (scrollHeight <= clientHeight || clientHeight <= 0 || trackHeight <= 0) {
    return 0;
  }
  const raw = (clientHeight / scrollHeight) * trackHeight;
  return Math.min(trackHeight, Math.max(minThumbPx, raw));
}

/**
 * Groups sorted numerical indices into contiguous range spans.
 * When `totalCount` and `trackHeightPx` are provided, indices whose visual
 * markers would overlap or touch within `minMarkerPx` on screen are also merged
 * into a single band, accounting for scrollbar thumb travel range.
 */
export function collapseToRanges(
  indices: number[],
  options?: CollapseRangeOptions,
): RangeSpan[] {
  if (!indices.length) return [];

  const totalCount = options?.totalCount ?? 0;
  const trackHeightPx = options?.trackHeightPx ?? 0;
  const thumbHeightPx = options?.thumbHeightPx ?? 0;
  const minMarkerPx = options?.minMarkerPx ?? 2;

  const travelPx = Math.max(0, trackHeightPx - thumbHeightPx);
  const useVisualMerge = totalCount > 0 && travelPx > 0;
  const pxPerItem = useVisualMerge ? travelPx / totalCount : 0;
  const offsetPx = thumbHeightPx / 2;

  const ranges: RangeSpan[] = [];
  let curStart = indices[0];
  let curEnd = indices[0];

  for (let i = 1; i < indices.length; i++) {
    const idx = indices[i];
    let shouldMerge = idx === curEnd + 1;

    if (!shouldMerge && useVisualMerge) {
      const curStartPx = offsetPx + curStart * pxPerItem;
      const curEndPx = offsetPx + (curEnd + 1) * pxPerItem;
      const curVisualBottomPx = Math.max(curStartPx + minMarkerPx, curEndPx);
      const nextTopPx = offsetPx + idx * pxPerItem;

      if (nextTopPx <= curVisualBottomPx) {
        shouldMerge = true;
      }
    }

    if (shouldMerge) {
      curEnd = idx;
    } else {
      ranges.push({ start: curStart, end: curEnd });
      curStart = idx;
      curEnd = idx;
    }
  }
  ranges.push({ start: curStart, end: curEnd });
  return ranges;
}

/**
 * Computes percentage top & height for a single index or range span,
 * compensating for scrollbar thumb height so markers align with the thumb center.
 */
export function getMarkerBoundsPercent(
  startIndex: number,
  endIndex: number,
  totalCount: number,
  trackHeightPx = 0,
  thumbHeightPx = 0,
): { topPercent: number; heightPercent: number } {
  if (totalCount <= 0) return { topPercent: 0, heightPercent: 0 };

  if (trackHeightPx > 0 && thumbHeightPx > 0 && thumbHeightPx < trackHeightPx) {
    const travel = trackHeightPx - thumbHeightPx;
    const offset = thumbHeightPx / 2;
    const startPx = offset + (startIndex / totalCount) * travel;
    const endPx = offset + ((endIndex + 1) / totalCount) * travel;
    return {
      topPercent: (startPx / trackHeightPx) * 100,
      heightPercent: Math.max(0, ((endPx - startPx) / trackHeightPx) * 100),
    };
  }

  const topPercent = (startIndex / totalCount) * 100;
  const heightPercent = ((endIndex - startIndex + 1) / totalCount) * 100;
  return { topPercent, heightPercent };
}

export interface PositionCollapseOptions {
  /** Total scrollable content height in pixels */
  contentHeightPx: number;
  /** Top padding before index 0 in pixels */
  topPaddingPx?: number;
  /** Height of the scrollbar track in pixels */
  trackHeightPx?: number;
  /** Minimum visual height of a marker in pixels (default: 2) */
  minMarkerPx?: number;
}

/**
 * Groups sorted item indices into visual spans using cumulative pixel `positions`,
 * merging consecutive items or items whose markers overlap within `minMarkerPx`
 * on the full-track `[0 .. trackHeightPx]` coordinate space.
 */
export function collapsePositionRanges(
  indices: number[],
  positions: ArrayLike<number>,
  options: PositionCollapseOptions,
): RangeSpan[] {
  if (!indices.length || positions.length < 2) return [];
  const {
    contentHeightPx,
    topPaddingPx = 0,
    trackHeightPx = 0,
    minMarkerPx = 2,
  } = options;
  const useVisualMerge = contentHeightPx > 0 && trackHeightPx > 0;
  const scale = useVisualMerge ? trackHeightPx / contentHeightPx : 0;

  const ranges: RangeSpan[] = [];
  let curStart = indices[0];
  let curEnd = indices[0];

  for (let i = 1; i < indices.length; i++) {
    const idx = indices[i];
    let shouldMerge = idx === curEnd + 1;

    if (!shouldMerge && useVisualMerge) {
      const curStartPx = (topPaddingPx + (positions[curStart] ?? 0)) * scale;
      const curEndPx = (topPaddingPx + (positions[curEnd + 1] ?? positions[curEnd] ?? 0)) * scale;
      const curVisualBottomPx = Math.max(curStartPx + minMarkerPx, curEndPx);
      const nextTopPx = (topPaddingPx + (positions[idx] ?? 0)) * scale;
      if (nextTopPx <= curVisualBottomPx) {
        shouldMerge = true;
      }
    }

    if (shouldMerge) {
      curEnd = idx;
    } else {
      ranges.push({ start: curStart, end: curEnd });
      curStart = idx;
      curEnd = idx;
    }
  }
  ranges.push({ start: curStart, end: curEnd });
  return ranges;
}

/**
 * Computes linear full-track `[0% .. 100%]` bounds for an index span
 * using actual cumulative item pixel `positions`.
 */
export function getPositionMarkerBoundsPercent(
  startIndex: number,
  endIndex: number,
  positions: ArrayLike<number>,
  contentHeightPx: number,
  topPaddingPx = 0,
): { topPercent: number; heightPercent: number } {
  if (contentHeightPx <= 0 || positions.length < 2) {
    return { topPercent: 0, heightPercent: 0 };
  }
  const maxIdx = positions.length - 2;
  const safeStart = Math.max(0, Math.min(maxIdx, startIndex));
  const safeEnd = Math.max(safeStart, Math.min(maxIdx, endIndex));
  const startPx = topPaddingPx + (positions[safeStart] ?? 0);
  const endPx = topPaddingPx + (positions[safeEnd + 1] ?? positions[safeStart] ?? 0);
  const topPercent = Math.max(0, Math.min(100, (startPx / contentHeightPx) * 100));
  const heightPercent = Math.max(0, Math.min(100 - topPercent, ((endPx - startPx) / contentHeightPx) * 100));
  return { topPercent, heightPercent };
}

/**
 * Computes custom scrollbar thumb layout so every visible item in `[scrollTop, scrollTop + viewportHeight]`
 * falls inside `[topPx, topPx + heightPx]` whenever `heightPx >= (viewportHeight / contentHeight) * trackHeight`.
 */
export function computeViewportThumbLayout(
  scrollTop: number,
  viewportHeight: number,
  contentHeight: number,
  trackHeightPx: number,
  minThumbPx = 18,
): { visible: boolean; topPx: number; heightPx: number } {
  if (
    trackHeightPx <= 0 ||
    viewportHeight <= 0 ||
    contentHeight <= viewportHeight + 1
  ) {
    return { visible: false, topPx: 0, heightPx: 0 };
  }
  const rawHeight = (viewportHeight / contentHeight) * trackHeightPx;
  const heightPx = Math.min(trackHeightPx, Math.max(minThumbPx, rawHeight));
  const maxScroll = Math.max(1, contentHeight - viewportHeight);
  const ratio = Math.max(0, Math.min(1, scrollTop / maxScroll));
  const travel = Math.max(0, trackHeightPx - heightPx);
  return {
    visible: true,
    topPx: ratio * travel,
    heightPx,
  };
}

function countEstimatedLines(text: string, charsPerLine: number): number {
  if (!text) return 1;
  const parts = text.split('\n');
  let lines = 0;
  for (let i = 0; i < parts.length; i++) {
    lines += Math.max(1, Math.ceil(parts[i].length / charsPerLine));
  }
  return Math.max(1, lines);
}

/**
 * Estimates an unmeasured timeline block's rendered height in pixels
 * to improve virtual scroll totalHeight and scrollbar marker accuracy before scrolling.
 */
export function estimateBlockHeight(block: Block): number {
  const nodeType = getNodeType(block);
  if (nodeType === 'image') {
    const size = block.nodeData?.imageSize;
    const base =
      size === 'small' ? 180 : size === 'large' ? 320 : size === 'full' ? 380 : 250;
    return base + (block.text.trim() ? 24 : 0);
  }
  if (nodeType === 'divider') {
    const unit = block.nodeData?.spacerUnit === 'vh' ? 'vh' : 'px';
    const rawH = Math.max(0, block.nodeData?.spacerHeight ?? 0);
    const spacerPx = unit === 'vh' ? Math.round((rawH / 100) * 700) : rawH;
    return Math.max(44, spacerPx + (block.text.trim() ? 24 : 16));
  }
  if (block.sourceType === 'system') {
    const lines = countEstimatedLines(block.text, 56);
    return Math.max(38, 18 + lines * 21 + (block.diceResult ? 22 : 0));
  }
  const lines = countEstimatedLines(block.text, 46);
  return Math.max(64, 42 + lines * 22 + (block.diceResult ? 22 : 0));
}
