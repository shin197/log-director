import type { Block, Scene, Section } from './core.ts';

export type SceneRange = {
  scene: Scene;
  startIndex: number;
  endIndex: number;
  count: number;
  blockIds: Set<string>;
};

export type SectionRange = {
  section: Section;
  scene: Scene;
  startIndex: number;
  endIndex: number;
  count: number;
  blockIds: Set<string>;
};

export type SelectionSectionCheck =
  | {
      ok: true;
      scene: Scene;
      startMessageId: string;
      endMessageId: string;
      startIndex: number;
      endIndex: number;
      count: number;
    }
  | {
      ok: false;
      reason: string;
    };

/**
 * Normalizes scenes: keeps only scenes whose messageId exists in blocks,
 * enforces at most one scene per messageId, and orders scenes by block order.
 */
export function normalizeScenes(scenes: Scene[] | undefined, blocks: Block[]): Scene[] {
  if (!scenes?.length || !blocks.length) return [];
  const blockIndex = new Map<string, number>();
  blocks.forEach((b, i) => blockIndex.set(b.id, i));

  const seenMessages = new Set<string>();
  const valid: { scene: Scene; index: number }[] = [];

  for (const s of scenes) {
    if (!s || typeof s.id !== 'string' || typeof s.messageId !== 'string') continue;
    const idx = blockIndex.get(s.messageId);
    if (idx === undefined || seenMessages.has(s.messageId)) continue;
    seenMessages.add(s.messageId);
    valid.push({
      scene: {
        id: s.id,
        name: typeof s.name === 'string' ? s.name : '장면',
        messageId: s.messageId,
      },
      index: idx,
    });
  }

  valid.sort((a, b) => a.index - b.index);
  return valid.map((v) => v.scene);
}

/**
 * Computes the message range for each scene: from its bookmarked message
 * up to the message right before the next scene's bookmarked message (or end of log).
 */
export function computeSceneRanges(
  scenes: Scene[] | undefined,
  blocks: Block[],
): SceneRange[] {
  const ordered = normalizeScenes(scenes, blocks);
  if (!ordered.length) return [];

  const blockIndex = new Map<string, number>();
  blocks.forEach((b, i) => blockIndex.set(b.id, i));

  const starts = ordered.map((scene) => ({
    scene,
    startIndex: blockIndex.get(scene.messageId)!,
  }));

  return starts.map(({ scene, startIndex }, i) => {
    const endIndex =
      i + 1 < starts.length ? starts[i + 1].startIndex - 1 : blocks.length - 1;
    const blockIds = new Set<string>();
    for (let j = startIndex; j <= endIndex; j++) {
      if (blocks[j]) blockIds.add(blocks[j].id);
    }
    return {
      scene,
      startIndex,
      endIndex,
      count: Math.max(0, endIndex - startIndex + 1),
      blockIds,
    };
  });
}

export function addSceneForMessage(
  scenes: Scene[] | undefined,
  blocks: Block[],
  messageId: string,
  customName?: string,
): { scenes: Scene[]; added: Scene | null; existing: Scene | null } {
  const ordered = normalizeScenes(scenes, blocks);
  const existing = ordered.find((s) => s.messageId === messageId) ?? null;
  if (existing) {
    return { scenes: ordered, added: null, existing };
  }
  if (!blocks.some((b) => b.id === messageId)) {
    return { scenes: ordered, added: null, existing: null };
  }
  let nextNum = ordered.length + 1;
  while (ordered.some((s) => s.name === `장면 ${nextNum}`)) {
    nextNum++;
  }
  const added: Scene = {
    id: crypto.randomUUID(),
    name: customName?.trim() || `장면 ${nextNum}`,
    messageId,
  };
  return {
    scenes: normalizeScenes([...ordered, added], blocks),
    added,
    existing: null,
  };
}

export function updateSceneName(
  scenes: Scene[] | undefined,
  blocks: Block[],
  sceneId: string,
  name: string,
): Scene[] {
  return normalizeScenes(scenes, blocks).map((s) =>
    s.id === sceneId ? { ...s, name } : s,
  );
}

export function removeScene(
  scenes: Scene[] | undefined,
  blocks: Block[],
  sceneId: string,
): Scene[] {
  return normalizeScenes(scenes, blocks).filter((s) => s.id !== sceneId);
}

