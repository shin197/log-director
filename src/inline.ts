import { getContrastTextColor } from './color.ts';

export const labels = {
  ruby: '루비',
  bold: '굵게',
  italic: '이탤릭',
  highlight: '형광펜',
  color: '글자색',
  underline: '밑줄',
  strike: '취소선',
  large: '크게',
  small: '작게',
  emphasis: '방점',
  outline: '외곽선',
  fadeout: '흐림',
  haze: '스포일러',
  spaced: '자간 강조',
  inner: '내면',
  shake: '흔들',
  glow: '발광',
  glitch: '글리치',
  wave: '물결',
  chill: '오한',
  leap: '점프',
  wet: '젖음',
  flicker: '명멸',
};
export type Kind = keyof typeof labels;
export type Format = { type: Kind; start: number; end: number; value?: string };
export type Body = { text: string; inlineFormats?: Format[] };
export const kinds = Object.keys(labels) as Kind[];
// Duration and phase spacing in ms. A null step scatters letters across the cycle.
const glyphTiming = {
  wave: [800, 200],
  chill: [2400, null],
  leap: [1500, 100],
  wet: [5600, 160],
} as const;
type GlyphMotion = keyof typeof glyphTiming;
export const motions: Kind[] = [
  'shake', 'glitch', 'wave', 'chill', 'leap',
  'wet', 'flicker',
];
export const staticTones: Kind[] = [
  'emphasis', 'glow', 'fadeout', 'haze', 'spaced', 'inner'
];
export const sizes: Kind[] = ['large', 'small'];

