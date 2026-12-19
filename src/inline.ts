export const labels = {
  ruby: '루비',
  bold: '굵게',
  italic: '이탤릭',
  underline: '밑줄',
  strike: '취소선',
  highlight: '형광펜',
  color: '글자색',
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
  wave: [2400, 110],
  chill: [2400, null],
  leap: [1500, 100],
  dreamy: [3600, 60],
  vertigo: [5200, 0],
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

// A replacement inherits only formats covering the entire match.
export function transformBody(
  b: Body,
  find: string,
  to: string,
  prefix = '',
  suffix = '',
): Body {
  const text = prefix + (find ? b.text.split(find).join(to) : b.text) + suffix;
  if (!b.inlineFormats?.length) return { text };
  const hits: number[] = [];
  if (find && find !== to) {
    for (let i = b.text.indexOf(find); i >= 0; i = b.text.indexOf(find, i + find.length))
      hits.push(i);
  }
  const delta = to.length - find.length;
  function boundary(pos: number, left: boolean) {
    let lo = 0,
      hi = hits.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (hits[mid] < pos) lo = mid + 1;
      else hi = mid;
    }
    const hit = hits[lo - 1];
    const partial = hit !== undefined && pos < hit + find.length;
    const offset = prefix.length + lo * delta;
    return {
      partial,
      pos: offset + (partial ? hit + find.length - (left ? 0 : to.length) : pos),
    };
  }
  const inlineFormats = b.inlineFormats.flatMap((f) => {
    const a = boundary(f.start, true),
      z = boundary(f.end, false);
    if (
      a.pos >= z.pos ||
      (f.type === 'ruby' &&
        (a.partial || z.partial || /[\r\n]/.test(text.slice(a.pos, z.pos))))
    )
      return [];
    return [{ ...f, start: a.pos, end: z.pos }];
  });
  return { text, inlineFormats };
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
      (value === '#242b36' ? '#fff' : '#161c24')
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
      const phase = effect.type === 'vertigo'
        ? duration - [0, 85, 320, 135, 40, 230, 360][glyphIndex % 7]
        : effect.type === 'wet'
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
.message-text .ld-haze:hover,.message-text .ld-haze:focus-visible,.message-text .ld-haze:active{filter:none;opacity:1}
.ld-spaced{letter-spacing:.24em}
.ld-inner{letter-spacing:-.18em;opacity:.7;font-size:.94em}
.ld-inner .ld-glyph{display:inline-block;transform:scaleX(.85);transform-origin:50% 50%}
`;
const glyphRules = Object.entries(glyphTiming).map(([name, [duration]]) =>
  `.message-text .ld-${name} .ld-glyph{animation-name:ld-${name};animation-duration:${duration}ms}`
).join('\n');

export const motionCss = `
@media(prefers-reduced-motion:no-preference){
  .message-text .ld-glyph{display:inline-block;transform-origin:50% 80%;animation-iteration-count:infinite;animation-timing-function:ease-in-out}
  .message-text .ld-shake{display:inline-block;max-width:100%;overflow-wrap:anywhere;animation:ld-shake .22s steps(2) infinite}
  .message-text .ld-glitch{animation:ld-glitch 1.45s steps(1) infinite}
  .message-text .ld-vertigo{
    display:inline-block;max-width:100%;overflow-wrap:anywhere;transform-origin:50% 85%;
    animation:ld-sway ${glyphTiming.vertigo[0]}ms ease-in-out infinite;
  }
  .message-text .ld-wet .ld-glyph{animation-timing-function:cubic-bezier(.37,0,.32,1)}
  .message-text .ld-flicker{animation:ld-flicker 3.8s steps(1) infinite}
  .message-text .ld-chill .ld-glyph{animation-timing-function:steps(1)}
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
@keyframes ld-sway{
  0%,100%{transform:translateX(-.1em) rotate(-.5deg) skewX(4deg)}
  33%{transform:translateX(.14em) rotate(.65deg) skewX(-6deg)}
  49%{transform:translateX(.04em) rotate(.1deg) skewX(-1deg)}
  60%{transform:translateX(.08em) rotate(.3deg) skewX(-3deg)}
  86%{transform:translateX(-.12em) rotate(-.6deg) skewX(5deg)}
}
@keyframes ld-vertigo{
  0%,100%{transform:rotate(-3deg)}
  33%{transform:rotate(5deg)}
  49%{transform:rotate(-1deg)}
  60%{transform:rotate(2deg)}
  86%{transform:rotate(-4deg)}
}
@keyframes ld-dreamy{
  0%,100%{transform:translateY(.05em) rotate(-1.5deg);opacity:.76;filter:blur(.5px)}
  50%{transform:translateY(-.10em) rotate(1.5deg);opacity:1;filter:blur(0px)}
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
