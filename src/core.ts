import { transformBody, validFormats, type Format } from './inline.ts';
import { systemCharacter } from './systemCharacter.ts';
import { migrateCharacters } from './characters.ts';
import { normalizeScenes, normalizeSections } from './scenes.ts';
import {
  isSafeImageUrl,
  parseHtmlLog,
  parseMarkdownLog,
  parseTxtLog,
} from './importFormats.ts';
import {
  type ImagePool,
  internImageUrl,
  normalizeProjectImagePool,
} from './imagePool.ts';
import type { DisplaySettings } from './presentation';
import { normalizeProjectStyles, type ProjectStyles } from './styles.ts';
import { getNodeType, normalizeNodeData } from './nodes.ts';
export type Character = {
  id: string;
  systemBadge?: string;
  name: string;
  iconUrl: string;
  color: string;
  faces: { name: string; iconUrl: string }[];
  styleIds?: string[];
};
export type NodeType = 'message' | 'image' | 'divider';
export type ImageNodeSize = 'small' | 'medium' | 'large' | 'full';
export type DividerNodeStyle =
  | 'none'
  | 'solid'
  | 'dashed'
  | 'dotted'
  | 'double'
  | 'ornament'
  | 'quote'
  | 'bracket';
export type SpacerUnit = 'px' | 'vh';
export type DividerPosition = 'top' | 'middle' | 'bottom';
export type NodeData = {
  imageUrl?: string;
  imageSize?: ImageNodeSize;
  dividerStyle?: DividerNodeStyle;
  dividerColor?: string;
  dividerPosition?: DividerPosition;
  spacerHeight?: number;
  spacerUnit?: SpacerUnit;
};
export type Block = {
  inlineFormats?: Format[];
  diceFormats?: Format[];
  characterId?: string | null;
  id: string;
  sourceIndex?: number;
  sourceFileIndex?: number;
  speaker?: string;
  text: string;
  diceResult: string;
  color?: string;
  iconUrl?: string;
  timestamp?: string;
  channel?: string;
  sourceType?: string;
  styleIds?: string[];
  nodeType?: NodeType;
  nodeData?: NodeData;
};
export type Scene = {
  id: string;
  name: string;
  messageId: string;
};
export type Section = {
  id: string;
  name: string;
  startMessageId: string;
  endMessageId: string;
  collapsed?: boolean;
};
export type OriginalFile = {
  name: string;
  raw: string;
};
export type QuickCharacterSlot = {
  speaker: string;
  characterId: string | null;
  iconUrl: string;
  color?: string;
};
export const PROJECT_FORMAT = 'log-director' as const;
export const LEGACY_PROJECT_FORMAT = 'log-studio' as const;
export type ProjectFormat = typeof PROJECT_FORMAT | typeof LEGACY_PROJECT_FORMAT;