export function findAdjacentScene(
  scenes: Scene[] | undefined,
  blocks: Block[],
  currentMessageId: string | null,
  direction: 1 | -1,
): Scene | null {
  const ranges = computeSceneRanges(scenes, blocks);
  if (!ranges.length) return null;

  const currentIndex = currentMessageId
    ? blocks.findIndex((b) => b.id === currentMessageId)
    : -1;

  if (currentIndex < 0) {
    return direction > 0 ? ranges[0].scene : ranges[ranges.length - 1].scene;
  }

  if (direction > 0) {
    const next = ranges.find((r) => r.startIndex > currentIndex);
    return next ? next.scene : ranges[ranges.length - 1].scene;
  } else {
    for (let i = ranges.length - 1; i >= 0; i--) {
      if (ranges[i].startIndex < currentIndex) {
        return ranges[i].scene;
      }
    }
    return ranges[0].scene;
  }
}

/**
 * Normalizes sections: keeps only valid non-overlapping sections that reside
 * completely within a single scene, ordered by block position.
 */
export function normalizeSections(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
): Section[] {
  if (!sections?.length || !scenes?.length || !blocks.length) return [];
  const sceneRanges = computeSceneRanges(scenes, blocks);
  if (!sceneRanges.length) return [];

  const blockIndex = new Map<string, number>();
  blocks.forEach((b, i) => blockIndex.set(b.id, i));

  const sceneByBlockId = new Map<string, SceneRange>();
  for (const r of sceneRanges) {
    for (const id of r.blockIds) {
      sceneByBlockId.set(id, r);
    }
  }

  const seenIds = new Set<string>();
  const candidates: { section: Section; startIndex: number; endIndex: number }[] = [];

  for (const s of sections) {
    if (
      !s ||
      typeof s.id !== 'string' ||
      !s.id ||
      typeof s.startMessageId !== 'string' ||
      typeof s.endMessageId !== 'string'
    ) {
      continue;
    }
    if (seenIds.has(s.id)) continue;
    const startIndex = blockIndex.get(s.startMessageId);
    const endIndex = blockIndex.get(s.endMessageId);
    if (startIndex === undefined || endIndex === undefined || startIndex > endIndex) {
      continue;
    }
    const startScene = sceneByBlockId.get(s.startMessageId);
    const endScene = sceneByBlockId.get(s.endMessageId);
    if (!startScene || !endScene || startScene.scene.id !== endScene.scene.id) {
      continue;
    }
    seenIds.add(s.id);
    candidates.push({
      section: {
        id: s.id,
        name: typeof s.name === 'string' ? s.name : '섹션',
        startMessageId: s.startMessageId,
        endMessageId: s.endMessageId,
        ...(s.collapsed === true ? { collapsed: true } : {}),
      },
      startIndex,
      endIndex,
    });
  }

  candidates.sort((a, b) => a.startIndex - b.startIndex || a.endIndex - b.endIndex);

  const accepted: Section[] = [];
  let lastEndIndex = -1;
  for (const item of candidates) {
    if (item.startIndex <= lastEndIndex) continue;
    accepted.push(item.section);
    lastEndIndex = item.endIndex;
  }
  return accepted;
}

/**
 * Reconciles sections after block deletions, splits, or scene edits:
 * contracts deleted endpoints to surviving inner messages and drops sections
 * that no longer belong cleanly to a single scene.
 */
