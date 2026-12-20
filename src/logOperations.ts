import { sliceBody, shiftFormats } from './inline.ts';
import type { Block } from './core.ts';
import { isSpecialNode } from './nodes.ts';
import type { MergeSeparatorMode, SplitMode } from './presentation.ts';

export const PAGE_SIZE = 1000;

export function cloneBlockForPaste(
  block: Block,
  newId: string = crypto.randomUUID(),
): Block {
  const clone: Block = {
    ...block,
    id: newId,
    ...(block.inlineFormats
      ? { inlineFormats: block.inlineFormats.map((f) => ({ ...f })) }
      : {}),
    ...(block.diceFormats
      ? { diceFormats: block.diceFormats.map((f) => ({ ...f })) }
      : {}),
    ...(block.nodeData ? { nodeData: { ...block.nodeData } } : {}),
    ...(block.styleIds ? { styleIds: [...block.styleIds] } : {}),
  };
  delete clone.sourceIndex;
  delete clone.sourceFileIndex;
  if (clone.sourceType === 'system') delete clone.speaker;
  return clone;
}

export function insertClonedBlocks(
  blocks: Block[],
  sourceSnapshots: Block[],
  targetId: string,
  after: boolean,
  idFactory: () => string = () => crypto.randomUUID(),
): { blocks: Block[]; insertedIds: string[] } {
  if (!sourceSnapshots.length) return { blocks, insertedIds: [] };
  const targetIndex = blocks.findIndex((b) => b.id === targetId);
  if (targetIndex < 0) return { blocks, insertedIds: [] };
  const clones = sourceSnapshots.map((b) => cloneBlockForPaste(b, idFactory()));
  const insertAt = after ? targetIndex + 1 : targetIndex;
  const next = [...blocks];
  next.splice(insertAt, 0, ...clones);
  return { blocks: next, insertedIds: clones.map((c) => c.id) };
}

function splitQuotes(text: string): string[] {
  const pairs: Record<string, string> = {
    '"': '"',
    "'": "'",
    '“': '”',
    '‘': '’',
    '「': '」',
    '『': '』',
  };
  const stack: string[] = [];
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (
      (c === "'" || c === '’') &&
      /[a-z]/i.test(text[i - 1] ?? '') &&
      /[a-z]/i.test(text[i + 1] ?? '')
    )
      continue;
    if (stack.at(-1) === c) {
      stack.pop();
      if (!stack.length) {
        parts.push(text.slice(start, i + 1).trim());
        start = i + 1;
      }
    } else if (pairs[c]) stack.push(pairs[c]);
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

export function splitBlock(block: Block, mode: SplitMode | number): Block[] {
  const { text } = block;
  let parts: string[];
  if (typeof mode === 'number') {
    if (mode <= 0 || mode >= text.length || /[\uD800-\uDBFF]/.test(text[mode - 1]))
      return [block];
    parts = [text.slice(0, mode), text.slice(mode)];
    if (parts.some((part) => !part.trim())) return [block];
  } else if (mode === 'quote') {
    parts = splitQuotes(text);
  } else {
    parts = text
      .split(mode === 'doubleNewline' ? /\r?\n[ \t]*\r?\n/ : /\r?\n/)
      .filter((part) => part.trim());
  }
  if (parts.length < 2) return [block];
  let offset = 0;
  return parts.map((part, index) => {
    const start = text.indexOf(part, offset);
    offset = start + part.length;
    const body = sliceBody(block, start, part);
    if (!index) return { ...block, ...body };
    const next = { ...block, id: crypto.randomUUID(), ...body, diceResult: '' };
    delete next.diceFormats;
    delete next.sourceIndex;
    delete next.sourceFileIndex;
    return next;
  });
}

export function resolveMergeSeparator(mode?: MergeSeparatorMode): string {
  if (mode === 'doubleNewline') return '\n\n';
  if (mode === 'space') return ' ';
  return '\n';
}

export function mergeConsecutive(
  blocks: Block[],
  selectedIds?: Set<string>,
  separator = '\n',
  mergeDifferentFaces = false,
  mergeIgnoreOtherChannels = false,
): Block[] {
  const result: Block[] = [];
  const lastIndexByChannel = new Map<string, number>();

  for (const block of blocks) {
    const channelKey = block.channel ?? '';
    const targetIdx = mergeIgnoreOtherChannels
      ? (lastIndexByChannel.get(channelKey) ?? -1)
      : result.length - 1;
    const previous = targetIdx >= 0 ? result[targetIdx] : undefined;

    const inSelection =
      !selectedIds ||
      (!!previous && selectedIds.has(previous.id) && selectedIds.has(block.id));
    const sameFace =
      mergeDifferentFaces || (previous?.iconUrl ?? '') === (block.iconUrl ?? '');
    const same =
      previous &&
      !isSpecialNode(previous) &&
      !isSpecialNode(block) &&
      inSelection &&
      !previous.diceResult.trim() &&
      (previous.sourceType || 'normal') === (block.sourceType || 'normal') &&
      previous.speaker === block.speaker &&
      (previous.channel ?? '') === channelKey &&
      sameFace;
    if (same && targetIdx >= 0) {
      const diceFormats = [
        ...(previous.diceFormats ?? []),
        ...shiftFormats({ text: block.diceResult, inlineFormats: block.diceFormats },
          previous.diceResult ? previous.diceResult.length + 1 : 0),
      ];
      result[targetIdx] = {
        ...previous,
        ...(diceFormats.length ? { diceFormats } : {}),
        ...(previous.inlineFormats || block.inlineFormats
          ? {
              inlineFormats: [
                ...(previous.inlineFormats ?? []),
                ...shiftFormats(block, previous.text.length + separator.length),
              ],
            }
          : {}),
        text: previous.text + separator + block.text,
        diceResult: [previous.diceResult, block.diceResult].filter(Boolean).join('\n'),
      };
    } else {
      lastIndexByChannel.set(channelKey, result.length);
      result.push({ ...block });
    }
  }
  return result;
}
