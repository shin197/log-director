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
  shake: '흔들림',
  glow: '발광',
  glitch: '글리치',
  wave: '물결',
  breath: '숨결',
  echo: '메아리',
  pulse: '맥박',
  hesitate: '머뭇거림',
  press: '짓누름',
  offset: '어긋남',
};
export type Kind = keyof typeof labels;
export type Format = { type: Kind; start: number; end: number; value?: string };
export type Body = { text: string; inlineFormats?: Format[] };
export const kinds = Object.keys(labels) as Kind[];
export const motions: Kind[] = ['shake', 'glitch', 'wave', 'breath', 'echo', 'pulse', 'hesitate', 'press', 'offset'];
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
      if (start < ruby.start) pieces.push({...f, start, end: ruby.start});
      start = ruby.end;
    }
    if (start < f.end) pieces.push({...f, start});
    return pieces;
  }).sort((a,b) => a.start-b.start);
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
  let waveIndex = 0;
  let offsetIndex = 0;
  let offsetRange: Format | undefined;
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
    const wave = stack.find((f) => f.type === 'wave');
    const offset = stack.find((f) => f.type === 'offset');
    if (offset && graphemes) {
      if (offset !== offsetRange) offsetIndex = 0;
      offsetRange = offset;
      for (const { segment } of graphemes.segment(text)) {
        if (/^\s+$/.test(segment)) html += escapeText(segment);
        else {
          const direction = offsetIndex++ % 2 ? 'down' : 'up';
          html += '<span class="ld-offset-' + direction + '">' + escapeText(segment) + '</span>';
        }
      }
      return;
    }
    if (!wave || !graphemes) html += escapeText(text);
    else
      for (const { segment } of graphemes.segment(text)) {
        html += /\s/.test(segment)
          ? escapeText(segment)
          : '<span style="animation-delay:-' +
            (waveIndex % 16) * 95 +
            'ms">' +
            escapeText(segment) +
            '</span>';
        waveIndex++;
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
`;
export const motionCss =
  `@media(prefers-reduced-motion:no-preference){
    .message-text .ld-breath{animation:ld-breath 3.2s ease-in-out infinite}
    .message-text .ld-echo{animation:ld-echo 2.6s ease-out infinite}
    .message-text :is(.ld-pulse,.ld-hesitate,.ld-press,.ld-offset-up,.ld-offset-down){display:inline-block;max-width:100%}
    .message-text .ld-pulse{animation:ld-pulse 2.1s ease-out infinite}
    .message-text .ld-hesitate{animation:ld-hesitate 2.8s ease-in-out infinite}
    .message-text .ld-press{transform-origin:center bottom;animation:ld-press 2.4s ease-in-out infinite}
    .message-text :is(.ld-offset-up,.ld-offset-down){animation:ld-offset 2.3s ease-in-out infinite}
    .ld-offset-up{--ld-shift:-.16em}.ld-offset-down{--ld-shift:.16em}
  }
  @keyframes ld-pulse{0%,17%,38%,100%{transform:scale(1)}9%{transform:scale(1.12)}26%{transform:scale(1.07)}}
  @keyframes ld-hesitate{0%,58%,100%{transform:translateX(0)}18%,32%{transform:translateX(.17em)}42%{transform:translateX(.08em)}50%{transform:translateX(.13em)}}
  @keyframes ld-press{0%,75%,100%{transform:scaleY(1)}36%,50%{transform:scaleY(.76)}}
  @keyframes ld-offset{0%,78%,100%{transform:translateY(0)}35%,47%{transform:translateY(var(--ld-shift))}}
  @keyframes ld-breath{0%,100%{opacity:1}50%{opacity:.68}}
  @keyframes ld-echo{
    0%,10%{text-shadow:0 0 0 transparent,0 0 0 transparent}
    35%{text-shadow:.22em .04em .015em color-mix(in srgb,currentColor 72%,transparent),.45em .08em .025em color-mix(in srgb,#a9bff2 46%,transparent)}
    60%{text-shadow:.42em .07em .025em color-mix(in srgb,currentColor 56%,transparent),.78em .13em .035em color-mix(in srgb,#a9bff2 34%,transparent)}
    90%,100%{text-shadow:.65em .1em .05em transparent,1.05em .17em .06em transparent}
  }` +
  '@media(prefers-reduced-motion:no-preference){.message-text .ld-shake{display:inline-block;max-width:100%;animation:ld-shake .24s steps(2) infinite}.message-text .ld-wave>span{display:inline-block;max-width:100%;vertical-align:baseline;overflow-wrap:anywhere}.message-text .ld-wave>span{animation:ld-wave 1.65s ease-in-out infinite}.message-text .ld-glitch{animation:ld-glitch 1.45s steps(1) infinite}}@keyframes ld-shake{20%,80%{transform:translate(-1px,1px)}40%{transform:translate(1px,-1px)}60%{transform:translate(-1px,-1px)}}@keyframes ld-wave{25%{transform:translateY(-.13em)}75%{transform:translateY(.13em)}}@keyframes ld-glitch{0%,48%,77%{text-shadow:-1px 0 #00c5dd,1px 0 #e74580}42%,70%{text-shadow:-.14em .03em #00c5dd,.12em -.04em #e74580}46%,74%{text-shadow:.08em -.06em #00c5dd,-.12em 0 #e74580}}';