export function reconcileSections(
  prevSections: Section[] | undefined,
  scenes: Scene[] | undefined,
  prevBlocks: Block[],
  nextBlocks: Block[],
  splitIdMap?: Map<string, string[]>,
): Section[] {
  if (!prevSections?.length || !scenes?.length || !nextBlocks.length) return [];

  const prevIndex = new Map<string, number>();
  prevBlocks.forEach((b, i) => prevIndex.set(b.id, i));
  const nextIds = new Set(nextBlocks.map((b) => b.id));

  const adjusted: Section[] = [];
  for (const rawSection of prevSections) {
    if (!rawSection) continue;
    let sec = rawSection;
    if (splitIdMap?.size) {
      const splitEndParts = splitIdMap.get(sec.endMessageId);
      if (splitEndParts && splitEndParts.length > 1) {
        sec = { ...sec, endMessageId: splitEndParts[splitEndParts.length - 1] };
      }
    }

    if (nextIds.has(sec.startMessageId) && nextIds.has(sec.endMessageId)) {
      adjusted.push(sec);
      continue;
    }

    const oldStart = prevIndex.get(sec.startMessageId);
    const oldEnd = prevIndex.get(sec.endMessageId);
    if (oldStart === undefined || oldEnd === undefined || oldStart > oldEnd) {
      continue;
    }

    let firstSurviving: string | null = null;
    let lastSurviving: string | null = null;
    for (let i = oldStart; i <= oldEnd; i++) {
      const id = prevBlocks[i]?.id;
      if (!id || !nextIds.has(id)) continue;
      if (!firstSurviving) firstSurviving = id;
      lastSurviving = id;
    }
    if (firstSurviving && lastSurviving) {
      adjusted.push({
        ...sec,
        startMessageId: firstSurviving,
        endMessageId: lastSurviving,
      });
    }
  }

  return normalizeSections(adjusted, scenes, nextBlocks);
}

export function computeSectionRanges(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
): SectionRange[] {
  const ordered = normalizeSections(sections, scenes, blocks);
  if (!ordered.length) return [];

  const sceneRanges = computeSceneRanges(scenes, blocks);
  const blockIndex = new Map<string, number>();
  blocks.forEach((b, i) => blockIndex.set(b.id, i));

  const sceneByBlockId = new Map<string, Scene>();
  for (const r of sceneRanges) {
    for (const id of r.blockIds) {
      sceneByBlockId.set(id, r.scene);
    }
  }

  const ranges: SectionRange[] = [];
  for (const section of ordered) {
    const startIndex = blockIndex.get(section.startMessageId);
    const endIndex = blockIndex.get(section.endMessageId);
    const scene = sceneByBlockId.get(section.startMessageId);
    if (startIndex === undefined || endIndex === undefined || !scene) continue;
    const blockIds = new Set<string>();
    for (let i = startIndex; i <= endIndex; i++) {
      if (blocks[i]) blockIds.add(blocks[i].id);
    }
    ranges.push({
      section,
      scene,
      startIndex,
      endIndex,
      count: Math.max(0, endIndex - startIndex + 1),
      blockIds,
    });
  }
  return ranges;
}

export function validateSectionFromSelection(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
  visibleBlocks: Block[],
  selectedIds: Set<string>,
): SelectionSectionCheck {
  if (selectedIds.size === 0) {
    return { ok: false, reason: '섹션으로 묶을 연속된 메시지를 먼저 선택하세요.' };
  }

  const visibleSelectedIndices: number[] = [];
  for (let i = 0; i < visibleBlocks.length; i++) {
    if (selectedIds.has(visibleBlocks[i].id)) {
      visibleSelectedIndices.push(i);
    }
  }
  if (visibleSelectedIndices.length !== selectedIds.size) {
    return {
      ok: false,
      reason: '현재 화면에 표시되지 않는 선택 메시지가 포함되어 있습니다.',
    };
  }

  const vStart = visibleSelectedIndices[0];
  const vEnd = visibleSelectedIndices[visibleSelectedIndices.length - 1];
  if (vEnd - vStart + 1 !== visibleSelectedIndices.length) {
    return { ok: false, reason: '연속된 메시지를 선택해야 섹션을 만들 수 있습니다.' };
  }

  const startMessageId = visibleBlocks[vStart]?.id;
  const endMessageId = visibleBlocks[vEnd]?.id;
  if (!startMessageId || !endMessageId) {
    return { ok: false, reason: '선택한 메시지를 찾을 수 없습니다.' };
  }

  const blockIndex = new Map<string, number>();
  blocks.forEach((b, i) => blockIndex.set(b.id, i));
  const startIndex = blockIndex.get(startMessageId);
  const endIndex = blockIndex.get(endMessageId);
  if (startIndex === undefined || endIndex === undefined || startIndex > endIndex) {
    return { ok: false, reason: '선택한 메시지 구간이 올바르지 않습니다.' };
  }

  const sceneRanges = computeSceneRanges(scenes, blocks);
  if (!sceneRanges.length) {
    return {
      ok: false,
      reason: '등록된 장면이 없습니다. 먼저 ★ 버튼으로 장면을 등록하세요.',
    };
  }

  const startScene = sceneRanges.find(
    (r) => startIndex >= r.startIndex && startIndex <= r.endIndex,
  );
  const endScene = sceneRanges.find(
    (r) => endIndex >= r.startIndex && endIndex <= r.endIndex,
  );
  if (!startScene || !endScene) {
    return { ok: false, reason: '장면이 시작된 구간 안에서만 섹션을 만들 수 있습니다.' };
  }
  if (startScene.scene.id !== endScene.scene.id) {
    return {
      ok: false,
      reason: '서로 다른 장면에 걸친 메시지는 섹션으로 묶을 수 없습니다.',
    };
  }

  const sectionRanges = computeSectionRanges(sections, scenes, blocks);
  const overlap = sectionRanges.find(
    (r) => r.startIndex <= endIndex && startIndex <= r.endIndex,
  );
  if (overlap) {
    return {
      ok: false,
      reason: `이미 등록된 ‘${overlap.section.name || '섹션'}’ 섹션과 구간이 겹칩니다.`,
    };
  }

  return {
    ok: true,
    scene: startScene.scene,
    startMessageId,
    endMessageId,
    startIndex,
    endIndex,
    count: endIndex - startIndex + 1,
  };
}