export type Project = {
  format: ProjectFormat;
  version: 1;
  title: string;
  original: OriginalFile[];
  images?: ImagePool;
  blocks: Block[];
  characters?: Character[];
  scenes?: Scene[];
  sections?: Section[];
  styles?: ProjectStyles;
  display?: DisplaySettings;
  quickSlots?: Record<string, QuickCharacterSlot>;
  expressions?: { speaker: string; iconUrl: string; name: string }[];
};
export const blank = (): Project => ({
  format: PROJECT_FORMAT,
  version: 1,
  title: '새 로그',
  original: [],
  blocks: [],
  characters: [systemCharacter()],
});
export function validateLogStudioProject(d: any): Project {
  if (
    !d ||
    (d.format !== PROJECT_FORMAT && d.format !== LEGACY_PROJECT_FORMAT) ||
    d.version !== 1 ||
    typeof d.title !== 'string' ||
    !Array.isArray(d.blocks) ||
    !d.blocks.every(
      (b: any) =>
        typeof b.id === 'string' &&
        typeof b.text === 'string' &&
        (typeof b.speaker === 'string' ||
          (b.speaker == null &&
            (b.sourceType === 'system' ||
              b.nodeType === 'image' ||
              b.nodeType === 'divider' ||
              b.nodeType === 'spacer'))) &&
        typeof b.diceResult === 'string',
    ) ||
    new Set(d.blocks.map((b: any) => b.id)).size !== d.blocks.length ||
    !Array.isArray(d.original) ||
    !d.original.every(
      (o: any) => o && typeof o.raw === 'string' && typeof o.name === 'string',
    ) ||
    (d.images !== undefined &&
      (!d.images ||
        typeof d.images !== 'object' ||
        Array.isArray(d.images) ||
        !Object.values(d.images).every((v: unknown) => typeof v === 'string')))
  )
    throw Error('프로젝트 구조를 확인해주세요.');
  const migrated = migrateCharacters({ ...d, format: PROJECT_FORMAT });
  migrated.blocks = migrated.blocks.map((b) => {
    if (b.diceFormats !== undefined) b = {...b, diceFormats: validFormats({text:b.diceResult, inlineFormats:b.diceFormats})};
    if (b.inlineFormats !== undefined) b = {...b, inlineFormats: validFormats(b)};
    const rawType = (b as { nodeType?: string }).nodeType;
    const nodeType = getNodeType(b);
    if (nodeType === 'message') {
      if (!b.nodeType && !b.nodeData) return b;
      const { nodeType: _nt, nodeData: _nd, ...rest } = b;
      return rest;
    }
    const rawData =
      rawType === 'spacer'
        ? {
            dividerStyle: 'none',
            dividerPosition: 'middle',
            spacerUnit: 'px',
            spacerHeight: b.nodeData?.spacerHeight ?? 48,
          }
        : b.nodeData;
    return {
      ...b,
      characterId: null,
      speaker: b.speaker ?? '',
      sourceType: '',
      nodeType,
      nodeData: normalizeNodeData(nodeType, rawData),
    };
  });
  if (Array.isArray(d.scenes)) {
    migrated.scenes = normalizeScenes(d.scenes, migrated.blocks);
  }
  if (Array.isArray(d.sections)) {
    migrated.sections = normalizeSections(d.sections, migrated.scenes, migrated.blocks);
  } else {
    delete migrated.sections;
  }
  if (d.styles && typeof d.styles === 'object') {
    migrated.styles = normalizeProjectStyles(d.styles);
  }
  if (d.quickSlots && typeof d.quickSlots === 'object' && !Array.isArray(d.quickSlots)) {
    const cleanSlots: Record<string, QuickCharacterSlot> = {};
    for (const [k, v] of Object.entries(d.quickSlots)) {
      if (!/^[1-9]$/.test(k) || !v || typeof v !== 'object') continue;
      const item = v as any;
      if (typeof item.speaker !== 'string') continue;
      cleanSlots[k] = {
        speaker: item.speaker,
        characterId: typeof item.characterId === 'string' ? item.characterId : null,
        iconUrl: typeof item.iconUrl === 'string' ? item.iconUrl : '',
        ...(typeof item.color === 'string' && item.color ? { color: item.color } : {}),
      };
    }
    if (Object.keys(cleanSlots).length > 0) {
      migrated.quickSlots = cleanSlots;
    } else {
      delete migrated.quickSlots;
    }
  }
  return normalizeProjectImagePool(migrated);
}

