import { defaultDisplay, displayTime } from './presentation.ts';
import { isSafeImageUrl } from './importFormats.ts';
import { hashDataUri, resolveImageUrl } from './imagePool.ts';
import { compileQuery, sanitizeLiveQuery } from './query.ts';
import { computeSceneRanges } from './scenes.ts';
import {
  clampSpacerHeight,
  getImageMaxWidthCss,
  getNodeType,
  normalizeDividerStyle,
  normalizeImageSize,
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
  showSystemChannel?: boolean;
  encodeBase64?: boolean;
  urlToBase64?: Record<string, string>;
  includeSceneToc?: boolean;
};

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const md = (s: string) => s.replace(/([\\`*_{}\[\]<>#!|])/g, '\\$1');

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

  let targetBlocks = p.blocks;
  if (options?.query?.trim()) {
    try {
      const predicate = compileQuery(
        sanitizeLiveQuery(options.query),
        p.characters ?? [],
        p.scenes ?? [],
        p.blocks,
        p.styles?.cards,
      );
      targetBlocks = p.blocks.filter(predicate);
    } catch {
      // 유효하지 않은 쿼리인 경우 전체 블록 유지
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
          entry.dividerStyle = normalizeDividerStyle(b.nodeData?.dividerStyle);
          if (b.nodeData?.dividerColor) {
            entry.dividerColor = b.nodeData.dividerColor;
          }
        } else if (nodeType === 'spacer') {
          entry.spacerHeight = clampSpacerHeight(b.nodeData?.spacerHeight);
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
        .map((b) => {
          const nodeType = getNodeType(b);
          if (nodeType === 'image') {
            const img = resolveIcon(b.nodeData?.imageUrl);
            const parts = ['[이미지]', b.text.trim(), img ? `(${img})` : ''].filter(
              Boolean,
            );
            return parts.join(' ');
          }
          if (nodeType === 'divider') {
            return b.text.trim()
              ? `──────── ${b.text.trim()} ────────`
              : '────────────────────';
          }
          if (nodeType === 'spacer') {
            return '';
          }
          const isSys = b.sourceType === 'system';
          const time = displayTime(b.timestamp, settings);
          const showCh = isSys
            ? settings.showChannel && showSystemChannel
            : settings.showChannel;
          const ch = showCh && b.channel ? `[${b.channel}]` : '';
          const speaker = isSys ? 'system' : (b.speaker ?? '');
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
        .map((b) => {
          const nodeType = getNodeType(b);
          if (nodeType === 'image') {
            const img = resolveIcon(b.nodeData?.imageUrl);
            const cap = b.text.trim();
            if (!img) return cap ? `*[이미지: ${md(cap)}]*` : '*[이미지]*';
            return `![${md(cap || '이미지')}](${img})${cap ? `\n*${md(cap)}*` : ''}`;
          }
          if (nodeType === 'divider') {
            const label = b.text.trim();
            return label ? `---\n\n*${md(label)}*` : '---';
          }
          if (nodeType === 'spacer') {
            return '&nbsp;';
          }
          if (b.sourceType === 'system') {
            const sysCh =
              settings.showChannel && showSystemChannel && b.channel
                ? `*[${md(b.channel)}]* `
                : '';
            const textLines = b.text ? b.text.split('\n').map(md) : [''];
            const diceLines = b.diceResult
              ? b.diceResult
                .split('\n')
                .filter(Boolean)
                .map((d) => `\`${d}\``)
              : [];
            const allLines = [...textLines, ...diceLines];
            return allLines
              .map((line, idx) => `> ${idx === 0 ? sysCh : ''}${line}`)
              .join('\n');
          }
          const time = displayTime(b.timestamp, settings);
          const timePart = time ? ` *(${md(time)})*` : '';
          const chPart = settings.showChannel && b.channel ? ` *[${md(b.channel)}]*` : '';
          const dicePart = b.diceResult
            ? b.diceResult
              .split('\n')
              .filter(Boolean)
              .map((d) => `\`${d}\``)
              .join('\n')
            : '';
          const body = [b.text ? md(b.text) : '', dicePart].filter(Boolean).join('\n');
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
  const resolveStyle = createStyleResolver(
    p.styles,
    p.characters ?? [],
    p.scenes ?? [],
    p.blocks,
  );

  const toChannelCode = (ch: string) =>
    ch === '메인' ? 'main' : ch === '잡담' ? 'other' : ch;

  const buildRollElement = (diceResult?: string, diceAttr?: string) => {
    if (!diceResult) return '';
    return `<span class="roll-result"${diceAttr ? ` style="${escape(diceAttr)}"` : ''}>${escape(diceResult)}</span>`;
  };

  const includeSceneToc = options?.includeSceneToc ?? false;
  const sceneRanges = includeSceneToc
    ? computeSceneRanges(p.scenes ?? [], p.blocks)
    : [];

  type ExportedSceneEntry = {
    anchorId: string;
    index: number;
    name: string;
    count: number;
  };
  const exportedScenes: ExportedSceneEntry[] = [];
  const startMarkerByBlockId = new Map<string, ExportedSceneEntry>();

  if (includeSceneToc && sceneRanges.length > 0) {
    const blockToRangeIndex = new Map<string, number>();
    sceneRanges.forEach((range, rIdx) => {
      for (const id of range.blockIds) {
        blockToRangeIndex.set(id, rIdx);
      }
    });
    const entryByRangeIndex = new Map<number, ExportedSceneEntry>();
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
        };
        entryByRangeIndex.set(rIdx, entry);
        exportedScenes.push(entry);
        startMarkerByBlockId.set(b.id, entry);
      }
      entry.count++;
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

  let hasSpecialNodes = false;

  const messages = targetBlocks
    .map((b) => {
      const sceneEntry = startMarkerByBlockId.get(b.id);
      const scenePrefix = sceneEntry ? `${buildSceneMarkerHtml(sceneEntry)}\n` : '';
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
          return `${scenePrefix}<article class="message log-node log-node-image size-${size}" data-node-type="image" data-image-size="${size}"${dataCh}${panelAttr ? ` style="${escape(panelAttr)}"` : ''}><figure class="node-image-figure" style="max-width:${maxW}">${imgEl}${captionEl}</figure></article>`;
        }

        if (nodeType === 'divider') {
          const divStyle = normalizeDividerStyle(b.nodeData?.dividerStyle);
          const divColor = b.nodeData?.dividerColor?.trim() || '';
          const label = b.text.trim();
          const lineColor = divColor || globalStyle.dividerColor;
          const borderStyle =
            divStyle === 'dashed' || divStyle === 'dotted' || divStyle === 'double'
              ? divStyle
              : 'solid';
          const borderWidth = divStyle === 'double' ? '3px' : '1px';
          const lineCss = `border-top:${borderWidth} ${borderStyle} ${lineColor}`;
          const centerContent =
            divStyle === 'ornament'
              ? label
                ? `✦ ${escape(label)} ✦`
                : '✦'
              : label
                ? escape(label)
                : '';
          const labelColorAttr = divColor ? ` style="color:${escape(divColor)}"` : '';
          const innerHtml = centerContent
            ? `<span class="node-divider-line" style="${escape(lineCss)}"></span><span class="node-divider-label"${labelColorAttr}>${centerContent}</span><span class="node-divider-line" style="${escape(lineCss)}"></span>`
            : `<span class="node-divider-line" style="${escape(lineCss)}"></span>`;
          return `${scenePrefix}<article class="message log-node log-node-divider style-${divStyle}" data-node-type="divider" data-divider-style="${divStyle}"${divColor ? ` data-divider-color="${escape(divColor)}"` : ''}${dataCh}${panelAttr ? ` style="${escape(panelAttr)}"` : ''}>${innerHtml}</article>`;
        }

        const height = clampSpacerHeight(b.nodeData?.spacerHeight);
        return `${scenePrefix}<article class="message log-node log-node-spacer" data-node-type="spacer" data-spacer-height="${height}"${dataCh} style="height:${height}px" aria-hidden="true"></article>`;
      }

      const fileOriginals = parsedOriginals[b.sourceFileIndex ?? 0] ?? [];
      const source =
        b.sourceIndex === undefined ? {} : (fileOriginals[b.sourceIndex] ?? {});

      const linkedChar =
        b.sourceType === 'system' || !b.characterId
          ? undefined
          : charMap.get(b.characterId);
      const rawColor = (linkedChar?.color || b.color || '').trim();
      const color = /^#[0-9a-f]{3,8}$/i.test(rawColor) ? rawColor : '#888888';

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
        const headerEl = sysCh
          ? `<div class="message-header"><span class="channel-name">[${escape(sysCh)}]</span></div>`
          : '';
        const textEl = `<div class="message-text"${textAttr ? ` style="${escape(textAttr)}"` : ''}>${escape(b.text)}</div>`;
        const diceEl = buildRollElement(b.diceResult, diceAttr);
        return `${scenePrefix}<article class="message system"${dataCh}${panelAttr ? ` style="${escape(panelAttr)}"` : ''}>${headerEl}${textEl}${diceEl}</article>`;
      }

      const normCh = settings.showChannel && b.channel ? b.channel : '';
      const dataCh = normCh ? ` data-channel="${escape(toChannelCode(normCh))}"` : '';
      const time = displayTime(b.timestamp, settings);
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
        if (avatarClass) {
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
      const timeDatetime =
        typeof source.createdAt === 'number'
          ? ` datetime="${new Date(source.createdAt).toISOString()}"`
          : '';
      const timeEl = time ? `<time class="timestamp"${timeDatetime}>${escape(time)}</time>` : '';
      const chEl = normCh ? `<span class="channel-name">[${escape(normCh)}]</span>` : '';
      const headerEl = `<div class="message-header"><span class="speaker" style="${speakerStyle}">${escape(b.speaker ?? '')}</span>${timeEl}${chEl}</div>`;
      const diceEl = buildRollElement(b.diceResult, diceAttr);
      const contentEl = `<div class="message-content">${headerEl}<div class="message-text"${textAttr ? ` style="${escape(textAttr)}"` : ''}>${escape(b.text)}</div>${diceEl}</div>`;
      const noAvatarClass = styled.avatarHidden ? ' no-avatar' : '';
      return `${scenePrefix}<article class="message${noAvatarClass}"${dataCh}${panelAttr ? ` style="${escape(panelAttr)}"` : ''}>${avatarEl}${contentEl}</article>`;
    })
    .join('\n');

  const avatarCss = [...avatarIds.entries()]
    .map(([url, idx]) => `.avatar-image-${idx}{background-image:url("${escape(url)}")}`)
    .join('');

  const pageBg = globalStyle.pageBgColor;
  const bodyColor = globalStyle.messageDefaults.textColor ?? '#eee';
  const bodyFont = globalStyle.messageDefaults.fontFamily || 'system-ui';
  const systemColor = globalStyle.systemDefaults?.textColor || globalStyle.systemTextColor;
  const systemIndent = globalStyle.messageDefaults.avatarHidden
    ? 0
    : (globalStyle.messageDefaults.avatarSize ?? 40) + 12;
  const listGapCss =
    globalStyle.messageGap > 0
      ? `display:flex;flex-direction:column;gap:${globalStyle.messageGap}px;`
      : '';
  const titleStyle = `.log-title,h1{font-size:${globalStyle.titleSize}px;margin:24px 0;color:${globalStyle.titleColor};text-align:${globalStyle.titleAlign}}`;

  const sceneTocHtml =
    exportedScenes.length > 0
      ? `<nav id="scene-toc" class="scene-toc" aria-label="장면 목차"><details open><summary class="scene-toc-summary"><span class="scene-toc-heading"><span class="scene-star" aria-hidden="true">🎥</span><span>장면 목차</span></span><span class="scene-toc-count">${exportedScenes.length}개 장면</span></summary><ol class="scene-toc-list">${exportedScenes
        .map(
          (entry) =>
            `<li class="scene-toc-item"><a class="scene-toc-link" href="#${entry.anchorId}"><span class="scene-toc-num">#${entry.index}</span><span class="scene-toc-name">${escape(entry.name)}</span></a></li>`,
        )
        .join('')}</ol></details></nav>`
      : '';

  const sceneTocCss =
    exportedScenes.length > 0
      ? `html{scroll-behavior:smooth}.scene-toc{margin:0 0 20px;border:1px solid ${globalStyle.dividerColor};border-radius:10px;background:rgba(128,128,128,.08)}.scene-toc-summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;cursor:pointer;font-weight:700;font-size:14px;list-style:none}.scene-toc-summary::-webkit-details-marker{display:none}.scene-toc-heading{display:inline-flex;align-items:center;gap:6px}.scene-star{color:#fbbf24}.scene-toc-count{font-size:12px;font-weight:500;color:${globalStyle.metaColor}}.scene-toc-list{list-style:none;margin:0;padding:0 12px 12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px}.scene-toc-link{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:7px;border:1px solid ${globalStyle.dividerColor};background:rgba(128,128,128,.06);color:inherit;text-decoration:none;font-size:13px}.scene-toc-link:hover{border-color:${globalStyle.metaColor};background:rgba(128,128,128,.14)}.scene-toc-num{font-weight:700;color:#fbbf24;font-size:12px;flex-shrink:0}.scene-toc-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.scene-toc-meta{font-size:11px;color:${globalStyle.metaColor};flex-shrink:0}.scene-marker{scroll-margin-top:16px;margin:20px 0 8px;padding:10px 14px;border:1px solid ${globalStyle.dividerColor};border-left:4px solid #fbbf24;border-radius:8px;background:rgba(128,128,128,.09);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}.scene-marker-title{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 200px}.scene-marker-badge{font-size:12px;font-weight:700;color:#fbbf24;flex-shrink:0}.scene-marker-name{font-size:15px;font-weight:700;overflow-wrap:anywhere}.scene-marker-count{font-size:12px;color:${globalStyle.metaColor};flex-shrink:0}.scene-marker-nav{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}.scene-nav-btn{display:inline-flex;align-items:center;justify-content:center;padding:4px 9px;border-radius:6px;border:1px solid ${globalStyle.dividerColor};background:rgba(128,128,128,.08);color:inherit;text-decoration:none;font-size:12px;line-height:1.3;white-space:nowrap}a.scene-nav-btn:hover{border-color:${globalStyle.metaColor};background:rgba(128,128,128,.18)}.scene-nav-btn.is-disabled{opacity:.38;cursor:default}`
      : '';

  const specialNodeCss = hasSpecialNodes
    ? `.log-node{display:block;grid-template-columns:none}.log-node-image{text-align:center}.node-image-figure{margin:0 auto;display:flex;flex-direction:column;align-items:center;gap:8px}.node-image-img{display:block;max-width:100%;height:auto;border-radius:8px}.node-image-caption{font-size:13px;color:${globalStyle.metaColor};text-align:center;white-space:pre-wrap;overflow-wrap:anywhere}.node-image-missing{padding:16px;border:1px dashed ${globalStyle.dividerColor};border-radius:8px;color:${globalStyle.metaColor};font-size:13px}.log-node-divider{display:flex;align-items:center;gap:12px;border-bottom:0;padding:18px 0}.node-divider-line{flex:1;height:0;min-width:16px}.node-divider-label{font-size:13px;font-weight:600;color:${globalStyle.metaColor};white-space:pre-wrap;text-align:center;flex-shrink:0}.log-node-spacer{display:block;padding:0;margin:0;border-bottom:0}`
    : '';

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escape(p.title)}</title><style>:root{color-scheme:dark;color:${bodyColor};background:${pageBg}}*{box-sizing:border-box}body{min-width:280px;margin:0;background:${pageBg};color:${bodyColor};font-family:${bodyFont}}.message-list{${listGapCss}width:100%;max-width:${globalStyle.containerWidth}px;margin:0 auto;padding:0 24px 48px}${titleStyle}.message{display:grid;grid-template-columns:40px minmax(0,1fr);column-gap:12px;padding:16px 0;border-bottom:1px solid ${globalStyle.dividerColor}}.message.no-avatar{grid-template-columns:minmax(0,1fr);column-gap:0}.message.system{display:block;padding-left:${systemIndent}px;color:${systemColor}}.avatar,.avatar-spacer{width:40px;height:40px}.avatar{display:block;background-repeat:no-repeat;background-size:100% 100%}${avatarCss}.avatar.is-diamond{display:inline-flex;align-items:center;justify-content:center;background:transparent;overflow:visible}.avatar-frame.is-diamond{display:flex;align-items:center;justify-content:center;overflow:hidden;box-sizing:border-box;flex-shrink:0}.avatar-inner{display:block;background-repeat:no-repeat;background-size:cover;background-position:center;flex-shrink:0}.message-header{display:flex;align-items:baseline;flex-wrap:wrap;gap:8px}.speaker{color:var(--speaker-color);font-size:14px;font-weight:bold}.timestamp,.edited,.channel-name{color:${globalStyle.metaColor};font-size:12px}.message-text,.roll-result{font-size:${globalStyle.messageDefaults.fontSize ?? 16}px;line-height:1.6;overflow-wrap:anywhere;white-space:pre-wrap}.roll-result{display:block}${specialNodeCss}${sceneTocCss}</style></head><body><main class="message-list"><h1 class="log-title">${escape(p.title)}</h1>${sceneTocHtml}${messages}</main></body></html>`;
}