export function addSectionFromSelection(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
  visibleBlocks: Block[],
  selectedIds: Set<string>,
  customName?: string,
): { sections: Section[]; added: Section | null; reason: string | null } {
  const existing = normalizeSections(sections, scenes, blocks);
  const check = validateSectionFromSelection(
    existing,
    scenes,
    blocks,
    visibleBlocks,
    selectedIds,
  );
  if (!check.ok) {
    return { sections: existing, added: null, reason: check.reason };
  }

  let nextNum = existing.length + 1;
  while (existing.some((s) => s.name === `섹션 ${nextNum}`)) {
    nextNum++;
  }
  const added: Section = {
    id: crypto.randomUUID(),
    name: customName?.trim() || `섹션 ${nextNum}`,
    startMessageId: check.startMessageId,
    endMessageId: check.endMessageId,
  };
  return {
    sections: normalizeSections([...existing, added], scenes, blocks),
    added,
    reason: null,
  };
}

export function updateSectionName(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
  sectionId: string,
  name: string,
): Section[] {
  return normalizeSections(sections, scenes, blocks).map((s) =>
    s.id === sectionId ? { ...s, name } : s,
  );
}

export function removeSection(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
  sectionId: string,
): Section[] {
  return normalizeSections(sections, scenes, blocks).filter((s) => s.id !== sectionId);
}

export function setSectionCollapsed(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
  sectionId: string,
  collapsed: boolean,
): Section[] {
  return normalizeSections(sections, scenes, blocks).map((s) => {
    if (s.id !== sectionId) return s;
    if (collapsed) return { ...s, collapsed: true };
    const { collapsed: _c, ...rest } = s;
    return rest;
  });
}

export function toggleSectionCollapsed(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
  sectionId: string,
): Section[] {
  const ordered = normalizeSections(sections, scenes, blocks);
  const target = ordered.find((s) => s.id === sectionId);
  if (!target) return ordered;
  return setSectionCollapsed(ordered, scenes, blocks, sectionId, !target.collapsed);
}

/**
 * Moves a section's start or end boundary to `newBoundaryMessageId`.
 * Validates single-scene containment, start <= end ordering, and non-overlap
 * with other sections. Returns an error message without mutating on failure.
 */