export function parse(raw: string, name: string): Project {
  const cleaned = raw.replace(/^\uFEFF/, '');
  const trimmed = cleaned.trimStart();
  const lowerName = name.toLowerCase();

  if (
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.htm') ||
    trimmed.startsWith('<')
  ) {
    const { title, blocks } = parseHtmlLog(cleaned, name);
    return normalizeProjectImagePool(
      migrateCharacters({
        format: PROJECT_FORMAT,
        version: 1,
        title,
        original: [{ name, raw }],
        blocks,
      }),
    );
  }

  if (
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.markdown') ||
    (!trimmed.startsWith('{') &&
      (/^\s*#\s+/m.test(trimmed) || /^\*\*.+?\*\*.*:\s*$/m.test(trimmed)))
  ) {
    const { title, blocks } = parseMarkdownLog(cleaned, name);
    return normalizeProjectImagePool(
      migrateCharacters({
        format: PROJECT_FORMAT,
        version: 1,
        title,
        original: [{ name, raw }],
        blocks,
      }),
    );
  }

  if (
    lowerName.endsWith('.txt') ||
    (!lowerName.endsWith('.json') && !trimmed.startsWith('{') && !trimmed.startsWith('['))
  ) {
    const { title, blocks } = parseTxtLog(cleaned, name);
    return normalizeProjectImagePool(
      migrateCharacters({
        format: PROJECT_FORMAT,
        version: 1,
        title,
        original: [{ name, raw }],
        blocks,
      }),
    );
  }

  const d = JSON.parse(cleaned);
  if (d.format === PROJECT_FORMAT || d.format === LEGACY_PROJECT_FORMAT) {
    return validateLogStudioProject(d);
  }
  if (!Array.isArray(d.messages)) throw Error('messages 배열을 가진 JSON이 필요합니다.');
  const imagesMap =
    d.images && typeof d.images === 'object'
      ? (d.images as Record<string, unknown>)
      : null;
  const pool: ImagePool = {};
  const internCache = new Map<string, string>();
  const resolvedSourceCache = new Map<string, string>();
  const resolveAndIntern = (rawUrl: string): string => {
    const hit = resolvedSourceCache.get(rawUrl);
    if (hit !== undefined) return hit;
    const ref = internImageUrl(rawUrl, pool, internCache);
    resolvedSourceCache.set(rawUrl, ref);
    return ref;
  };
  const resolveImageRefOrUrl = (refVal: unknown, urlVal: unknown): string => {
    if (typeof refVal === 'string' && refVal) {
      if (isSafeImageUrl(refVal)) return resolveAndIntern(refVal);
      const mapped = imagesMap?.[refVal];
      if (typeof mapped === 'string' && isSafeImageUrl(mapped)) {
        return resolveAndIntern(mapped);
      }
    } else if (typeof urlVal === 'string') {
      return resolveAndIntern(urlVal);
    }
    return '';
  };

  const blocks: Block[] = d.messages.map((m: any, i: number) => {
    const isSpecialType =
      m && (m.type === 'image' || m.type === 'divider' || m.type === 'spacer');
    if (
      !m ||
      (!isSpecialType && typeof m.text !== 'string') ||
      (m.text !== undefined && typeof m.text !== 'string') ||
      (m.speaker !== undefined &&
        !(m.type === 'system' && m.speaker === null) &&
        typeof m.speaker !== 'string') ||
      (m.diceResult !== undefined && typeof m.diceResult !== 'string')
    )
      throw Error(`${i + 1}번째 메시지 형식을 확인해주세요. 원본은 변경되지 않았습니다.`);

    if (isSpecialType) {
      const isLegacySpacer = m.type === 'spacer';
      const nodeType: Exclude<NodeType, 'message'> =
        m.type === 'image' ? 'image' : 'divider';
      const channel = typeof m.channelName === 'string' ? m.channelName.trim() : '';
      const text = isLegacySpacer
        ? ''
        : typeof m.caption === 'string'
          ? m.caption
          : (m.text ?? '');
      const rawData =
        nodeType === 'image'
          ? {
              imageUrl: resolveImageRefOrUrl(m.imageRef, m.imageUrl),
              imageSize: m.imageSize,
            }
          : isLegacySpacer
            ? {
                dividerStyle: 'none',
                dividerPosition: 'middle',
                spacerUnit: 'px',
                spacerHeight: m.spacerHeight ?? 48,
              }
            : {
                dividerStyle: m.dividerStyle,
                dividerColor: m.dividerColor,
                dividerPosition: m.dividerPosition,
                spacerHeight: m.spacerHeight,
                spacerUnit: m.spacerUnit,
              };
      return {
        id: crypto.randomUUID(),
        sourceIndex: i,
        characterId: null,
        speaker: '',
        text,
        diceResult: '',
        channel,
        sourceType: '',
        nodeType,
        nodeData: normalizeNodeData(nodeType, rawData),
      };
    }

    const iconUrl = resolveImageRefOrUrl(m.iconImage, m.iconUrl);
    return {
      id: crypto.randomUUID(),
      sourceIndex: i,
      ...(m.type === 'system' ? {} : { speaker: m.speaker ?? '' }),
      text: m.text,
      ...(Array.isArray(m.inlineFormats) ? {inlineFormats:validFormats(m)} : {}),
      diceResult: m.diceResult ?? '',
      ...(Array.isArray(m.diceFormats) ? {diceFormats:validFormats({text:m.diceResult ?? '',inlineFormats:m.diceFormats})} : {}),
      color: typeof m.color === 'string' ? m.color : '',
      iconUrl,
      timestamp: typeof m.timestamp === 'string' ? m.timestamp : '',
      channel: typeof m.channelName === 'string' ? m.channelName.trim() : '',
      sourceType: typeof m.type === 'string' ? m.type : '',
    };
  });
  return normalizeProjectImagePool(
    migrateCharacters({
      format: PROJECT_FORMAT,
      version: 1,
      title: typeof d.title === 'string' ? d.title : name,
      original: [{ name, raw }],
      ...(Object.keys(pool).length > 0 ? { images: pool } : {}),
      blocks,
    }),
  );
}
// A completed draft is a full block. Merging it into the old block would restore cleared fields.
export function saveEditedBlock(p: Project, draft: Block): Project {
  return { ...p, blocks: p.blocks.map(b => b.id === draft.id ? draft : b) };
}

export function replaceBlocks(
  p: Project,
  ids: Set<string>,
  find: string,
  to: string,
  useRegex = false,
  formats?: Format[],
): Project {
  if (!find) return p;
  return {
    ...p,
    blocks: p.blocks.map((b) =>
      ids.has(b.id) ? { ...b, ...transformBody(b, find, to, '', '', useRegex, formats) } : b,
    ),
  };
}
