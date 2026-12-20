import { SYSTEM_CHARACTER_ID, systemBadgeText } from './systemCharacter.ts';
import { inlineCss, motionCss, inlineHtml, inlineMarkdown } from './inline.ts';
import { defaultDisplay, displayTime } from './presentation.ts';
import { isSafeImageUrl } from './importFormats.ts';
import { hashDataUri, resolveImageUrl } from './imagePool.ts';
import { compileQueryUnion } from './query.ts';
import { computeSceneRanges, computeSectionRanges } from './scenes.ts';
import {
  clampSpacerHeight,
  getDividerJustifyCss,
  getImageMaxWidthCss,
  getNodeType,
  normalizeDividerPosition,
  normalizeDividerStyle,
  normalizeImageSize,
  normalizeSpacerUnit,
} from './nodes.ts';
import {
  buildMessageStyleObjects,
  createStyleResolver,
  defaultGlobalStyle,
  styleObjectToCssString,
} from './styles.ts';
import type { Project, Block } from './core';

export type ExportFormat = 'html' | 'txt' | 'json' | 'md';

export type ExportOptions = {
  query?: string;
  filters?: string[];
  showSystemChannel?: boolean;
  encodeBase64?: boolean;
  urlToBase64?: Record<string, string>;
  includeSceneToc?: boolean;
  inlineMotion?: boolean;
  includeFormats?: boolean;
};

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const md = (s: string) => s.replace(/([\\`*_{}\[\]<>#!|])/g, '\\$1');
function markdownRoll(b: Block) {
  const rich = b.diceFormats?.some(f => ['bold', 'italic', 'strike'].includes(f.type));
  const text = rich ? inlineMarkdown({ text: b.diceResult, inlineFormats: b.diceFormats }, md) : b.diceResult;
  return text.split('\n').filter(Boolean).map(line => rich ? line : `\`${line}\``);
}

export function getRollResultClass(
  diceResult?: string,
  sourceRoll?: unknown,
): string {
  const trimmed = diceResult?.trim() ?? '';
  if (!trimmed) return '';

  if (sourceRoll && typeof sourceRoll === 'object') {
    const roll = sourceRoll as Record<string, unknown>;
    const sourceResult =
      typeof roll.result === 'string' ? roll.result.trim() : '';
    if (!sourceResult || sourceResult === trimmed) {
      const classes: string[] = [];
      if (roll.success) classes.push('success');
      if (roll.critical) classes.push('critical');
      if (roll.failure) classes.push('failure');
      if (roll.fumble) classes.push('fumble');
      if (classes.length > 0) {
        return classes.join(' ');
      }
    }
  }
  return '';
}

export function exportLog(
  p: Project,
  format: ExportFormat,
  options?: ExportOptions,
): string {
  const settings = { ...defaultDisplay, ...p.display };
  const showSystemChannel = options?.showSystemChannel ?? true;
  const encodeBase64 = options?.encodeBase64 ?? false;
  const charMap = new Map((p.characters ?? []).map((c) => [c.id, c]));
  const systemBadge = escape(systemBadgeText(charMap.get(SYSTEM_CHARACTER_ID)?.systemBadge));

  let targetBlocks = p.blocks;
  const activeFilters = [
    ...(options?.filters ?? []),
    ...(options?.query?.trim() ? [options.query] : []),
  ];
  if (activeFilters.length > 0) {
    const predicate = compileQueryUnion(
      activeFilters,
      p.characters ?? [],
      p.scenes ?? [],
      p.blocks,
      p.styles?.cards,
    );
    if (predicate) {
      targetBlocks = p.blocks.filter(predicate);
    }
  }

  const resolveIcon = (url?: string): string => {
    const raw = resolveImageUrl(url, p.images).trim();
    if (!raw) return '';
    if (encodeBase64 && options?.urlToBase64?.[raw]) {
      return options.urlToBase64[raw];
    }
    return raw;
  };

  const parsedOriginals: Record<string, unknown>[][] = (p.original ?? []).map(
    (orig) => {
      try {
        return JSON.parse(orig.raw.replace(/^\uFEFF/, '')).messages ?? [];
      } catch {
        return [];
      }
    },
  );

  if (format === 'json') {
    const images: Record<string, string> = {};
    const dataUriToKey = new Map<string, string>();
    const getOrCreateImageKey = (dataUri: string, preferredKey?: string): string => {
      const existing = dataUriToKey.get(dataUri);
      if (existing) return existing;
      let key =
        preferredKey && !isSafeImageUrl(preferredKey) && !(preferredKey in images)
          ? preferredKey
          : hashDataUri(dataUri);
      while (key in images && images[key] !== dataUri) {
        key = hashDataUri(key + dataUri.length);
      }
      images[key] = dataUri;
      dataUriToKey.set(dataUri, key);
      return key;
    };

    const messages = targetBlocks.map((b) => {
      const nodeType = getNodeType(b);
      if (nodeType !== 'message') {
        const entry: Record<string, unknown> = {
          type: nodeType,
          text: b.text,
        };
        if (settings.showChannel) {
          entry.channelName = b.channel ?? '';
          entry.channel =
            entry.channelName === '메인'
              ? 'main'
              : entry.channelName === '잡담'
                ? 'other'
                : entry.channelName;
        }
        if (nodeType === 'image') {
          const img = resolveIcon(b.nodeData?.imageUrl);
          if (/^data:image\//i.test(img)) {
            entry.imageRef = getOrCreateImageKey(img);
          } else {
            entry.imageUrl = img;
          }
          entry.imageSize = normalizeImageSize(b.nodeData?.imageSize);
          if (b.text) entry.caption = b.text;
        } else if (nodeType === 'divider') {
          const divStyle = normalizeDividerStyle(b.nodeData?.dividerStyle);
          const unit = normalizeSpacerUnit(b.nodeData?.spacerUnit);
          const h = clampSpacerHeight(b.nodeData?.spacerHeight, unit);
          entry.dividerStyle = divStyle;
          if (b.nodeData?.dividerPosition) {
            entry.dividerPosition = b.nodeData.dividerPosition;
          }
          entry.spacerHeight = h;
          entry.spacerUnit = unit;
          if (b.nodeData?.dividerColor) {
            entry.dividerColor = b.nodeData.dividerColor;
          }
        }
        return entry;
      }

      const fileOriginals = parsedOriginals[b.sourceFileIndex ?? 0] ?? [];
      const source =
        b.sourceIndex === undefined ? {} : (fileOriginals[b.sourceIndex] ?? {});
      const m: Record<string, unknown> = {
        ...source,
        type: b.sourceType || 'normal',
        text: b.text,
      };
      if (options?.includeFormats && b.inlineFormats?.length) m.inlineFormats=b.inlineFormats;
      else delete m.inlineFormats;
      if (options?.includeFormats && b.diceFormats?.length) m.diceFormats = b.diceFormats;
      else delete m.diceFormats;
      const isSys = m.type === 'system';
      const showCh = isSys
        ? settings.showChannel && showSystemChannel
        : settings.showChannel;

      if (showCh) {
        m.channelName = b.channel ?? source.channelName ?? '';
        m.channel =
          m.channelName === source.channelName && source.channel !== undefined
            ? source.channel
            : m.channelName === '메인'
              ? 'main'
              : m.channelName === '잡담'
                ? 'other'
                : m.channelName;
      } else {
        delete m.channel;
        delete m.channelName;
      }

      if (b.timestamp !== source.timestamp) {
        delete m.createdAt;
      }
      if (b.timestamp) m.timestamp = b.timestamp;
      else delete m.timestamp;

      if (isSys) {
        delete m.speaker;
        delete m.color;
        delete m.iconUrl;
        delete m.iconImage;
      } else {
        const linkedChar = b.characterId ? charMap.get(b.characterId) : undefined;
        m.speaker = b.speaker;
        m.color = b.color || linkedChar?.color || '';
        const icon = resolveIcon(b.iconUrl);
        if (/^data:image\//i.test(icon)) {
          const preferred =
            typeof source.iconImage === 'string' ? source.iconImage : undefined;
          m.iconImage = getOrCreateImageKey(icon, preferred);
          delete m.iconUrl;
        } else {
          m.iconUrl = icon;
          delete m.iconImage;
        }
      }

      if (b.diceResult) m.diceResult = b.diceResult;
      else delete m.diceResult;
      if (b.diceResult !== source.diceResult) delete m.roll;

      const timestamp = displayTime(b.timestamp, settings);
      if (timestamp) m.timestamp = timestamp;
      else {
        delete m.timestamp;
        delete m.createdAt;
      }
      return m;
    });

    const payload: Record<string, unknown> = {
      title: p.title,
      messageCount: messages.length,
      messages,
    };
    if (Object.keys(images).length > 0) {
      payload.images = images;
    }
    return JSON.stringify(payload, null, 2);
  }

  if (format === 'txt') {
    return (
      `${p.title}\n========================================\n\n` +
      targetBlocks
        .filter((b) => getNodeType(b) !== 'image')
        .map((b) => {
          const nodeType = getNodeType(b);
          if (nodeType === 'divider') {
            const divStyle = normalizeDividerStyle(b.nodeData?.dividerStyle);
            const label = b.text.trim();
            if (divStyle === 'none') return label;
            if (divStyle === 'quote') return label ? `“${label}”` : '“”';
            if (divStyle === 'bracket') return label ? `[ ${label} ]` : '[ ]';
            return label ? `──────── ${label} ────────` : '────────────────────';
          }
          const isSys = b.sourceType === 'system';
          const time = displayTime(b.timestamp, settings);
          const showCh = isSys
            ? settings.showChannel && showSystemChannel
            : settings.showChannel;
          const ch = showCh && b.channel ? `[${b.channel}]` : '';
          // TXT reserves the bare header "system". Escape literal names, including escaped ones.
          const speaker = isSys ? 'system' : (b.speaker ?? '').replace(/^\\*system$/, '\\$&');
          const header =
            [speaker, time ? `(${time})` : '', ch].filter(Boolean).join(' ') + ' :';
          const body = [b.text, b.diceResult].filter(Boolean).join('\n');
          return `${header}\n${body}`;
        })
        .join('\n\n') +
      '\n'
    );
  }

  if (format === 'md') {
    return (
      `# ${md(p.title)}\n\n---\n\n` +
      targetBlocks
        .filter((b) => getNodeType(b) !== 'image')
        .map((b) => {
          const nodeType = getNodeType(b);
          if (nodeType === 'divider') {
            const divStyle = normalizeDividerStyle(b.nodeData?.dividerStyle);
            const label = b.text.trim();
            if (divStyle === 'none') return label ? `*${md(label)}*` : '&nbsp;';
            if (divStyle === 'quote') {
              return label
                ? label.split('\n').map((line) => `> ${md(line)}`).join('\n')
                : '> “”';
            }
            if (divStyle === 'bracket') return label ? `[ ${md(label)} ]` : '[ ]';
            return label ? `---\n\n*${md(label)}*` : '---';
          }
          if (b.sourceType === 'system') {
            const sysCh =
              settings.showChannel && showSystemChannel && b.channel
                ? `*[${md(b.channel)}]* `
                : '';
            const textLines = b.text ? inlineMarkdown(b,md).split('\n') : [''];
            const diceLines = markdownRoll(b);
            const allLines = [...textLines, ...diceLines];
            return allLines
              .map((line, idx) => `> ${idx === 0 ? sysCh : ''}${line}`)
              .join('\n');
          }
          const time = displayTime(b.timestamp, settings);
          const timePart = time ? ` *(${md(time)})*` : '';
          const chPart = settings.showChannel && b.channel ? ` *[${md(b.channel)}]*` : '';
          const dicePart = markdownRoll(b).join('\n');
          const body = [b.text ? inlineMarkdown(b,md) : '', dicePart].filter(Boolean).join('\n');
          return `**${md(b.speaker ?? '')}**${timePart}${chPart} :\n${body}`;
        })
        .join('\n\n') +
      '\n'
    );
  }

  const avatarIds = new Map<string, number>();
  const getAvatarClass = (url?: string) => {
    if (!url || !isSafeImageUrl(url)) return '';
    let idx = avatarIds.get(url);
    if (idx === undefined) {
      idx = avatarIds.size;
      avatarIds.set(url, idx);
    }
    return `avatar-image-${idx}`;
  };

  const globalStyle = p.styles?.global ?? defaultGlobalStyle();
  const director = globalStyle.baseTheme === 'log-director';
  const resolveStyle = createStyleResolver(
    p.styles,
    p.characters ?? [],
    p.scenes ?? [],
    p.blocks,
  );

  const toChannelCode = (ch: string) =>
    ch === '메인' ? 'main' : ch === '잡담' ? 'other' : ch;

  const buildRollElement = (b: Block, diceAttr: string) => {
    if (!b.diceResult) return '';
    const tag = b.diceFormats?.length ? 'div' : 'span';
    const content = inlineHtml({ text: b.diceResult, inlineFormats: b.diceFormats }, options?.inlineMotion);
    return `<${tag} class="roll-result"${diceAttr ? ` style="${escape(diceAttr)}"` : ''}>${content}</${tag}>`;
  };
  const channelTag = (channel: string) =>
    channel ? `<span class="channel-name">${director ? escape(channel) : '[' + escape(channel) + ']'}</span>` : '';
  const timestampTag = (b: Block, createdAt?: unknown) => {
    const time = displayTime(b.timestamp, settings);
    const attr = typeof createdAt === 'number' ? ` datetime="${new Date(createdAt).toISOString()}"` : '';
    return time ? `<time class="timestamp"${attr}>${escape(time)}</time>` : '';
  };

  const includeSceneToc = options?.includeSceneToc ?? false;
  const sceneRanges = includeSceneToc
    ? computeSceneRanges(p.scenes ?? [], p.blocks)
    : [];
  const sectionRanges = includeSceneToc
    ? computeSectionRanges(p.sections ?? [], p.scenes ?? [], p.blocks)
    : [];

  type ExportedSectionEntry = {
    anchorId: string;
    index: number;
    name: string;
    count: number;
    startBlockId: string;
    endBlockId: string;
  };
  type ExportedSceneEntry = {
    anchorId: string;
    index: number;
    name: string;
    count: number;
    sections: ExportedSectionEntry[];
  };
  const exportedScenes: ExportedSceneEntry[] = [];
  const startMarkerByBlockId = new Map<string, ExportedSceneEntry>();
  const sectionStartByBlockId = new Map<string, ExportedSectionEntry>();
  const sectionEndByBlockId = new Map<string, ExportedSectionEntry>();
  let hasExportedSections = false;

  if (includeSceneToc && sceneRanges.length > 0) {
    const blockToRangeIndex = new Map<string, number>();
    sceneRanges.forEach((range, rIdx) => {
      for (const id of range.blockIds) {
        blockToRangeIndex.set(id, rIdx);
      }
    });
    const blockToSectionIndex = new Map<string, number>();
    sectionRanges.forEach((sr, sIdx) => {
      for (const id of sr.blockIds) {
        blockToSectionIndex.set(id, sIdx);
      }
    });

    const entryByRangeIndex = new Map<number, ExportedSceneEntry>();
    const entryBySectionIndex = new Map<number, ExportedSectionEntry>();
    for (const b of targetBlocks) {
      const rIdx = blockToRangeIndex.get(b.id);
      if (rIdx === undefined) continue;
      let entry = entryByRangeIndex.get(rIdx);
      if (!entry) {
        const range = sceneRanges[rIdx];
        const num = exportedScenes.length + 1;
        entry = {
          anchorId: `scene-${num}`,
          index: num,
          name: range.scene.name || `장면 ${num}`,
          count: 0,
          sections: [],
        };
        entryByRangeIndex.set(rIdx, entry);
        exportedScenes.push(entry);
        startMarkerByBlockId.set(b.id, entry);
      }
      entry.count++;

      const sIdx = blockToSectionIndex.get(b.id);
      if (sIdx !== undefined) {
        let secEntry = entryBySectionIndex.get(sIdx);
        if (!secEntry) {
          const sr = sectionRanges[sIdx];
          const secNum = entry.sections.length + 1;
          secEntry = {
            anchorId: `section-${entry.index}-${secNum}`,
            index: secNum,
            name: sr.section.name || `섹션 ${secNum}`,
            count: 0,
            startBlockId: b.id,
            endBlockId: b.id,
          };
          entryBySectionIndex.set(sIdx, secEntry);
          entry.sections.push(secEntry);
          hasExportedSections = true;
        }
        secEntry.endBlockId = b.id;
        secEntry.count++;
      }
    }

    for (const sceneEntry of exportedScenes) {
      for (const secEntry of sceneEntry.sections) {
        sectionStartByBlockId.set(secEntry.startBlockId, secEntry);
        sectionEndByBlockId.set(secEntry.endBlockId, secEntry);
      }
    }
  }

  const buildSceneMarkerHtml = (entry: ExportedSceneEntry): string => {
    const prevEntry = entry.index > 1 ? exportedScenes[entry.index - 2] : null;
    const nextEntry =
      entry.index < exportedScenes.length ? exportedScenes[entry.index] : null;
    const prevBtn = prevEntry
      ? `<a class="scene-nav-btn" href="#${prevEntry.anchorId}" title="이전 장면: ${escape(prevEntry.name)}">‹ 이전 장면</a>`
      : `<span class="scene-nav-btn is-disabled" aria-disabled="true">‹ 이전 장면</span>`;
    // const tocBtn = `<a class="scene-nav-btn" href="#scene-toc" title="장면 목차로 이동">목차</a>`;
    const nextBtn = nextEntry
      ? `<a class="scene-nav-btn" href="#${nextEntry.anchorId}" title="다음 장면: ${escape(nextEntry.name)}">다음 장면 ›</a>`
      : `<span class="scene-nav-btn is-disabled" aria-disabled="true">다음 장면 ›</span>`;
    return `<div id="${entry.anchorId}" class="scene-marker" data-scene-index="${entry.index}"><div class="scene-marker-title"><span class="scene-star" aria-hidden="true"></span><span class="scene-marker-badge">#${entry.index}</span><span class="scene-marker-name">${escape(entry.name)}</span></div><div class="scene-marker-nav">${prevBtn}${nextBtn}</div></div>`;
  };

  const wrapBlockHtml = (blockId: string, articleHtml: string): string => {
    const sceneEntry = startMarkerByBlockId.get(blockId);
    const secStart = sectionStartByBlockId.get(blockId);
    const secEnd = sectionEndByBlockId.get(blockId);
    const scenePrefix = sceneEntry ? `${buildSceneMarkerHtml(sceneEntry)}\n` : '';
    const secOpen = secStart
      ? `<details id="${secStart.anchorId}" class="scene-section" open><summary class="scene-section-summary"><span class="scene-section-title"><span class="scene-section-chevron" aria-hidden="true"></span><span class="scene-section-name">${escape(secStart.name)}</span></span><span class="scene-section-count">${secStart.count}개</span></summary><div class="scene-section-body">\n`
      : '';
    const secClose = secEnd ? '\n</div></details>' : '';
    return `${scenePrefix}${secOpen}${articleHtml}${secClose}`;
  };

  let hasSpecialNodes = false;

  const messages = targetBlocks
    .map((b) => {
      const nodeType = getNodeType(b);
      if (nodeType !== 'message') {
        hasSpecialNodes = true;
        const normCh = settings.showChannel && b.channel ? b.channel : '';
        const dataCh = normCh ? ` data-channel="${escape(toChannelCode(normCh))}"` : '';
        const msgProps = resolveStyle(b);
        const styled = buildMessageStyleObjects(msgProps, globalStyle.dividerColor);
        const panelAttr = styleObjectToCssString(styled.panelStyle);

        if (nodeType === 'image') {
          const resolvedImg = resolveIcon(b.nodeData?.imageUrl);
          const safeImg = resolvedImg && isSafeImageUrl(resolvedImg) ? resolvedImg : '';
          const size = normalizeImageSize(b.nodeData?.imageSize);
          const maxW = getImageMaxWidthCss(size);
          const caption = b.text.trim();
          const imgEl = safeImg
            ? `<img class="node-image-img" src="${escape(safeImg)}" alt="${escape(caption || '이미지')}" loading="lazy" />`
            : `<div class="node-image-missing">이미지 없음</div>`;
          const captionEl = caption
            ? `<figcaption class="node-image-caption">${escape(caption)}</figcaption>`
            : '';
          return wrapBlockHtml(
            b.id,
            `<article class="message log-node log-node-image size-${size}" data-node-type="image" data-image-size="${size}"${dataCh}${panelAttr ? ` style="${escape(panelAttr)}"` : ''}><figure class="node-image-figure" style="max-width:${maxW}">${imgEl}${captionEl}</figure></article>`,
          );
        }

        const divStyle = normalizeDividerStyle(b.nodeData?.dividerStyle);
        const divColor = b.nodeData?.dividerColor?.trim() || '';
        const explicitPos = b.nodeData?.dividerPosition;
        const pos = normalizeDividerPosition(
          explicitPos ?? globalStyle.dividerNodePosition,
        );
        const unit = normalizeSpacerUnit(b.nodeData?.spacerUnit);
        const h = clampSpacerHeight(b.nodeData?.spacerHeight, unit);
        const justify = getDividerJustifyCss(pos);
        const label = b.text.trim();
        const lineColor =
          divColor || globalStyle.dividerNodeColor || globalStyle.dividerColor;
        const symbolColor =
          divColor || globalStyle.dividerNodeColor || globalStyle.metaColor;
        const borderStyle =
          divStyle === 'dashed' || divStyle === 'dotted' || divStyle === 'double'
            ? divStyle
            : 'solid';
        const borderWidth = divStyle === 'double' ? '3px' : '1px';
        const lineCss = `border-top:${borderWidth} ${borderStyle} ${lineColor}`;
        const labelColorAttr = divColor ? ` style="color:${escape(divColor)}"` : '';
        const symColorAttr = ` style="color:${escape(symbolColor)}"`;
        const isPureSpacer = divStyle === 'none' && !label;
        let innerHtml = '';
        if (!isPureSpacer) {
          if (divStyle === 'none') {
            innerHtml = `<div class="node-divider-inner style-none"><span class="node-divider-label"${labelColorAttr}>${escape(label)}</span></div>`;
          } else if (divStyle === 'quote') {
            innerHtml = `<div class="node-divider-inner style-quote"><span class="node-divider-quote-mark is-open"${symColorAttr} aria-hidden="true">“</span><span class="node-divider-label"${labelColorAttr}>${label ? escape(label) : ' '}</span><span class="node-divider-quote-mark is-close"${symColorAttr} aria-hidden="true">”</span></div>`;
          } else if (divStyle === 'bracket') {
            innerHtml = `<div class="node-divider-inner style-bracket"><span class="node-divider-bracket is-left"${symColorAttr} aria-hidden="true"></span><span class="node-divider-label"${labelColorAttr}>${label ? escape(label) : ' '}</span><span class="node-divider-bracket is-right"${symColorAttr} aria-hidden="true"></span></div>`;
          } else if (divStyle === 'ornament') {
            const labelHtml = label
              ? `<span class="node-divider-label"${labelColorAttr}>${escape(label)}</span><span class="node-divider-ornament"${symColorAttr} aria-hidden="true">✦</span>`
              : '';
            innerHtml = `<div class="node-divider-inner style-ornament"><span class="node-divider-line" style="${escape(lineCss)}"></span><span class="node-divider-ornament"${symColorAttr} aria-hidden="true">✦</span>${labelHtml}<span class="node-divider-line" style="${escape(lineCss)}"></span></div>`;
          } else if (label) {
            innerHtml = `<div class="node-divider-inner style-${divStyle}"><span class="node-divider-line" style="${escape(lineCss)}"></span><span class="node-divider-label"${labelColorAttr}>${escape(label)}</span><span class="node-divider-line" style="${escape(lineCss)}"></span></div>`;
          } else {
            innerHtml = `<div class="node-divider-inner style-${divStyle}"><span class="node-divider-line" style="${escape(lineCss)}"></span></div>`;
          }
        }
        const boxStyleParts: string[] = [];
        if (panelAttr) boxStyleParts.push(panelAttr);
        if (h > 0 || isPureSpacer) {
          boxStyleParts.push(`min-height:${h}${unit}`);
          boxStyleParts.push(`justify-content:${justify}`);
          boxStyleParts.push('padding:0');
        }
        const boxStyleAttr = boxStyleParts.length
          ? ` style="${escape(boxStyleParts.join(';'))}"`
          : '';
        const posAttr = explicitPos ? ` data-divider-position="${explicitPos}"` : '';
        const ariaHidden = isPureSpacer ? ' aria-hidden="true"' : '';
        return wrapBlockHtml(
          b.id,
          `<article class="message log-node log-node-divider style-${divStyle}" data-node-type="divider" data-divider-style="${divStyle}"${posAttr} data-spacer-height="${h}" data-spacer-unit="${unit}"${divColor ? ` data-divider-color="${escape(divColor)}"` : ''}${dataCh}${boxStyleAttr}${ariaHidden}>${innerHtml}</article>`,
        );
      }

      const fileOriginals = parsedOriginals[b.sourceFileIndex ?? 0] ?? [];
      const source =
        b.sourceIndex === undefined ? {} : (fileOriginals[b.sourceIndex] ?? {});

      const linkedChar =
        b.sourceType === 'system' || !b.characterId
          ? undefined
          : charMap.get(b.characterId);
      const rawColor = (linkedChar?.color || b.color || '').trim();
      const color = /^#[0-9a-f]{3,8}$/i.test(rawColor) ? rawColor : director ? '#E6EDF5' : '#888888';

      const msgProps = resolveStyle(b);
      const styled = buildMessageStyleObjects(
        msgProps,
        globalStyle.dividerColor,
        b.sourceType === 'system' ? undefined : color,
      );
      if (
        !styled.panelStyle.padding &&
        (styled.panelStyle.backgroundColor ||
          msgProps.panelBorderStyle === 'box' ||
          msgProps.panelBorderStyle === 'left-accent')
      ) {
        styled.panelStyle.padding = '12px 14px';
        styled.panelStyle.margin = '4px 0';
      }
      const panelAttr = styleObjectToCssString(styled.panelStyle);
      const textAttr = styleObjectToCssString(styled.textStyle);
      const diceAttr = styleObjectToCssString(styled.diceStyle);
      const avatarAttr = styleObjectToCssString(styled.avatarStyle);

      if (b.sourceType === 'system') {
        const sysCh =
          settings.showChannel && showSystemChannel && b.channel ? b.channel : '';
        const dataCh = sysCh ? ` data-channel="${escape(toChannelCode(sysCh))}"` : '';
        const headerEl = director
          ? `<div class="message-header"><span class="system-tag">${systemBadge}</span>${channelTag(sysCh)}${timestampTag(b, source.createdAt)}</div>`
          : sysCh ? `<div class="message-header">${channelTag(sysCh)}</div>` : '';
        const textEl = `<div class="message-text"${textAttr ? ` style="${escape(textAttr)}"` : ''}>${inlineHtml(b,options?.inlineMotion)}</div>`;
        const diceEl = buildRollElement(b, diceAttr);
        return wrapBlockHtml(
          b.id,
          `<article class="message system"${dataCh}${panelAttr ? ` style="${escape(panelAttr)}"` : ''}>${headerEl}${textEl}${diceEl}</article>`,
        );
      }

      const normCh = settings.showChannel && b.channel ? b.channel : '';
      const dataCh = normCh ? ` data-channel="${escape(toChannelCode(normCh))}"` : '';
      const speakerStyleParts = [`--speaker-color:${color}`];
      if (styled.speakerColor) speakerStyleParts.push(`color:${styled.speakerColor}`);
      if (styled.speakerFontSize) speakerStyleParts.push(`font-size:${styled.speakerFontSize}px`);
      const speakerStyle = speakerStyleParts.join(';');
      const avatarClass = styled.avatarHidden ? '' : getAvatarClass(resolveIcon(b.iconUrl));
      const spacerSizeAttr =
        !styled.avatarHidden && msgProps.avatarSize !== undefined
          ? ` style="width:${msgProps.avatarSize}px;height:${msgProps.avatarSize}px"`
          : '';
      let avatarEl = '';
      if (!styled.avatarHidden) {
        if (director && !avatarClass) {
          const initial = Array.from(b.speaker || '?')[0];
          const border = rawColor && !msgProps.avatarBorderColor ? 'border-color:' + color + ';' : '';
          avatarEl = `<span class="avatar avatar-placeholder" aria-hidden="true" style="${escape(border + avatarAttr)}">${escape(initial)}</span>`;
        } else if (avatarClass) {
          if (styled.avatarShape === 'diamond') {
            const frameAttr = styleObjectToCssString(styled.avatarFrameStyle);
            const innerAttr = styleObjectToCssString(styled.avatarInnerStyle);
            const containerSizeAttr =
              msgProps.avatarSize !== undefined
                ? `width:${msgProps.avatarSize}px;height:${msgProps.avatarSize}px;`
                : '';
            avatarEl = `<span class="avatar is-diamond"${containerSizeAttr ? ` style="${escape(containerSizeAttr)}"` : ''} aria-hidden="true"><span class="avatar-frame is-diamond"${frameAttr ? ` style="${escape(frameAttr)}"` : ''}><span class="avatar-inner ${avatarClass}"${innerAttr ? ` style="${escape(innerAttr)}"` : ''}></span></span></span>`;
          } else {
            avatarEl = `<span class="avatar ${avatarClass}"${avatarAttr ? ` style="${escape(avatarAttr)}"` : ''} aria-hidden="true"></span>`;
          }
        } else {
          avatarEl = `<span class="avatar-spacer"${spacerSizeAttr} aria-hidden="true"></span>`;
        }
      }
      const timeEl = timestampTag(b, source.createdAt);
      const chEl = channelTag(normCh);
      const headerEl = `<div class="message-header"><span class="speaker" style="${speakerStyle}">${escape(b.speaker ?? '')}</span>${director ? chEl + timeEl : timeEl + chEl}</div>`;
      const diceEl = buildRollElement(b, diceAttr);
      const contentEl = `<div class="message-content">${headerEl}<div class="message-text"${textAttr ? ` style="${escape(textAttr)}"` : ''}>${inlineHtml(b,options?.inlineMotion)}</div>${diceEl}</div>`;
      const noAvatarClass = styled.avatarHidden ? ' no-avatar' : '';
      return wrapBlockHtml(
        b.id,
        `<article class="message${noAvatarClass}"${dataCh}${panelAttr ? ` style="${escape(panelAttr)}"` : ''}>${avatarEl}${contentEl}</article>`,
      );
    })
    .join('\n');

  const avatarCss = [...avatarIds.entries()]
    .map(([url, idx]) => `.avatar-image-${idx}{background-image:url("${escape(url)}")}`)
    .join('');

  const pageBg = globalStyle.pageBgColor;
  const bodyColor = globalStyle.messageDefaults.textColor ?? (director ? '#E6EDF5' : '#eee');
  const bodyFont = globalStyle.messageDefaults.fontFamily || 'system-ui';
  const systemColor = globalStyle.systemDefaults?.textColor || globalStyle.systemTextColor;
  const systemIndent = globalStyle.messageDefaults.avatarHidden
    ? 0
    : (globalStyle.messageDefaults.avatarSize ?? 40) + 12;
  const listGapCss =
    globalStyle.messageGap > 0
      ? `display:flex;flex-direction:column;gap:${globalStyle.messageGap}px;`
      : '';
  const directorCss = director ? `
body{font-size:13.5px;line-height:1.5;-webkit-font-smoothing:antialiased;padding:14px 16px 24px}
.message-list{padding:0}
.log-title{margin:16px 0 8px;line-height:1.3}
.message:not(.system,.no-avatar,.log-node){grid-template-columns:36px minmax(0,1fr)}
.message:not(.log-node){padding:9px 12px;border-radius:4px}
.message.system:not(.log-node){padding:7px 14px;background:rgba(255,255,255,.015);border-left:2px solid #303d4e}
.message:not(.log-node):hover{background-color:rgba(255,255,255,.025)}
.avatar{width:36px;height:36px;border-radius:6px;background-color:#1d2530}
.avatar.is-diamond{background-color:transparent}
.avatar-placeholder{display:flex;align-items:center;justify-content:center;border:1px solid #303d4e;color:#9aa9bc;font-size:13px;font-weight:600}
.message-header{align-items:center;gap:7px;margin-bottom:2px}
.speaker{font-size:13.5px;font-weight:600;overflow-wrap:anywhere}
.timestamp{font-size:11.5px;font-variant-numeric:tabular-nums}
.channel-name,.system-tag{background:#1d2530;padding:0 5px;border-radius:3px}
.channel-name{font-size:11px;color:#9aa9bc}
.system-tag{overflow-wrap:anywhere;font-size:10.5px;font-weight:600;letter-spacing:.6px;color:${globalStyle.metaColor};border:1px solid #222c38}
.message-text{font-size:14.5px;line-height:1.55}
.roll-result{display:block;margin-top:5px;padding:4px 10px;font-size:13.5px;line-height:1.55;color:#9aa9bc;background:rgba(0,0,0,.22);border-left:2px solid rgba(108,212,188,.45);border-radius:0 4px 4px 0}
` : '';
  const titleStyle = `.log-title,h1{font-size:${globalStyle.titleSize}px;margin:24px 0;color:${globalStyle.titleColor};text-align:${globalStyle.titleAlign}}`;

  const totalExportedSections = exportedScenes.reduce(
    (sum, entry) => sum + entry.sections.length,
    0,
  );
  const tocCountText =
    totalExportedSections > 0
      ? `${exportedScenes.length}개 장면 · ${totalExportedSections}개 섹션`
      : `${exportedScenes.length}개 장면`;

  const sceneTocHtml =
    exportedScenes.length > 0
      ? `<nav id="scene-toc" class="scene-toc" aria-label="장면 목차"><div class="scene-toc-summary"><span class="scene-toc-heading"><span class="scene-star" aria-hidden="true">🎥</span><span>장면 목차</span></span><span class="scene-toc-count">${tocCountText}</span></div><ol class="scene-toc-list">${exportedScenes
        .map((entry) => {
          const sublistHtml =
            entry.sections.length > 0
              ? `<ol class="scene-toc-sublist">${entry.sections
                  .map(
                    (sec) =>
                      `<li class="scene-toc-subitem"><a class="scene-toc-sublink" href="#${sec.anchorId}"><span class="scene-toc-subicon" aria-hidden="true">└</span><span class="scene-toc-name">${escape(sec.name)}</span><span class="scene-toc-meta">${sec.count}</span></a></li>`,
                  )
                  .join('')}</ol>`
              : '';
          return `<li class="scene-toc-item"><a class="scene-toc-link" href="#${entry.anchorId}"><span class="scene-toc-num">#${entry.index}</span><span class="scene-toc-name">${escape(entry.name)}</span><span class="scene-toc-meta">${entry.count}</span></a>${sublistHtml}</li>`;
        })
        .join('')}</ol></nav>`
      : '';

  const sectionTocCss = hasExportedSections
    ? `.scene-toc-sublist{list-style:none;margin:1px 0 5px 22px;padding:0 0 0 10px;border-left:1px solid ${globalStyle.dividerColor};display:flex;flex-direction:column;gap:1px}.scene-toc-sublink{display:flex;align-items:center;gap:6px;padding:4px 8px;border-radius:5px;color:inherit;opacity:.86;text-decoration:none;font-size:12.5px}.scene-toc-sublink:hover{opacity:1;background:rgba(128,128,128,.1)}.scene-toc-subicon{color:${globalStyle.metaColor};font-size:11px;flex-shrink:0}.scene-section{scroll-margin-top:16px;border-left:2px solid rgba(77,184,154,.4);padding-left:12px;margin:6px 0}.scene-section-summary{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 10px;border-radius:6px;background:rgba(77,184,154,.07);cursor:pointer;font-size:13px;font-weight:600;list-style:none;user-select:none}.scene-section-summary::-webkit-details-marker{display:none}.scene-section-summary:hover{background:rgba(77,184,154,.14)}.scene-section-title{display:flex;align-items:center;gap:7px;min-width:0;flex:1}.scene-section-chevron::before{content:"▸";display:inline-block;font-size:11px;color:#4db89a;transition:transform .15s ease}.scene-section[open]>.scene-section-summary .scene-section-chevron::before{transform:rotate(90deg)}.scene-section-name{overflow-wrap:anywhere}.scene-section-count{font-size:11.5px;font-weight:500;color:${globalStyle.metaColor};flex-shrink:0}.scene-section-body{${listGapCss}margin-top:2px}`
    : '';

  const sceneTocCss =
    exportedScenes.length > 0
      ? `html{scroll-behavior:smooth}.scene-toc{margin:0 0 20px;border:1px solid ${globalStyle.dividerColor};border-radius:10px;background:rgba(128,128,128,.04);overflow:hidden}.scene-toc-summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border-bottom:1px solid ${globalStyle.dividerColor};font-weight:700;font-size:13.5px;list-style:none}.scene-toc-summary::-webkit-details-marker{display:none}.scene-toc-heading{display:inline-flex;align-items:center;gap:6px}.scene-star{color:#fbbf24}.scene-toc-count{font-size:12px;font-weight:500;color:${globalStyle.metaColor}}.scene-toc-list{list-style:none;margin:0;padding:6px 8px;display:flex;flex-direction:column;gap:2px}.scene-toc-item{display:flex;flex-direction:column;min-width:0}.scene-toc-link{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;color:inherit;text-decoration:none;font-size:13.5px;font-weight:600}.scene-toc-link:hover{background:rgba(128,128,128,.1)}.scene-toc-num{font-weight:700;color:#fbbf24;font-size:12px;min-width:22px;flex-shrink:0}.scene-toc-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.scene-toc-meta{font-size:11.5px;font-weight:400;color:${globalStyle.metaColor};flex-shrink:0}.scene-marker{scroll-margin-top:16px;padding:8px 14px 4px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}.scene-marker-title{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 200px}.scene-marker-badge{font-size:12px;font-weight:700;color:#fbbf24;flex-shrink:0}.scene-marker-name{font-size:15px;font-weight:700;overflow-wrap:anywhere}.scene-marker-count{font-size:12px;color:${globalStyle.metaColor};flex-shrink:0}.scene-marker-nav{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}.scene-nav-btn{display:inline-flex;align-items:center;justify-content:center;padding:4px 9px;border-radius:6px;border:1px solid ${globalStyle.dividerColor};background:rgba(128,128,128,.08);color:inherit;text-decoration:none;font-size:12px;line-height:1.3;white-space:nowrap}a.scene-nav-btn:hover{border-color:${globalStyle.metaColor};background:rgba(128,128,128,.18)}.scene-nav-btn.is-disabled{opacity:.38;cursor:default}${sectionTocCss}`
      : '';

  const specialNodeCss = hasSpecialNodes
    ? `.log-node{display:block;grid-template-columns:none}.log-node-image{text-align:center}.node-image-figure{margin:0 auto;display:flex;flex-direction:column;align-items:center;gap:8px}.node-image-img{display:block;max-width:100%;height:auto;border-radius:8px}.node-image-caption{font-size:13px;color:${globalStyle.metaColor};text-align:center;white-space:pre-wrap;overflow-wrap:anywhere}.node-image-missing{padding:16px;border:1px dashed ${globalStyle.dividerColor};border-radius:8px;color:${globalStyle.metaColor};font-size:13px}.log-node-divider{display:flex;flex-direction:column;justify-content:center;border-bottom:0;padding:18px 0}.node-divider-inner{width:100%;display:flex;align-items:center;gap:12px}.node-divider-inner.style-none,.node-divider-inner.style-quote,.node-divider-inner.style-bracket{justify-content:center}.node-divider-inner.style-quote{align-items:flex-start;gap:6px}.node-divider-inner.style-quote .node-divider-label{padding-top:8px}.node-divider-quote-mark{font-family:Georgia,"Times New Roman",serif;font-size:38px;line-height:.85;user-select:none;flex-shrink:0}.node-divider-inner.style-bracket{align-items:stretch;gap:12px}.node-divider-inner.style-bracket .node-divider-label{padding:6px 0;align-self:center}.node-divider-bracket{width:9px;align-self:stretch;flex-shrink:0;box-sizing:border-box;border-top:2px solid currentColor;border-bottom:2px solid currentColor}.node-divider-bracket.is-left{border-left:2px solid currentColor}.node-divider-bracket.is-right{border-right:2px solid currentColor}.node-divider-ornament{font-size:13px;line-height:1;flex-shrink:0;user-select:none}.node-divider-line{flex:1;height:0;min-width:16px}.node-divider-label{font-size:13px;font-weight:600;color:${globalStyle.metaColor};white-space:pre-wrap;overflow-wrap:anywhere;text-align:center;max-width:100%;min-width:0;flex-shrink:1}`
    : '';

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escape(p.title)}</title><style>:root{color-scheme:dark;color:${bodyColor};background:${pageBg}}*{box-sizing:border-box}body{min-width:280px;margin:0;background:${pageBg};color:${bodyColor};font-family:${bodyFont}}.message-list{${listGapCss}width:100%;max-width:${globalStyle.containerWidth}px;margin:0 auto;padding:0 24px 48px}${titleStyle}.message{display:grid;grid-template-columns:40px minmax(0,1fr);column-gap:12px;padding:16px 0;border-bottom:1px solid ${globalStyle.dividerColor}}.message.no-avatar{grid-template-columns:minmax(0,1fr);column-gap:0}.message.system{display:block;padding-left:${systemIndent}px;color:${systemColor}}.avatar,.avatar-spacer{width:40px;height:40px}.avatar{display:block;background-repeat:no-repeat;background-size:100% 100%}${avatarCss}.avatar.is-diamond{display:inline-flex;align-items:center;justify-content:center;background:transparent;overflow:visible}.avatar-frame.is-diamond{display:flex;align-items:center;justify-content:center;overflow:hidden;box-sizing:border-box;flex-shrink:0}.avatar-inner{display:block;background-repeat:no-repeat;background-size:cover;background-position:center;flex-shrink:0}.message-header{display:flex;align-items:baseline;flex-wrap:wrap;gap:8px}.speaker{color:var(--speaker-color);font-size:14px;font-weight:bold}.timestamp,.edited,.channel-name{color:${globalStyle.metaColor};font-size:12px}.message-text,.roll-result{font-size:${globalStyle.messageDefaults.fontSize ?? 16}px;line-height:1.6;overflow-wrap:anywhere;white-space:pre-wrap}.roll-result{display:block}${directorCss}${specialNodeCss}${sceneTocCss}${inlineCss}${options?.inlineMotion===false?'':motionCss}</style></head><body><main class="message-list"><h1 class="log-title">${escape(p.title)}</h1>${sceneTocHtml}${messages}</main></body></html>`;
}