export function moveSectionBoundary(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
  sectionId: string,
  edge: 'start' | 'end',
  newBoundaryMessageId: string | null,
): { sections: Section[]; updated: Section | null; error: string | null } {
  const ordered = normalizeSections(sections, scenes, blocks);
  const currentRanges = computeSectionRanges(ordered, scenes, blocks);
  const currentRange = currentRanges.find((r) => r.section.id === sectionId);
  if (!currentRange) {
    return { sections: ordered, updated: null, error: '대상 섹션을 찾을 수 없습니다.' };
  }

  if (!newBoundaryMessageId) {
    return {
      sections: ordered,
      updated: null,
      error:
        edge === 'start'
          ? '섹션의 시작 위치는 끝 위치보다 뒤에 올 수 없습니다.'
          : '섹션의 끝 위치는 시작 위치보다 앞에 올 수 없습니다.',
    };
  }

  const blockIndex = new Map<string, number>();
  blocks.forEach((b, i) => blockIndex.set(b.id, i));
  const targetIdx = blockIndex.get(newBoundaryMessageId);
  if (targetIdx === undefined) {
    return { sections: ordered, updated: null, error: '이동할 위치의 메시지를 찾을 수 없습니다.' };
  }

  const nextStartId =
    edge === 'start' ? newBoundaryMessageId : currentRange.section.startMessageId;
  const nextEndId =
    edge === 'end' ? newBoundaryMessageId : currentRange.section.endMessageId;
  const nextStartIdx = blockIndex.get(nextStartId)!;
  const nextEndIdx = blockIndex.get(nextEndId)!;

  if (nextStartIdx > nextEndIdx) {
    return {
      sections: ordered,
      updated: null,
      error:
        edge === 'start'
          ? '섹션의 시작 위치가 끝 위치를 넘어갈 수 없습니다.'
          : '섹션의 끝 위치가 시작 위치보다 앞으로 갈 수 없습니다.',
    };
  }

  const sceneRanges = computeSceneRanges(scenes, blocks);
  const parentSceneRange = sceneRanges.find(
    (r) => r.scene.id === currentRange.scene.id,
  );
  if (
    !parentSceneRange ||
    nextStartIdx < parentSceneRange.startIndex ||
    nextEndIdx > parentSceneRange.endIndex
  ) {
    return {
      sections: ordered,
      updated: null,
      error: `섹션 범위는 소속된 ‘${currentRange.scene.name || '장면'}’ 장면을 벗어날 수 없습니다.`,
    };
  }

  const overlap = currentRanges.find(
    (r) =>
      r.section.id !== sectionId &&
      r.startIndex <= nextEndIdx &&
      nextStartIdx <= r.endIndex,
  );
  if (overlap) {
    return {
      sections: ordered,
      updated: null,
      error: `‘${overlap.section.name || '섹션'}’ 섹션과 구간이 겹칩니다.`,
    };
  }

  const updated: Section = {
    ...currentRange.section,
    startMessageId: nextStartId,
    endMessageId: nextEndId,
  };
  const nextSections = normalizeSections(
    ordered.map((s) => (s.id === sectionId ? updated : s)),
    scenes,
    blocks,
  );
  return { sections: nextSections, updated, error: null };
}

export type CollapsedSectionSummary = {
  section: Section;
  sectionRange: SectionRange;
  anchorBlockId: string;
  endBlockId: string;
  memberIds: Set<string>;
  filteredCount: number;
  totalCount: number;
};

export type SectionHandleInfo = {
  section: Section;
  sectionRange: SectionRange;
  showStartHandle: boolean;
  showEndHandle: boolean;
};

/**
 * Builds the visible timeline block list taking collapsed sections into account.
 * When `forceExpandAll` is true (e.g. during active search), no sections are collapsed.
 */