export function validFormats({ text, inlineFormats }: Body): Format[] {
  if (!Array.isArray(inlineFormats)) return [];
  const out: Format[] = [];
  const ends = new Map<Kind | 'size', number>();
  for (const f of inlineFormats
    .filter((f) => Number.isInteger(f?.start))
    .sort((a, b) => a.start - b.start)) {
    const { type, start, end, value } = f;
    const group = sizes.includes(type) ? 'size' : type;
    if (
      !kinds.includes(type) ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < (ends.get(group) ?? 0) ||
      end <= start ||
      end > text.length ||
      /[\uDC00-\uDFFF]/.test(text[start]) ||
      /[\uDC00-\uDFFF]/.test(text[end] ?? '')
    )
      continue;
    const mark: Format = { type, start, end };
    if (type === 'ruby') {
      if (
        typeof value !== 'string' ||
        !value.trim() ||
        /[\r\n]/.test(value + text.slice(start, end))
      )
        continue;
      mark.value = value;
    }
    if (type === 'color' || type === 'highlight' || (type === 'outline' && value !== undefined)) {
      if (typeof value !== 'string' || !/^#[a-f0-9]{6}$/i.test(value)) continue;
      mark.value = value;
    }
    ends.set(group, end);
    out.push(mark);
  }
  // Older projects allowed both annotations. Keep the reading and any dots outside it.
  const rubies = out.filter(f => f.type === 'ruby');
  if (!rubies.length || !out.some(f => f.type === 'emphasis')) return out;
  return out.flatMap(f => {
    if (f.type !== 'emphasis') return [f];
    const pieces: Format[] = [];
    let start = f.start;
    for (const ruby of rubies) {
      if (ruby.start >= f.end) break;
      if (ruby.end <= start) continue;
      if (start < ruby.start) pieces.push({ ...f, start, end: ruby.start });
      start = ruby.end;
    }
    if (start < f.end) pieces.push({ ...f, start });
    return pieces;
  }).sort((a, b) => a.start - b.start);
}

export function shiftFormats(b: Body, offset: number): Format[] {
  return (b.inlineFormats ?? []).map((f) => ({
    ...f,
    start: f.start + offset,
    end: f.end + offset,
  }));
}

export function sliceBody(b: Body, start: number, text: string): Body {
  if (!b.inlineFormats?.length) return { text };
  const end = start + text.length;
  return {
    text,
    inlineFormats: b.inlineFormats.flatMap((f) => {
      if (f.end <= start || f.start >= end) return [];
      if (f.type === 'ruby' && (f.start < start || f.end > end)) return [];
      return [
        {
          ...f,
          start: Math.max(f.start, start) - start,
          end: Math.min(f.end, end) - start,
        },
      ];
    }),
  };
}

export function compileUserRegex(
  raw: string,
  options?: { global?: boolean },
): RegExp {
  if (!raw) throw new Error('정규식 패턴을 입력해주세요.');
  let source = raw;
  let userFlags = '';
  if (raw.length >= 2 && raw.startsWith('/')) {
    const lastSlash = raw.lastIndexOf('/');
    if (lastSlash > 0) {
      const tail = raw.slice(lastSlash + 1);
      if (/^[dgimsuvy]*$/.test(tail) && new Set(tail).size === tail.length) {
        source = raw.slice(1, lastSlash);
        userFlags = tail;
      }
    }
  }
  const baseFlags = userFlags.replace(/[gy]/g, '');
  const flags = options?.global ? `${baseFlags}g` : baseFlags;
  try {
    return new RegExp(source, flags);
  } catch {
    throw new Error(`잘못된 정규식입니다: ${raw}`);
  }
}

export function tryCompileUserRegex(
  raw: string,
  options?: { global?: boolean },
): RegExp | null {
  if (!raw) return null;
  try {
    return compileUserRegex(raw, options);
  } catch {
    return null;
  }
}

export function hasReplaceMatch(text: string, find: string, useRegex = false): boolean {
  if (!find) return false;
  if (!useRegex) return text.includes(find);
  const re = tryCompileUserRegex(find);
  return re ? re.test(text) : false;
}

export function captureInfo(find: string) {
  const re = tryCompileUserRegex(find);
  if (!re) return { count: 0, names: [] as string[] };
  // An empty first alternative exposes group slots without matching user text.
  const probe = new RegExp('(?:)|(?:' + re.source + ')', re.flags).exec('')!;
  return { count: probe.length - 1, names: Object.keys(probe.groups ?? {}) };
}

export function replacementTokens(text: string, count: number, named: boolean) {
  const tokens: { start: number; end: number; key: string; reference: boolean }[] = [];
  const pattern = /\\[\s\S]|\$(?:[$&\x60']|<[^>\r\n]+>|\d{1,2})/g;
  for (let m; (m = pattern.exec(text));) {
    const start = m.index;
    let key = m[0].slice(1);
    if (m[0][0] === '$') {
      if (key.startsWith('<') && !named) {
        pattern.lastIndex = start + 1;
        continue;
      }
      if (/^\d/.test(key)) {
        if (+key > count && key.length === 2) {
          key = key[0];
          pattern.lastIndex--;
        }
        if (!+key || +key > count) continue;
      }
    }
    tokens.push({ start, end: pattern.lastIndex, key, reference: m[0][0] === '$' && key !== '$' });
  }
  return tokens;
}

function expandTemplate(template: Body, tokens: ReturnType<typeof replacementTokens>, match: RegExpExecArray): Body {
  const offsets: number[] = [];
  let cursor = 0, text = '';
  for (const { start, end, key, reference } of tokens) {
    text += template.text.slice(cursor, start);
    for (let i = cursor; i <= start; i++) offsets[i] = text.length - start + i;
    const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', '\\': '\\', '$': '$' };
    if (!reference) text += escapes[key] ?? template.text.slice(start, end);
    else if (key === '&') text += match[0];
    else if (key === '\x60') text += match.input.slice(0, match.index);
    else if (key === "'") text += match.input.slice(match.index + match[0].length);
    else if (key.startsWith('<')) text += match.groups?.[key.slice(1, -1)] ?? '';
    else text += match[+key] ?? '';
    for (let i = start + 1; i <= end; i++) offsets[i] = text.length;
    cursor = end;
  }
  text += template.text.slice(cursor);
  const pos = (i: number) => offsets[i] ?? text.length - template.text.length + i;
  const inlineFormats = template.inlineFormats?.map(f => ({ ...f, start: pos(f.start), end: pos(f.end) }));
  return { text, inlineFormats: validFormats({ text, inlineFormats }) };
}

// Only untouched source slices retain their formatting, even for same-text replacements.
export function transformBody(
  b: Body, find: string, to: string, prefix = '', suffix = '', useRegex = false,
  formats?: Format[],
): Body {
  const template = { text: to, inlineFormats: formats };
  const parts = [prefix];
  const inlineFormats: Format[] = [];
  let length = prefix.length, cursor = 0;
  function append(body: Body) {
    parts.push(body.text);
    for (const f of shiftFormats(body, length)) inlineFormats.push(f);
    length += body.text.length;
  }
  // Walk source formats once instead of rescanning every mark for each match.
  const source = [...(b.inlineFormats ?? [])].sort((a, b) => a.start - b.start);
  let index = 0;
  let active: Format[] = [];
  function unchanged(end: number) {
    if (end <= cursor) return;
    active = active.filter(f => f.end > cursor);
    while (index < source.length && source[index].start < end) {
      const f = source[index++];
      if (f.end > cursor) active.push(f);
    }
    append(sliceBody({ text: b.text, inlineFormats: active }, cursor, b.text.slice(cursor, end)));
  }
  function replace(start: number, end: number, replacement: Body) {
    if (start === end && !replacement.text) return;
    unchanged(start);
    append(replacement);
    cursor = end;
  }
  if (find && useRegex) {
    let tokens: ReturnType<typeof replacementTokens> | undefined;
    for (const m of b.text.matchAll(compileUserRegex(find, { global: true }))) {
      tokens ??= replacementTokens(to, m.length - 1, !!m.groups);
      replace(m.index, m.index + m[0].length, tokens.length ? expandTemplate(template, tokens, m) : template);
    }
  } else if (find) {
    for (let i = b.text.indexOf(find); i >= 0; i = b.text.indexOf(find, i + find.length))
      replace(i, i + find.length, template);
  }
  unchanged(b.text.length);
  const text = parts.join('') + suffix;
  return inlineFormats.length || b.inlineFormats ? { text, inlineFormats } : { text };
}

export function runs(b: Body, visit: (text: string, formats: Format[]) => void) {
  const marks = validFormats(b);
  const bounds = [
    ...new Set([0, b.text.length, ...marks.flatMap((f) => [f.start, f.end])]),
  ].sort((a, b) => a - b);
  let active: Format[] = [],
    i = 0;
  for (let j = 1; j < bounds.length; j++) {
    const pos = bounds[j - 1];
    active = active.filter((f) => f.end > pos);
    while (marks[i]?.start === pos) active.push(marks[i++]);
    active.sort((a, b) => kinds.indexOf(a.type) - kinds.indexOf(b.type));
    visit(b.text.slice(pos, bounds[j]), active);
  }
}

const tags: Partial<Record<Kind, string>> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
  ruby: 'ruby',
};
export function formatTag(type: Kind) {
  return tags[type] ?? 'span';
}
export function formatStyle(type: Kind, value?: string) {
  if (type === 'outline' && value) return '--ld-outline:' + value;
  return type === 'color'
    ? 'color:' + value
    : type === 'highlight'
      ? 'background-color:' +
      value +
      ';color:' +
      getContrastTextColor(value ?? '')
      : '';
}
const escapeText = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const graphemes =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('ko', { granularity: 'grapheme' })
    : null;

export function inlineHtml(b: Body, motion = true) {
  if (!b.inlineFormats?.length) return escapeText(b.text);
  let glyphIndex = 0;
  let activeMotion: Format | undefined;
  let html = '',
    stack: Format[] = [];
  function transition(next: Format[]) {
    let i = 0;
    while (i < stack.length && stack[i] === next[i]) i++;
    for (const f of stack.slice(i).reverse()) {
      if (f.type === 'ruby') html += '<rt>' + escapeText(f.value!) + '</rt>';
      html += '</' + formatTag(f.type) + '>';
    }
    for (const f of next.slice(i)) {
      const style = formatStyle(f.type, f.value);
      html +=
        '<' +
        formatTag(f.type) +
        ' class="ld-' +
        f.type +
        '"' +
        (style ? ' style="' + style + '"' : '') +
        '>';
    }
    stack = next;
  }
  runs(b, (text, formats) => {
    transition(motion ? formats : formats.filter((f) => !motions.includes(f.type)));
    const effect = stack.find(f => Object.hasOwn(glyphTiming, f.type));
    const isInner = stack.some(f => f.type === 'inner');
    if ((!effect && !isInner) || !graphemes) {
      html += escapeText(text);
      return;
    }
    if (!effect) {
      for (const { segment } of graphemes.segment(text)) {
        html += /^\s+$/.test(segment)
          ? escapeText(segment)
          : '<span class="ld-glyph">' + escapeText(segment) + '</span>';
      }
      return;
    }
    if (activeMotion !== effect) glyphIndex = 0;
    activeMotion = effect;
    const [duration, step] = glyphTiming[effect.type as GlyphMotion];
    for (const { segment } of graphemes.segment(text)) {
      if (/^\s+$/.test(segment)) {
        html += escapeText(segment);
        continue;
      }
      // Negative delays keep the whole phrase moving immediately on render.
      // Keep wet letters within one breath even on long lines.
      const phase = effect.type === 'wet'
        ? Math.round(420 + 300 * Math.sin(glyphIndex * .63) + 110 * Math.sin(glyphIndex * 1.7))
        : step === null
          ? Math.floor(((glyphIndex * 0.618034) % 1) * duration)
          : duration - (glyphIndex * step) % duration;
      html += '<span class="ld-glyph" style="animation-delay:-' + phase + 'ms">' +
        escapeText(segment) + '</span>';
      glyphIndex++;
    }
  });
  transition([]);
  return html;
}

export function inlineMarkdown(b: Body, escape: (s: string) => string) {
  if (!b.inlineFormats?.length) return escape(b.text);
  const tokens: Partial<Record<Kind, string>> = { bold: '**', italic: '*', strike: '~~' };
  let result = '',
    open: Kind[] = [];
  function move(next: Kind[]) {
    let i = 0;
    while (i < open.length && open[i] === next[i]) i++;
    for (const type of open.slice(i).reverse()) result += tokens[type];
    for (const type of next.slice(i)) result += tokens[type];
    open = next;
  }
  runs(b, (text, formats) => {
    const next = formats.map((f) => f.type).filter((type) => tokens[type]);
    text.split('\n').forEach((line, i) => {
      if (i) {
        move([]);
        result += '\n';
      }
      if (line) {
        move(next);
        result += escape(line);
      }
    });
  });
  move([]);
  return result;
}

export const inlineCss = `
.ld-bold{font-weight:800}
.ld-italic{font-style:italic}
.ld-ruby rt{font-size:.56em;user-select:none}
.ld-large{font-size:1.25em}
.ld-small{font-size:.85em}
.ld-emphasis{-webkit-text-emphasis:filled dot;text-emphasis:filled dot;text-emphasis-position:over right}
.ld-outline{-webkit-text-stroke:.105em var(--ld-outline,#101521);paint-order:stroke fill}

.ld-glow{text-shadow:0 0 .22em currentColor,0 0 .6em currentColor}
.ld-fadeout{display:inline-block;max-width:100%;-webkit-mask-image:linear-gradient(90deg,#000 15%,rgba(0,0,0,.18));mask-image:linear-gradient(90deg,#000 15%,rgba(0,0,0,.18))}
.ld-haze{filter:blur(.28em);opacity:.76;transition:filter .2s ease,opacity .2s ease;cursor:help}
:is(.message-text,.roll-result) .ld-haze:hover,:is(.message-text,.roll-result) .ld-haze:focus-visible,:is(.message-text,.roll-result) .ld-haze:active{filter:none;opacity:1}
.ld-spaced{letter-spacing:.24em}
.ld-inner{letter-spacing:-.18em;opacity:.7;font-size:.94em}
.ld-inner .ld-glyph{display:inline-block;transform:scaleX(.85);transform-origin:50% 50%}
`;
const glyphRules = Object.entries(glyphTiming).map(([name, [duration]]) =>
  `:is(.message-text,.roll-result) .ld-${name} .ld-glyph{animation-name:ld-${name};animation-duration:${duration}ms}`
).join('\n');

export const motionCss = `
@media(prefers-reduced-motion:no-preference){
  :is(.message-text,.roll-result) .ld-glyph{display:inline-block;transform-origin:50% 80%;animation-iteration-count:infinite;animation-timing-function:ease-in-out}
  :is(.message-text,.roll-result) .ld-shake{display:inline-block;max-width:100%;overflow-wrap:anywhere;animation:ld-shake .22s steps(2) infinite}
  :is(.message-text,.roll-result) .ld-glitch{animation:ld-glitch 1.45s steps(1) infinite}
  :is(.message-text,.roll-result) .ld-wet .ld-glyph{animation-timing-function:cubic-bezier(.37,0,.32,1)}
  :is(.message-text,.roll-result) .ld-flicker{animation:ld-flicker 3.8s steps(1) infinite}
  :is(.message-text,.roll-result) .ld-chill .ld-glyph{animation-timing-function:steps(1)}
  ${glyphRules}
}
@keyframes ld-shake{
0%,100%{transform:translate(-1px,0)}
25%{transform:translate(1px,-.5px)}
50%{transform:translate(-.5px,.5px)}
75%{transform:translate(1px,0)}


}
@keyframes ld-glitch{
  0%,48%,77%{text-shadow:-1px 0 #00c5dd,1px 0 #e74580}
  42%,70%{text-shadow:-.14em .03em #00c5dd,.12em -.04em #e74580}
  46%,74%{text-shadow:.08em -.06em #00c5dd,-.12em 0 #e74580}
}
@keyframes ld-wave{
  0%,100%{transform:translateY(.08em)}
  50%{transform:translateY(-.10em)}
}
@keyframes ld-chill{
  0%,62%,80%,100%{transform:none}
  64%{transform:translate(-.035em,.015em)}
  68%{transform:translate(.035em,-.015em)}
  72%{transform:translate(-.025em,-.015em)}
  76%{transform:translate(.025em,.01em)}
}
@keyframes ld-leap{
  0%,45%,100%{transform:none}
  7%,35%{transform:scale(1.09,.84)}
  21%{transform:translateY(-.36em) scale(.96,1.09)}
}
@keyframes ld-flicker{
  0%,22%,26%,61%,65%,69%,100%{opacity:1}
  24%{opacity:.38}
  63%{opacity:.72}
  67%{opacity:.25}
}
@keyframes ld-wet{
  0%,100%{
    opacity:.92;
    filter:blur(.03em);
    text-shadow:
      0 .05em .12em color-mix(in srgb,currentColor 64%,transparent),
      0 .16em .24em color-mix(in srgb,currentColor 48%,transparent);
      0 .24em .36em color-mix(in srgb,currentColor 12%,transparent);
  }
  50%{
    opacity:.42;
    filter:blur(.06em);
    text-shadow:
      0 .05em .12em color-mix(in srgb,currentColor 48%,transparent),
      0 .16em .24em color-mix(in srgb,currentColor 48%,transparent);
      0 .24em .36em color-mix(in srgb,currentColor 12%,transparent);
  }
}

`;
