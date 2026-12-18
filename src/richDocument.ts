import { Schema, type MarkSpec, type Node } from 'prosemirror-model';
import {
  kinds,
  motions,
  sizes,
  runs,
  formatTag,
  formatStyle,
  type Body,
  type Format,
  type Kind,
} from './inline.ts';

const marks: Record<string, MarkSpec> = {};
for (const type of kinds) {
  const group = motions.includes(type)
    ? 'motion'
    : sizes.includes(type)
      ? 'size'
      : undefined;
  marks[type] = {
    attrs: { value: { default: null } },
    inclusive: type !== 'ruby',
    group,
    excludes: type === 'ruby' || type === 'emphasis' ? 'ruby emphasis' : group ?? type,
    toDOM(mark) {
      const value = mark.attrs.value;
      return [
        formatTag(type),
        {
          class: 'ld-' + type,
          style: formatStyle(type, value),
          ...(type === 'ruby' ? { 'data-reading': value } : {}),
        },
        0,
      ];
    },
  };
}
// A single text block keeps ProseMirror positions identical to JS string offsets.
export const schema = new Schema({
  nodes: { doc: { content: 'text*', whitespace: 'pre' }, text: {} },
  marks,
});

export function toDoc(b: Body) {
  const children: Node[] = [];
  runs(b, (text, formats) =>
    children.push(
      schema.text(
        text,
        formats.map((f) => schema.mark(f.type, { value: f.value ?? null })),
      ),
    ),
  );
  return schema.node('doc', null, children);
}

export function fromDoc(doc: Node): Body {
  const inlineFormats: Format[] = [];
  const last = new Map<Kind, Format>();
  doc.forEach((node, start) => {
    for (const m of node.marks) {
      const type = m.type.name as Kind;
      const value = m.attrs.value ?? undefined;
      const prev = last.get(type);
      if (prev && prev.end === start && prev.value === value) prev.end += node.nodeSize;
      else {
        const f: Format = {
          type,
          start,
          end: start + node.nodeSize,
          ...(value ? { value } : {}),
        };
        inlineFormats.push(f);
        last.set(type, f);
      }
    }
  });
  const text = doc.textContent;
  return {
    text,
    inlineFormats: inlineFormats.filter(
      (f) => f.type !== 'ruby' || !text.slice(f.start, f.end).includes('\n'),
    ),
  };
}