export function buildVisibleTimelineWithCollapsedSections(
  filteredBlocks: Block[],
  sectionRanges: SectionRange[],
  forceExpandAll = false,
): {
  visibleBlocks: Block[];
  collapsedSummaryByBlockId: Map<string, CollapsedSectionSummary>;
  sectionHandleByBlockId: Map<string, SectionHandleInfo>;
} {
  const collapsedSummaryByBlockId = new Map<string, CollapsedSectionSummary>();
  const sectionHandleByBlockId = new Map<string, SectionHandleInfo>();

  if (!filteredBlocks.length || !sectionRanges.length) {
    return {
      visibleBlocks: filteredBlocks,
      collapsedSummaryByBlockId,
      sectionHandleByBlockId,
    };
  }

  const rangeByBlockId = new Map<string, SectionRange>();
  for (const sr of sectionRanges) {
    for (const id of sr.blockIds) {
      rangeByBlockId.set(id, sr);
    }
  }

  const filteredIdsBySection = new Map<string, string[]>();
  for (const b of filteredBlocks) {
    const sr = rangeByBlockId.get(b.id);
    if (!sr) continue;
    const list = filteredIdsBySection.get(sr.section.id);
    if (list) list.push(b.id);
    else filteredIdsBySection.set(sr.section.id, [b.id]);
  }

  const hiddenIds = new Set<string>();
  for (const sr of sectionRanges) {
    const fIds = filteredIdsBySection.get(sr.section.id);
    if (!fIds || !fIds.length) continue;
    const firstId = fIds[0];
    const lastId = fIds[fIds.length - 1];
    const isCollapsed = Boolean(sr.section.collapsed) && !forceExpandAll;

    if (isCollapsed) {
      for (let i = 1; i < fIds.length; i++) {
        hiddenIds.add(fIds[i]);
      }
      collapsedSummaryByBlockId.set(firstId, {
        section: sr.section,
        sectionRange: sr,
        anchorBlockId: firstId,
        endBlockId: sr.section.endMessageId,
        memberIds: new Set(fIds),
        filteredCount: fIds.length,
        totalCount: sr.count,
      });
    } else {
      sectionHandleByBlockId.set(firstId, {
        section: sr.section,
        sectionRange: sr,
        showStartHandle: true,
        showEndHandle: firstId === lastId,
      });
      if (lastId !== firstId) {
        sectionHandleByBlockId.set(lastId, {
          section: sr.section,
          sectionRange: sr,
          showStartHandle: false,
          showEndHandle: true,
        });
      }
    }
  }

  const visibleBlocks = hiddenIds.size
    ? filteredBlocks.filter((b) => !hiddenIds.has(b.id))
    : filteredBlocks;

  return {
    visibleBlocks,
    collapsedSummaryByBlockId,
    sectionHandleByBlockId,
  };
}

/**
 * Synchronizes selection when collapsed section summary cards are selected or deselected,
 * ensuring all member messages inside a selected collapsed section are selected/deselected together.
 */
export function syncSelectionWithCollapsedSections(
  nextSelected: Set<string>,
  prevSelected: Set<string>,
  collapsedSummaryByBlockId: Map<string, { memberIds: Set<string> }>,
): Set<string> {
  if (!collapsedSummaryByBlockId.size) return nextSelected;
  const synced = new Set(nextSelected);
  for (const [anchorId, info] of collapsedSummaryByBlockId.entries()) {
    if (synced.has(anchorId)) {
      for (const id of info.memberIds) synced.add(id);
    } else if (prevSelected.has(anchorId)) {
      for (const id of info.memberIds) synced.delete(id);
    }
  }
  return synced;
}

/**
 * Applies Ctrl+Click (toggle add/remove all) or Shift+Click (replace selection)
 * for all messages belonging to a Scene or Section card.
 */
export function applyGroupCardSelection(
  currentSelected: Set<string>,
  groupIds: Iterable<string>,
  mode: 'toggle' | 'replace',
): { selected: Set<string>; action: 'added' | 'removed' | 'replaced'; count: number } {
  const targetList = [...groupIds];
  if (mode === 'replace') {
    return {
      selected: new Set(targetList),
      action: 'replaced',
      count: targetList.length,
    };
  }
  const allSelected =
    targetList.length > 0 && targetList.every((id) => currentSelected.has(id));
  const next = new Set(currentSelected);
  if (allSelected) {
    for (const id of targetList) next.delete(id);
    return { selected: next, action: 'removed', count: targetList.length };
  }
  for (const id of targetList) next.add(id);
  return { selected: next, action: 'added', count: targetList.length };
}

/**
 * Returns the existing section that would be split across two scenes if a new
 * scene bookmark were created at `messageId`, or null if no split occurs.
 */
export function findSectionSplitByNewScene(
  sections: Section[] | undefined,
  scenes: Scene[] | undefined,
  blocks: Block[],
  messageId: string,
): Section | null {
  const idx = blocks.findIndex((b) => b.id === messageId);
  if (idx < 0) return null;
  const ranges = computeSectionRanges(sections, scenes, blocks);
  const hit = ranges.find((r) => r.startIndex < idx && idx <= r.endIndex);
  return hit ? hit.section : null;
}
