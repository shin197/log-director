import type {
  Block,
  DividerNodeStyle,
  ImageNodeSize,
  NodeData,
  NodeType,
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
  { type: 'divider', label: '구분선', icon: '―', title: '장면·시간 전환 구분선 삽입' },
  { type: 'spacer', label: '여백', icon: '↕', title: '세로 간격(여백) 삽입' },
];

export const IMAGE_SIZE_OPTIONS: { value: ImageNodeSize; label: string; maxWidth: string }[] = [
  { value: 'small', label: '작게 (260px)', maxWidth: '260px' },
  { value: 'medium', label: '보통 (460px)', maxWidth: '460px' },
  { value: 'large', label: '크게 (680px)', maxWidth: '680px' },
  { value: 'full', label: '전체 폭', maxWidth: '100%' },
];

export const DIVIDER_STYLE_OPTIONS: { value: DividerNodeStyle; label: string }[] = [
  { value: 'solid', label: '실선 (───)' },
  { value: 'dashed', label: '점선 (- - -)' },
  { value: 'dotted', label: '촘촘한 점선 (···)' },
  { value: 'double', label: '이중선 (═══)' },
  { value: 'ornament', label: '장식 (─ ✦ ─)' },
];

export const DEFAULT_SPACER_HEIGHT = 48;
export const MIN_SPACER_HEIGHT = 8;
export const MAX_SPACER_HEIGHT = 400;
export const SPACER_HEIGHT_PRESETS = [16, 32, 48, 80, 120];

export function getNodeType(block?: Pick<Block, 'nodeType'> | null): NodeType {
  const t = block?.nodeType;
  if (t === 'image' || t === 'divider' || t === 'spacer') return t;
  return 'message';
}

export function isSpecialNode(block?: Pick<Block, 'nodeType'> | null): boolean {
  return getNodeType(block) !== 'message';
}

export function clampSpacerHeight(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_SPACER_HEIGHT;
  return Math.min(MAX_SPACER_HEIGHT, Math.max(MIN_SPACER_HEIGHT, Math.round(num)));
}

export function normalizeImageSize(raw: unknown): ImageNodeSize {
  if (raw === 'small' || raw === 'medium' || raw === 'large' || raw === 'full') {
    return raw;
  }
  return 'medium';
}

export function normalizeDividerStyle(raw: unknown): DividerNodeStyle {
  if (
    raw === 'solid' ||
    raw === 'dashed' ||
    raw === 'dotted' ||
    raw === 'double' ||
    raw === 'ornament'
  ) {
    return raw;
  }
  return 'solid';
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
  if (nodeType === 'divider') {
    const dividerStyle = normalizeDividerStyle(obj.dividerStyle);
    const dividerColor =
      typeof obj.dividerColor === 'string' ? obj.dividerColor.trim() : '';
    return {
      dividerStyle,
      ...(dividerColor ? { dividerColor } : {}),
    };
  }
  return {
    spacerHeight: clampSpacerHeight(obj.spacerHeight),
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
    text: nodeType === 'spacer' ? '' : (params.text ?? '').trim(),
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
    const label = b.text.trim();
    return label ? `[구분선] ${label}` : '[구분선]';
  }
  if (type === 'spacer') {
    const h = clampSpacerHeight(b.nodeData?.spacerHeight);
    return `[여백 ${h}px]`;
  }
  return b.text || b.diceResult || '(빈 메시지)';
}
