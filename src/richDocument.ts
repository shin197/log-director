import { Schema, type Mark, type MarkSpec, type Node } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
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

// Collect overlapping effects, skipping ambiguous values and mutually exclusive groups.
export function selectionFormats(doc: Node, from: number, to: number): Mark[] {
  const found = new Map<string, Mark | null>();
  if (from === to) return [];
  doc.nodesBetween(from, to, node => {
    for (const mark of node.marks) {
      const name = mark.type.name;
      const key = name === 'emphasis' ? 'ruby' : mark.type.spec.group || name;
      if (!found.has(key)) found.set(key, mark);
      else if (!found.get(key)?.eq(mark)) found.set(key, null);
    }
  });
  return [...found.values()].filter((m): m is Mark => m !== null);
}

export function addSelectionFormats(tr: Transaction, formats: readonly Mark[]) {
  const { from, to, empty } = tr.selection;
  if (empty) return tr;
  const multiline = /[\r\n]/.test(tr.doc.textBetween(from, to));
  for (const mark of formats) {
    if (mark.type === schema.marks.ruby && multiline) continue;
    if (mark.type === schema.marks.ruby || mark.type === schema.marks.emphasis) {
      for (const f of fromDoc(tr.doc).inlineFormats ?? []) {
        if (f.type === 'ruby' && from < f.end && to > f.start)
          tr.removeMark(f.start, f.end, schema.marks.ruby);
      }
    }
    tr.addMark(from, to, mark);
  }
  return tr;
}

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
