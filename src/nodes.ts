import type {
  Block,
  DividerNodeStyle,
  DividerPosition,
  ImageNodeSize,
  NodeData,
  NodeType,
  SpacerUnit,
} from './core.ts';

export type NodeTypeMeta = {
  type: NodeType;
  label: string;
  icon: string;
  title: string;
};

export const NODE_TYPES: NodeTypeMeta[] = [
  { type: 'message', label: '대사', icon: '💬', title: '일반/시스템 메시지 작성' },
  { type: 'image', label: '이미지', icon: '🖼', title: '로그 중간에 이미지 삽입' },
  { type: 'divider', label: '구분선', icon: '―', title: '구분선·여백·전환 문구 삽입' },
];

export const IMAGE_SIZE_OPTIONS: { value: ImageNodeSize; label: string; maxWidth: string }[] = [
  { value: 'small', label: '작게 (260px)', maxWidth: '260px' },
  { value: 'medium', label: '보통 (460px)', maxWidth: '460px' },
  { value: 'large', label: '크게 (680px)', maxWidth: '680px' },
  { value: 'full', label: '전체 폭', maxWidth: '100%' },
];

export const DIVIDER_STYLE_OPTIONS: { value: DividerNodeStyle; label: string }[] = [
  { value: 'none', label: '없음 (여백·문구만)' },
  { value: 'solid', label: '실선 (───)' },
  { value: 'dashed', label: '점선 (- - -)' },
  { value: 'dotted', label: '촘촘한 점선 (···)' },
  { value: 'double', label: '이중선 (═══)' },
  { value: 'ornament', label: '장식 (─ ✦ ─)' },
  { value: 'quote', label: '인용구 (“ ”)' },
  { value: 'bracket', label: '대괄호 ([ ])' },
];

export const DIVIDER_POSITION_OPTIONS: { value: DividerPosition; label: string }[] = [
  { value: 'top', label: '상' },
  { value: 'middle', label: '중' },
  { value: 'bottom', label: '하' },
];

export const DEFAULT_SPACER_HEIGHT = 48;
export const MIN_SPACER_HEIGHT = 0;
export const MAX_SPACER_HEIGHT_PX = 400;
export const MAX_SPACER_HEIGHT_VH = 100;

export function getNodeType(
  block?: { nodeType?: string } | null,
): NodeType {
  const t = block?.nodeType;
  if (t === 'image') return 'image';
  if (t === 'divider' || t === 'spacer') return 'divider';
  return 'message';
}

export function isSpecialNode(
  block?: { nodeType?: string } | null,
): boolean {
  return getNodeType(block) !== 'message';
}

export function normalizeSpacerUnit(raw: unknown): SpacerUnit {
  return raw === 'vh' ? 'vh' : 'px';
}

export function getMaxSpacerHeight(unit: SpacerUnit): number {
  return unit === 'vh' ? MAX_SPACER_HEIGHT_VH : MAX_SPACER_HEIGHT_PX;
}

export function clampSpacerHeight(raw: unknown, unit: SpacerUnit = 'px'): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return 0;
  return Math.min(getMaxSpacerHeight(unit), Math.max(MIN_SPACER_HEIGHT, Math.round(num)));
}

export function normalizeImageSize(raw: unknown): ImageNodeSize {
  if (raw === 'small' || raw === 'medium' || raw === 'large' || raw === 'full') {
    return raw;
  }
  return 'medium';
}

export function normalizeDividerStyle(raw: unknown): DividerNodeStyle {
  if (
    raw === 'none' ||
    raw === 'solid' ||
    raw === 'dashed' ||
    raw === 'dotted' ||
    raw === 'double' ||
    raw === 'ornament' ||
    raw === 'quote' ||
    raw === 'bracket'
  ) {
    return raw;
  }
  return 'solid';
}

export function normalizeOptionalDividerPosition(
  raw: unknown,
): DividerPosition | undefined {
  if (raw === 'top' || raw === 'middle' || raw === 'bottom') {
    return raw;
  }
  return undefined;
}

export function normalizeDividerPosition(raw: unknown): DividerPosition {
  return normalizeOptionalDividerPosition(raw) ?? 'middle';
}

export function formatSpacerUnitLabel(unit?: SpacerUnit): string {
  return normalizeSpacerUnit(unit) === 'vh' ? '%' : 'px';
}

export function formatSpacerDisplay(height?: number, unit?: SpacerUnit): string {
  const u = normalizeSpacerUnit(unit);
  const h = clampSpacerHeight(height, u);
  return `${h}${formatSpacerUnitLabel(u)}`;
}

export function getDividerJustifyCss(position?: DividerPosition): string {
  const pos = normalizeDividerPosition(position);
  if (pos === 'top') return 'flex-start';
  if (pos === 'bottom') return 'flex-end';
  return 'center';
}

export function normalizeNodeData(
  nodeType: NodeType,
  raw: unknown,
): NodeData | undefined {
  if (nodeType === 'message') return undefined;
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (nodeType === 'image') {
    const imageUrl = typeof obj.imageUrl === 'string' ? obj.imageUrl.trim() : '';
    const imageSize = normalizeImageSize(obj.imageSize);
    return {
      imageUrl,
      imageSize,
    };
  }
  const spacerUnit = normalizeSpacerUnit(obj.spacerUnit);
  const dividerStyle = normalizeDividerStyle(obj.dividerStyle);
  const dividerPosition = normalizeOptionalDividerPosition(obj.dividerPosition);
  const dividerColor =
    typeof obj.dividerColor === 'string' ? obj.dividerColor.trim() : '';
  const spacerHeight = clampSpacerHeight(obj.spacerHeight ?? 0, spacerUnit);
  return {
    dividerStyle,
    ...(dividerColor ? { dividerColor } : {}),
    ...(dividerPosition ? { dividerPosition } : {}),
    spacerHeight,
    spacerUnit,
  };
}

export function hasDividerCustomOverride(data?: NodeData | null): boolean {
  return Boolean(data?.dividerColor?.trim() || data?.dividerPosition);
}

export function enableDividerCustomOverride(
  data: NodeData | undefined,
  defaults: { color?: string; position?: DividerPosition },
): NodeData {
  const base = normalizeNodeData('divider', data) ?? {};
  return {
    ...base,
    dividerColor: base.dividerColor?.trim() || defaults.color?.trim() || '#262626',
    dividerPosition: base.dividerPosition ?? normalizeDividerPosition(defaults.position),
  };
}

export function clearDividerCustomOverride(data: NodeData | undefined): NodeData {
  const { dividerColor: _c, dividerPosition: _p, ...rest } = data ?? {};
  return normalizeNodeData('divider', rest) ?? {
    dividerStyle: 'solid',
    spacerHeight: 0,
    spacerUnit: 'px',
  };
}

export function createNodeBlock(
  nodeType: Exclude<NodeType, 'message'>,
  params: {
    channel?: string;
    text?: string;
    nodeData?: NodeData;
  },
): Block {
  const normalizedData = normalizeNodeData(nodeType, params.nodeData);
  return {
    id: crypto.randomUUID(),
    characterId: null,
    speaker: '',
    sourceType: '',
    text: (params.text ?? '').trim(),
    diceResult: '',
    timestamp: '',
    channel: params.channel ?? '',
    nodeType,
    ...(normalizedData ? { nodeData: normalizedData } : {}),
  };
}

export function getImageMaxWidthCss(size?: ImageNodeSize): string {
  return (
    IMAGE_SIZE_OPTIONS.find((opt) => opt.value === normalizeImageSize(size))?.maxWidth ??
    '460px'
  );
}

export function getNodeTypeLabel(nodeType: NodeType): string {
  return NODE_TYPES.find((meta) => meta.type === nodeType)?.label ?? '대사';
}

export function getNodeSummaryLabel(b: Block): string {
  const type = getNodeType(b);
  if (type === 'image') {
    const caption = b.text.trim();
    return caption ? `[이미지] ${caption}` : '[이미지 노드]';
  }
  if (type === 'divider') {
    const style = normalizeDividerStyle(b.nodeData?.dividerStyle);
    const unit = normalizeSpacerUnit(b.nodeData?.spacerUnit);
    const h = clampSpacerHeight(b.nodeData?.spacerHeight, unit);
    const label = b.text.trim();
    if (style === 'none' && !label) {
      return `[구분선 · 여백 ${formatSpacerDisplay(h, unit)}]`;
    }
    const base = label ? `[구분선] ${label}` : '[구분선]';
    return h > 0 ? `${base} (여백 ${formatSpacerDisplay(h, unit)})` : base;
  }
  return b.text || b.diceResult || '(빈 메시지)';
}
