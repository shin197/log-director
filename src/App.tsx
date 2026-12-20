import {
  compileUserRegex,
  hasReplaceMatch,
  inlineCss,
  motionCss,
} from './inline';
import {
  navigateMessages,
  moveSelectedMessages,
  visibleMessageOffset,
  type NavigationKey,
} from './keyboardNavigation';
import { Composer, type EyedropPayload } from './Composer';
import { OperationDialog, type Operation } from './OperationDialog';
import {
  insertClonedBlocks,
  splitBlock,
  mergeConsecutive,
  resolveMergeSeparator,
} from './logOperations';
import { useVirtualScroll } from './useVirtualScroll';
import { ToastHost, notifyError, AppErrorBoundary } from './Toast';
import { ImageLoupeOverlay } from './ImageLoupeOverlay';
import { CharacterPanel, SettingsPanel } from './ProjectPanels';
import { StylePanel } from './StylePanel';
import { createStyleResolver, defaultGlobalStyle } from './styles';
import { ExportDialog } from './ExportDialog';
import { ImportDialog } from './ImportDialog';
import { createImportedLogItem, type ImportedLogItem } from './importManager';
import { internProjectImages } from './imagePool';
import { defaultDisplay } from './presentation';
import { EMPTY_IMAGE_POOL, ImagePoolContext } from './ImagePoolContext';
import { selectMessage, type SelectionAnchor, type SelectionKeys } from './selection';
import { MessageBlock } from './MessageBlock';
import { compileQuery, moveBlocks, sanitizeLiveQuery } from './query';
import {
  CHANNEL_FILTER_ALL,
  CHANNEL_FILTER_NONE,
  collectChannels,
  filterBlocksByChannel,
} from './channels';
import {
  addSceneForMessage,
  addSectionFromSelection,
  applyGroupCardSelection,
  buildVisibleTimelineWithCollapsedSections,
  computeSceneRanges,
  computeSectionRanges,
  findAdjacentScene,
  findSectionSplitByNewScene,
  moveSectionBoundary,
  normalizeScenes,
  normalizeSections,
  reconcileSections,
  removeScene,
  removeSection,
  setSectionCollapsed,
  syncSelectionWithCollapsedSections,
  toggleSectionCollapsed,
  updateSceneName,
  updateSectionName,
  validateSectionFromSelection,
} from './scenes';
import { SceneSidebar, type SidebarSelectKeys } from './SceneSidebar';
import { TimelineScrollbarOverlay } from './TimelineScrollbarOverlay';
import { estimateBlockHeight } from './scrollbarOverview';
import { SYSTEM_CHARACTER_ID, SYSTEM_LABEL } from './systemCharacter';
import {
  createSlotFromBlock,
  getQuickSlotNumber,
  resolveQuickSlotForComposer,
  setQuickCharacterSlot,
} from './quickSlots';
import { SearchBar } from './SearchBar';
import { getNodeSummaryLabel, getNodeTypeLabel, isSpecialNode } from './nodes';
import { RestoreDialog } from './RestoreDialog';
import { HelpSheet, type HelpContext } from './HelpSheet';
import {
  isMeaningfulProject,
  loadAutosave,
  loadAutosaveFileHandle,
  saveAutosave,
  saveAutosaveFileHandle,
  type AutosavePayload,
} from './storage';
import {
  isProjectJsonText,
  openFileWithFileSystem,
  saveProjectWithFileSystem,
  serializeProjectForSave,
  suggestProjectFilename,
  type FileSystemFileHandleLike,
} from './fileSystemAccess';
import {
  applyBulkEditToProject,
  applyBulkPatch,
  createBulkEditState,
  getBulkFaceCharacter,
  pickRepresentativeId,
  type BulkEditState,
} from './bulkEdit';
import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import {
  PROJECT_FORMAT,
  blank,
  parse,
  replaceBlocks,
  saveEditedBlock,
  type Project,
  type Block,
  type Scene,
  type Section,
  type QuickCharacterSlot,
} from './core';
import './style.css';
import './workspace-layout.css';

function App() {
  const [tab, setTab] = useState('로그');
  const [charBarOpen, setCharBarOpen] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [p, setP] = useState<Project>(blank);
  const [past, setPast] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const [selected, setSelectedRaw] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [searchActive, setSearchActive] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState('');
  const jumpInputRef = useRef<HTMLInputElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [find, setFind] = useState('');
  const [to, setTo] = useState('');
  const [replaceRegex, setReplaceRegex] = useState(false);
  const [notice, setNotice] = useState(
    '로그를 열거나 하단 입력창에서 메시지를 추가하세요.',
  );
  const [importOpen, setImportOpen] = useState(false);
  const [initialImportItems, setInitialImportItems] = useState<ImportedLogItem[]>([]);
  const multiImportInputRef = useRef<HTMLInputElement>(null);
  const cursorId = useRef<string | null>(null);
  // Keep the resume position separate from the target of edit and bookmark commands.
  const resumeId = useRef<string | null>(null);
  const selectionAnchor = useRef<SelectionAnchor>(null);

  const setSelected = (value: Set<string>) => {
    resumeId.current = null;
    selectionAnchor.current = null;
    const synced = syncSelectionWithCollapsedSections(
      value,
      selected,
      collapsedSummaryRef.current,
    );
    cursorId.current = [...synced].at(-1) ?? null;
    setSelectedRaw(synced);
  };

  function deselectMessages() {
    resumeId.current = cursorId.current ?? resumeId.current;
    cursorId.current = null;
    selectionAnchor.current = null;
    setSelectedRaw(new Set());
  }

  const [operation, setOperation] = useState<Operation | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [bulkEdit, setBulkEdit] = useState<BulkEditState | null>(null);
  const [bulkReplaceOpen, setBulkReplaceOpen] = useState(false);
  const [cutIds, setCutIds] = useState<Set<string> | null>(null);
  const [copyState, setCopyState] = useState<{ ids: Set<string>; blocks: Block[] } | null>(
    null,
  );
  const [pasteTarget, setPasteTarget] = useState<{ id: string; after: boolean } | null>(
    null,
  );
  const isTransferMode = Boolean(cutIds || copyState);
  const [eyedrop, setEyedrop] = useState<EyedropPayload | null>(null);
  const [composerFocusRequest, setComposerFocusRequest] = useState(0);
  const [channelFilter, setChannelFilter] = useState<string>(CHANNEL_FILTER_ALL);
  const [externalComposerChannel, setExternalComposerChannel] = useState<{
    channel: string;
    key: number;
  } | null>(null);
  const [sceneBarOpen, setSceneBarOpen] = useState(true);
  const [focusSceneId, setFocusSceneId] = useState<string | null>(null);
  const [focusSectionId, setFocusSectionId] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<AutosavePayload | null>(null);
  const [pendingRestoreHandle, setPendingRestoreHandle] =
    useState<FileSystemFileHandleLike | null>(null);
  const [fileHandle, setFileHandle] = useState<FileSystemFileHandleLike | null>(null);
  const [savedProject, setSavedProject] = useState<Project | null>(p);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const saveMenuWrapRef = useRef<HTMLDivElement>(null);
  const openFileInputRef = useRef<HTMLInputElement>(null);
  const isSavingRef = useRef(false);
  const pRef = useRef(p);
  pRef.current = p;

  const isDirty = savedProject ? p !== savedProject : isMeaningfulProject(p);

  function updateLinkedHandle(nextHandle: FileSystemFileHandleLike | null) {
    setFileHandle(nextHandle);
    void saveAutosaveFileHandle(nextHandle);
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadAutosave(), loadAutosaveFileHandle()]).then(
      ([loaded, loadedHandle]) => {
        if (cancelled || !loaded) return;
        if (isMeaningfulProject(pRef.current)) return;
        setPendingRestore(loaded);
        setPendingRestoreHandle(loadedHandle);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // 프로젝트 변경 시 디바운스 자동 보관 (IndexedDB)
  useEffect(() => {
    if (!isMeaningfulProject(p)) return;
    const timer = setTimeout(() => {
      void saveAutosave(p);
    }, 800);
    return () => clearTimeout(timer);
  }, [p]);

  function handleConfirmRestore() {
    if (!pendingRestore) return;
    setP(pendingRestore.project);
    setPast([]);
    setFuture([]);
    resetInteraction();
    setQuery('');
    setSearchActive(false);
    updateLinkedHandle(pendingRestoreHandle);
    setSavedProject(null);
    setNotice(
      pendingRestoreHandle
        ? `이전 작업을 복원했습니다. ('${pendingRestoreHandle.name}' 연결됨 — Ctrl+S로 덮어쓸 수 있습니다)`
        : '이전 작업을 복원했습니다.',
    );
    setPendingRestore(null);
    setPendingRestoreHandle(null);
  }

  function handleCancelRestore() {
    setPendingRestore(null);
    setPendingRestoreHandle(null);
    void saveAutosaveFileHandle(null);
  }

  const commit = (next: Project) => {
    const normalizedScenes = next.scenes
      ? normalizeScenes(next.scenes, next.blocks)
      : undefined;
    const normalizedSections =
      next.sections !== undefined
        ? next.sections === p.sections
          ? reconcileSections(next.sections, normalizedScenes, p.blocks, next.blocks)
          : normalizeSections(next.sections, normalizedScenes, next.blocks)
        : undefined;
    const withScenes: Project = {
      ...next,
      ...(normalizedScenes !== undefined ? { scenes: normalizedScenes } : {}),
      ...(normalizedSections !== undefined ? { sections: normalizedSections } : {}),
    };
    const normalized = internProjectImages(withScenes);
    const maxUndoSteps = Math.max(
      1,
      normalized.display?.maxUndoSteps ?? defaultDisplay.maxUndoSteps ?? 100,
    );
    setPast((x) => [...x, p].slice(-maxUndoSteps));
    setFuture([]);
    setP(normalized);
  };

  let queryError = '';
  let predicate: (b: Block) => boolean = () => false;
  try {
    predicate = compileQuery(
      searchActive ? sanitizeLiveQuery(query) : '',
      p.characters ?? [],
      p.scenes ?? [],
      p.blocks,
      p.styles?.cards,
    );
  } catch (error) {
    queryError = String(error);
  }
  useEffect(() => {
    if (queryError) notifyError(queryError);
  }, [queryError]);

  const searchMatchPredicate = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return null;
    try {
      return compileQuery(
        sanitizeLiveQuery(trimmed),
        p.characters ?? [],
        p.scenes ?? [],
        p.blocks,
        p.styles?.cards,
      );
    } catch {
      return null;
    }
  }, [query, p.characters, p.scenes, p.blocks, p.styles?.cards]);

  const applyStylesInEditor = Boolean(p.display?.applyStylesInEditor);
  const editorGlobalStyle = useMemo(
    () => (applyStylesInEditor ? (p.styles?.global ?? defaultGlobalStyle()) : null),
    [applyStylesInEditor, p.styles?.global],
  );
  const editorStyleResolver = useMemo(() => {
    if (!applyStylesInEditor) return null;
    const effectiveStyles = p.styles ?? {
      global: defaultGlobalStyle(),
      cards: [],
    };
    return createStyleResolver(effectiveStyles, p.characters ?? [], p.scenes ?? [], p.blocks);
  }, [applyStylesInEditor, p.styles, p.characters, p.scenes, p.blocks]);

  const channelScopedBlocks = useMemo(
    () => filterBlocksByChannel(p.blocks, channelFilter),
    [p.blocks, channelFilter],
  );
  useEffect(() => {
    if (channelFilter === CHANNEL_FILTER_ALL) return;
    if (channelScopedBlocks.length === 0) {
      setChannelFilter(CHANNEL_FILTER_ALL);
    }
  }, [channelFilter, channelScopedBlocks.length]);

  const filteredBlocks = channelScopedBlocks.filter(predicate);
  const sectionRanges = useMemo(
    () => computeSectionRanges(p.sections, p.scenes, p.blocks),
    [p.sections, p.scenes, p.blocks],
  );
  const isSearchAutoExpanding = searchActive && Boolean(query.trim());
  const {
    visibleBlocks: visible,
    collapsedSummaryByBlockId,
    sectionHandleByBlockId,
  } = useMemo(
    () =>
      buildVisibleTimelineWithCollapsedSections(
        filteredBlocks,
        sectionRanges,
        isSearchAutoExpanding,
      ),
    [filteredBlocks, sectionRanges, isSearchAutoExpanding],
  );
  const collapsedSummaryRef = useRef(collapsedSummaryByBlockId);
  collapsedSummaryRef.current = collapsedSummaryByBlockId;
  const useRelativeLineNumbers =
    channelFilter !== CHANNEL_FILTER_ALL &&
    Boolean(p.display?.channelRelativeLineNumbers);
  const lineNumberBaseBlocks = useRelativeLineNumbers ? channelScopedBlocks : p.blocks;
  const lineNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < lineNumberBaseBlocks.length; i++) {
      map.set(lineNumberBaseBlocks[i].id, i + 1);
    }
    return map;
  }, [lineNumberBaseBlocks]);

  const parsedJumpNum = useMemo(() => {
    const raw = jumpValue.trim().replace(/^[#:]/, '');
    if (!raw) return null;
    const n = parseInt(raw, 10);
    return !isNaN(n) && n >= 1 && n <= lineNumberBaseBlocks.length ? n : null;
  }, [jumpValue, lineNumberBaseBlocks.length]);

  const parsedJumpTarget =
    parsedJumpNum !== null ? lineNumberBaseBlocks[parsedJumpNum - 1] : null;

  useEffect(() => {
    if (!jumpOpen) return;
    if (selected.size === 1) {
      const id = Array.from(selected)[0];
      const line = lineNumberMap.get(id);
      if (line) setJumpValue(String(line));
      else setJumpValue('');
    } else {
      setJumpValue('');
    }
    requestAnimationFrame(() => {
      jumpInputRef.current?.focus();
      jumpInputRef.current?.select();
    });
  }, [jumpOpen]);

  const virtualBuffer = p.display?.virtualBuffer ?? 25;
  const showScrollbarOverlay = p.display?.showScrollbarOverlay ?? true;

  const estimateTimelineHeight = useMemo(
    () => (b: Block) => {
      if (collapsedSummaryByBlockId.has(b.id)) return 46;
      const handle = sectionHandleByBlockId.get(b.id);
      const extra =
        (handle?.showStartHandle ? 28 : 0) + (handle?.showEndHandle ? 24 : 0);
      return estimateBlockHeight(b) + extra;
    },
    [collapsedSummaryByBlockId, sectionHandleByBlockId],
  );

  const {
    scrollerRef,
    startIndex,
    endIndex,
    offsetTop,
    offsetBottom,
    totalHeight,
    positions,
    scrollTop,
    viewportHeight,
    measureElement,
    scrollToIndex,
  } = useVirtualScroll({
    items: visible,
    getItemKey: (b) => b.id,
    estimateHeight: estimateTimelineHeight,
    overscan: virtualBuffer,
    enabled: true,
  });

  const selectedCount = bulkEdit ? bulkEdit.selectedIds.size : selected.size;
  const hasSelectedCollapsedSection = useMemo(
    () => [...collapsedSummaryByBlockId.keys()].some((id) => selected.has(id)),
    [collapsedSummaryByBlockId, selected],
  );
  const canStartBulkEdit = selectedCount >= 2 || hasSelectedCollapsedSection;
  const pendingFocus = useRef<{
    id: string;
    direction: number;
    center?: boolean;
    top?: boolean;
    viewportOffset?: number;
  } | null>(null);

  function disableSearch() {
    setQuery('');
    setSearchActive(false);
    selectionAnchor.current = null;
    scrollerRef.current?.scrollTo({ top: 0 });
    searchInput.current?.blur();
  }

  function toggleSearch() {
    if (searchActive) {
      setSearchActive(false);
      selectionAnchor.current = null;
      searchInput.current?.blur();
    } else {
      setSearchActive(true);
      searchInput.current?.focus();
      searchInput.current?.select();
    }
  }

  function runOperation(op: Operation, settings = p.display ?? defaultDisplay, cursor?: number) {
    if (op.kind === 'merge') {
      const blocks = mergeConsecutive(p.blocks, selected,
        resolveMergeSeparator(settings.mergeSeparator),
        settings.mergeDifferentFaces, settings.mergeIgnoreOtherChannels);
      const count = p.blocks.length - blocks.length;
      if (!count) return setNotice('선택한 메시지 중 병합할 연속 메시지가 없습니다.');
      commit({ ...p, blocks });
      setSelected(new Set());
      setNotice(count + '개 블록을 병합했습니다.');
      return;
    }

    const splitIdMap = new Map<string, string[]>();
    const ids = new Set<string>();
    const blocks = p.blocks.flatMap(block => {
      if (op.draft ? block.id !== op.draft.id : !selected.has(block.id)) return [block];
      const parts = splitBlock(op.draft ?? block, cursor ?? settings.splitMode ?? 'newline');
      if (parts.length > 1) {
        splitIdMap.set(block.id, parts.map((part) => part.id));
      }
      for (const part of parts) ids.add(part.id);
      return parts;
    });
    if (blocks.length === p.blocks.length) {
      setNotice(cursor === undefined ? '분할 기준에 맞는 메시지가 없습니다.' : '본문 중간에 커서를 놓아 주세요.');
      return;
    }
    const nextSections = p.sections
      ? reconcileSections(p.sections, p.scenes, p.blocks, blocks, splitIdMap)
      : undefined;
    commit({
      ...p,
      blocks,
      ...(nextSections !== undefined ? { sections: nextSections } : {}),
    });
    setEditingId(null);
    setSelected(ids);
    setNotice('분할로 메시지 ' + (blocks.length - p.blocks.length) + '개를 추가했습니다.');
  }

  function requestOperation(op: Operation, options: boolean) {
    if (isTransferMode || bulkEdit) return;
    if (op.kind === 'merge' && selected.size < 2) return setNotice('병합할 메시지를 두 개 이상 선택하세요.');
    if (op.kind === 'split' && !op.draft && !selected.size) return setNotice('분할할 메시지를 선택하세요.');
    if (options) setOperation(op);
    else runOperation(op, p.display ?? defaultDisplay, op.kind === 'split' ? op.cursor : undefined);
  }

  function jumpToMessage(id: string) {
    const index = p.blocks.findIndex((b) => b.id === id);
    if (index < 0) return;
    const collapsedOwner = sectionRanges.find(
      (r) =>
        r.section.collapsed &&
        r.blockIds.has(id) &&
        id !== r.section.startMessageId,
    );
    if (collapsedOwner && !isTransferMode) {
      commit({
        ...p,
        sections: setSectionCollapsed(
          p.sections,
          p.scenes,
          p.blocks,
          collapsedOwner.section.id,
          false,
        ),
      });
    }
    setSearchActive(false);
    setEditingId(null);
    setBulkEdit(null);
    const targetId =
      collapsedOwner && isTransferMode ? collapsedOwner.section.startMessageId : id;
    setSelected(new Set([targetId]));
    if (isTransferMode) setPasteTarget({ id: targetId, after: true });
    pendingFocus.current = { id: targetId, direction: 1, center: true };
    const nextVis = buildVisibleTimelineWithCollapsedSections(
      channelScopedBlocks,
      collapsedOwner && !isTransferMode
        ? sectionRanges.map((r) =>
          r.section.id === collapsedOwner.section.id
            ? { ...r, section: { ...r.section, collapsed: undefined } }
            : r,
        )
        : sectionRanges,
      false,
    ).visibleBlocks;
    const visIdx = nextVis.findIndex((b) => b.id === targetId);
    scrollToIndex(visIdx >= 0 ? visIdx : index, 'center');
  }

  function jumpToLine(targetLine: number) {
    if (isNaN(targetLine) || targetLine < 1 || targetLine > lineNumberBaseBlocks.length) {
      setNotice(
        `1부터 ${lineNumberBaseBlocks.length} 사이의 유효한 메시지 번호를 입력하세요.`,
      );
      return;
    }
    const targetBlock = lineNumberBaseBlocks[targetLine - 1];
    if (!targetBlock) return;

    const collapsedOwner = sectionRanges.find(
      (r) =>
        r.section.collapsed &&
        r.blockIds.has(targetBlock.id) &&
        targetBlock.id !== r.section.startMessageId,
    );
    if (collapsedOwner && !isTransferMode) {
      commit({
        ...p,
        sections: setSectionCollapsed(
          p.sections,
          p.scenes,
          p.blocks,
          collapsedOwner.section.id,
          false,
        ),
      });
    }

    const visibleIndex = visible.findIndex((b) => b.id === targetBlock.id);
    if (visibleIndex < 0) {
      setSearchActive(false);
      setQuery('');
      setEditingId(null);
      setBulkEdit(null);
      setSelected(new Set([targetBlock.id]));
      if (isTransferMode) setPasteTarget({ id: targetBlock.id, after: true });
      pendingFocus.current = { id: targetBlock.id, direction: 1, center: true };
      const scopedIndex = channelScopedBlocks.findIndex((b) => b.id === targetBlock.id);
      if (scopedIndex < 0 && channelFilter !== CHANNEL_FILTER_ALL) {
        setChannelFilter(CHANNEL_FILTER_ALL);
        scrollToIndex(targetLine - 1, 'center');
        setNotice(`채널 및 검색 필터를 해제하고 #${targetLine} 메시지로 이동했습니다.`);
      } else {
        scrollToIndex(scopedIndex >= 0 ? scopedIndex : targetLine - 1, 'center');
        setNotice(
          collapsedOwner
            ? `접힌 섹션을 펼치고 #${targetLine} 메시지로 이동했습니다.`
            : `검색 필터를 해제하고 #${targetLine} 메시지로 이동했습니다.`,
        );
      }
    } else {
      setEditingId(null);
      setBulkEdit(null);
      setSelected(new Set([targetBlock.id]));
      if (isTransferMode) setPasteTarget({ id: targetBlock.id, after: true });
      pendingFocus.current = { id: targetBlock.id, direction: 1, center: true };
      scrollToIndex(visibleIndex, 'center');
      setNotice(`#${targetLine} 메시지로 이동했습니다.`);
    }
    setJumpOpen(false);
  }

  function jumpToScene(scene: Scene) {
    let targetIndex = visible.findIndex((b) => b.id === scene.messageId);
    if (targetIndex < 0) {
      const fullIndex = p.blocks.findIndex((b) => b.id === scene.messageId);
      if (fullIndex < 0) return;
      disableSearch();
      targetIndex = fullIndex;
    }
    setEditingId(null);
    setBulkEdit(null);
    setSelected(new Set([scene.messageId]));
    if (isTransferMode) setPasteTarget({ id: scene.messageId, after: true });
    pendingFocus.current = { id: scene.messageId, direction: 1, top: true };
    scrollToIndex(targetIndex, 'start');
    setNotice(`‘${scene.name || '장면'}’ 장면으로 이동했습니다.`);
  }

  function jumpToSection(section: Section) {
    let targetIndex = visible.findIndex((b) => b.id === section.startMessageId);
    if (targetIndex < 0) {
      const fullIndex = p.blocks.findIndex((b) => b.id === section.startMessageId);
      if (fullIndex < 0) return;
      if (
        channelFilter !== CHANNEL_FILTER_ALL &&
        !channelScopedBlocks.some((b) => b.id === section.startMessageId)
      ) {
        setChannelFilter(CHANNEL_FILTER_ALL);
      }
      disableSearch();
      targetIndex = fullIndex;
    }
    setEditingId(null);
    setBulkEdit(null);
    setSelected(new Set([section.startMessageId]));
    if (isTransferMode) setPasteTarget({ id: section.startMessageId, after: true });
    pendingFocus.current = { id: section.startMessageId, direction: 1, top: true };
    scrollToIndex(targetIndex, 'start');
    setNotice(`‘${section.name || '섹션'}’ 섹션으로 이동했습니다.`);
  }

  function bookmarkMessage(messageId: string) {
    if (isTransferMode || bulkEdit) return;
    setEditingId(null);
    const existing = normalizeScenes(p.scenes, p.blocks).find(
      (s) => s.messageId === messageId,
    );
    if (existing) {
      setSceneBarOpen(true);
      setEditingSectionId(null);
      setFocusSceneId(existing.id);
      setEditingSceneId(existing.id);
      setNotice(`‘${existing.name || '장면'}’ 장면 이름을 편집합니다.`);
      return;
    }

    const conflictSection = findSectionSplitByNewScene(
      p.sections,
      p.scenes,
      p.blocks,
      messageId,
    );
    if (conflictSection) {
      if (
        !confirm(
          `이 위치는 ‘${conflictSection.name || '섹션'}’ 섹션 내부입니다.\n새 장면을 만들면 해당 섹션이 삭제됩니다. 삭제하고 장면을 만들까요?`,
        )
      ) {
        return;
      }
    }

    const { scenes: nextScenes, added } = addSceneForMessage(
      p.scenes,
      p.blocks,
      messageId,
    );
    setSceneBarOpen(true);
    if (added) {
      const nextSections = conflictSection
        ? removeSection(p.sections, nextScenes, p.blocks, conflictSection.id)
        : p.sections;
      commit({
        ...p,
        scenes: nextScenes,
        ...(nextSections !== undefined ? { sections: nextSections } : {}),
      });
      setEditingSectionId(null);
      setFocusSceneId(added.id);
      setEditingSceneId(added.id);
      setNotice(
        conflictSection
          ? `‘${conflictSection.name || '섹션'}’ 섹션을 삭제하고 ‘${added.name}’ 장면을 등록했습니다.`
          : `‘${added.name}’ 장면을 등록했습니다. 우측 장면 바에서 이름을 수정하세요.`,
      );
    }
  }

  function resetInteraction() {
    setSelected(new Set());
    setEditingId(null);
    setEditingSceneId(null);
    setEditingSectionId(null);
    setBulkEdit(null);
    setBulkReplaceOpen(false);
    setCutIds(null);
    setCopyState(null);
    setPasteTarget(null);
    pendingFocus.current = null;
  }

  function eyedropBlock(b: Block) {
    if (isSpecialNode(b)) {
      setNotice('특수 노드는 화자 스포이트를 지원하지 않습니다.');
      return;
    }
    const isSystem = b.sourceType === 'system' || b.characterId === SYSTEM_CHARACTER_ID;
    const linked = b.characterId
      ? (p.characters ?? []).find((c) => c.id === b.characterId)
      : undefined;
    const speaker = isSystem ? SYSTEM_LABEL : (linked?.name ?? b.speaker ?? '');
    const characterId = isSystem ? SYSTEM_CHARACTER_ID : (b.characterId ?? null);
    const iconUrl = isSystem ? '' : (b.iconUrl ?? '');
    const channel = b.channel ?? '';
    const color = isSystem ? '' : (linked?.color ?? b.color ?? '');
    setEyedrop({
      speaker,
      characterId,
      iconUrl,
      channel,
      color,
      key: Date.now() + Math.random(),
    });
    setNotice(`‘${speaker || '캐릭터 없음'}’ 캐릭터 정보를 입력창에 가져왔습니다.`);
  }

  function saveQuickSlot(slotNumber: number, slot: QuickCharacterSlot) {
    if (!slot.speaker.trim()) {
      setNotice('저장할 화자 또는 캐릭터를 먼저 선택하세요.');
      return;
    }
    commit({
      ...p,
      quickSlots: setQuickCharacterSlot(p.quickSlots, slotNumber, slot),
    });
    setNotice(
      `‘${slot.speaker}’ 캐릭터를 ${slotNumber}번 슬롯에 저장했습니다. (Alt+${slotNumber}로 전환)`,
    );
  }

  function applyQuickSlot(slotNumber: number) {
    const raw = p.quickSlots?.[String(slotNumber)];
    if (!raw) {
      setNotice(
        `${slotNumber}번 슬롯에 저장된 캐릭터가 없습니다. 채팅창에서 Ctrl+${slotNumber}로 저장하세요.`,
      );
      return;
    }
    const resolved = resolveQuickSlotForComposer(raw, p.characters ?? []);
    setEyedrop({
      speaker: resolved.speaker,
      characterId: resolved.characterId,
      iconUrl: resolved.iconUrl,
      color: resolved.color,
      key: Date.now() + Math.random(),
    });
    setNotice(`${slotNumber}번 슬롯: ‘${resolved.speaker}’(으)로 전환했습니다.`);
  }

  function startCutMode() {
    if (!selected.size || editingId || bulkEdit || cutIds) return;
    const ids = new Set(selected);
    setCopyState(null);
    setCutIds(ids);
    setReplaceOpen(false);
    const anchorId = cursorId.current ?? [...selected].at(-1) ?? null;
    setPasteTarget(anchorId ? { id: anchorId, after: true } : null);
    setNotice(
      `${ids.size}개 블록을 오려두었습니다. 이동할 위치에서 Ctrl+V 또는 ‘이 곳에 붙여넣기’를 누르세요.`,
    );
  }

  function cancelCutMode() {
    setCutIds(null);
    setPasteTarget(null);
    setNotice('오려붙이기를 취소했습니다.');
  }

  function startCopyMode() {
    if (!selected.size || editingId || bulkEdit || cutIds) return;
    const snapshots = p.blocks.filter((b) => selected.has(b.id));
    if (!snapshots.length) return;
    const ids = new Set(snapshots.map((b) => b.id));
    setCopyState({ ids, blocks: snapshots });
    setReplaceOpen(false);
    const anchorId = cursorId.current ?? [...ids].at(-1) ?? null;
    setPasteTarget(anchorId ? { id: anchorId, after: true } : null);
    setNotice(
      `${ids.size}개 블록을 복사했습니다. 붙여넣을 위치에서 Ctrl+V 또는 ‘이 곳에 붙여넣기’를 누르세요. (Esc로 종료)`,
    );
  }

  function cancelCopyMode() {
    setCopyState(null);
    setPasteTarget(null);
    setNotice('복사 모드를 종료했습니다.');
  }

  function executePaste(targetId?: string, after?: boolean) {
    if (cutIds && cutIds.size) {
      let resolvedId =
        targetId ?? pasteTarget?.id ?? cursorId.current ?? [...selected].at(-1);
      const resolvedAfter = after ?? pasteTarget?.after ?? true;
      if (!resolvedId) return;
      if (resolvedAfter && collapsedSummaryByBlockId.has(resolvedId)) {
        resolvedId = collapsedSummaryByBlockId.get(resolvedId)!.endBlockId;
      }
      const count = cutIds.size;
      const blocks = moveBlocks(p.blocks, cutIds, resolvedId, resolvedAfter);
      if (blocks !== p.blocks) commit({ ...p, blocks });
      setSelected(new Set(cutIds));
      setCutIds(null);
      setPasteTarget(null);
      setNotice(`${count}개 블록을 붙여넣었습니다.`);
      return;
    }
    if (copyState && copyState.blocks.length) {
      let resolvedId =
        targetId ?? pasteTarget?.id ?? cursorId.current ?? [...selected].at(-1);
      const resolvedAfter = after ?? pasteTarget?.after ?? true;
      if (!resolvedId) return;
      if (resolvedAfter && collapsedSummaryByBlockId.has(resolvedId)) {
        resolvedId = collapsedSummaryByBlockId.get(resolvedId)!.endBlockId;
      }
      const { blocks, insertedIds } = insertClonedBlocks(
        p.blocks,
        copyState.blocks,
        resolvedId,
        resolvedAfter,
      );
      if (!insertedIds.length) return;
      commit({ ...p, blocks });
      setSelected(new Set(insertedIds));
      setPasteTarget({ id: insertedIds[insertedIds.length - 1], after: true });
      setNotice(
        `${insertedIds.length}개 블록을 복제해 붙여넣었습니다. (계속 붙여넣거나 Esc로 종료)`,
      );
    }
  }

  function undo() {
    if (!past.length) return;
    setFuture([p, ...future]);
    setP(past[past.length - 1]);
    setPast(past.slice(0, -1));
    resetInteraction();
  }

  function redo() {
    if (!future.length) return;
    const nextProject = future[0];
    const maxUndoSteps = Math.max(
      1,
      nextProject.display?.maxUndoSteps ??
      p.display?.maxUndoSteps ??
      defaultDisplay.maxUndoSteps ??
      100,
    );
    setPast([...past, p].slice(-maxUndoSteps));
    setP(nextProject);
    setFuture(future.slice(1));
    resetInteraction();
  }

  function deleteSelected() {
    const ids = bulkEdit ? bulkEdit.selectedIds : selected;
    if (!ids.size) return;
    const count = ids.size;
    commit({ ...p, blocks: p.blocks.filter((b) => !ids.has(b.id)) });
    resetInteraction();
    setNotice(`${count}개 블록을 삭제했습니다.`);
  }

  function startBulkEdit() {
    if (selected.size < 2 && !hasSelectedCollapsedSection) return;
    const repId = pickRepresentativeId(p.blocks, visible, selected, cursorId.current);
    if (!repId) return;
    const repBlock = p.blocks.find((b) => b.id === repId);
    if (!repBlock) return;
    setEditingId(null);
    setEditingSceneId(null);
    setEditingSectionId(null);
    setBulkReplaceOpen(false);
    setBulkEdit(createBulkEditState(repId, selected, repBlock));
    const visibleIdx = visible.findIndex((b) => b.id === repId);
    if (visibleIdx >= 0) {
      scrollToIndex(visibleIdx, 'center');
    }
    pendingFocus.current = { id: repId, direction: 1 };
  }

  function saveBulkEdit() {
    if (!bulkEdit) return;
    if (bulkEdit.replaceRegex && bulkEdit.replaceFind) {
      try {
        compileUserRegex(bulkEdit.replaceFind, { global: true });
      } catch (err) {
        notifyError(err instanceof Error ? err.message : String(err));
        return;
      }
    }
    const count = bulkEdit.selectedIds.size;
    commit(applyBulkEditToProject(p, bulkEdit));
    setBulkEdit(null);
    setBulkReplaceOpen(false);
    setNotice(`${count}개 블록을 일괄 편집했습니다.`);
  }

  function addMessage(b: Block) {
    const last = p.blocks.findLastIndex((x) => selected.has(x.id));
    const index = last < 0 ? p.blocks.length : last + 1;
    const blocks = [...p.blocks];
    blocks.splice(index, 0, b);
    const nextScenes = p.scenes ? normalizeScenes(p.scenes, blocks) : undefined;
    const nextSections =
      p.sections !== undefined
        ? reconcileSections(p.sections, nextScenes, p.blocks, blocks)
        : undefined;
    const nextSectionRanges = computeSectionRanges(nextSections, nextScenes, blocks);
    const nextScoped = filterBlocksByChannel(blocks, channelFilter);
    const nextVisible = buildVisibleTimelineWithCollapsedSections(
      nextScoped,
      nextSectionRanges,
      false,
    ).visibleBlocks;
    const visibleIdx = nextVisible.findIndex((x) => x.id === b.id);
    commit({ ...p, blocks });
    setSelected(new Set([b.id]));
    setBulkEdit(null);
    setQuery('');
    setSearchActive(false);
    if (visibleIdx >= 0) {
      scrollToIndex(visibleIdx, 'center');
    }
  }

  useEffect(() => {
    const onHelpKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || e.isComposing) return;
      if (e.key === 'Escape' && helpOpen) {
        e.preventDefault();
        setHelpOpen(false);
        return;
      }
      const target = e.target as HTMLElement;
      if (target.closest('input,textarea,select,[contenteditable=true]')) return;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setHelpOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onHelpKey);
    return () => window.removeEventListener('keydown', onHelpKey);
  }, [helpOpen]);

  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (tab !== '로그' || document.querySelector('dialog[open]')) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const slotNum = getQuickSlotNumber(e);
        if (slotNum !== null) {
          e.preventDefault();
          if (!e.repeat) applyQuickSlot(slotNum);
          return;
        }
      }
      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (!e.repeat) toggleSearch();
        return;
      }
      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'h') {
        if (isTransferMode) return;
        e.preventDefault();
        if (!e.repeat) {
          setJumpOpen(false);
          if (bulkEdit) setBulkReplaceOpen((v) => !v);
          else setReplaceOpen((v) => !v);
        }
        return;
      }
      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'g') {
        if (isTransferMode || bulkEdit) return;
        e.preventDefault();
        if (!e.repeat) {
          setReplaceOpen(false);
          setBulkReplaceOpen(false);
          setJumpOpen((v) => !v);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (jumpOpen) {
          setJumpOpen(false);
          return;
        }
        if (cutIds) {
          cancelCutMode();
          return;
        }
        if (copyState) {
          cancelCopyMode();
          return;
        }
        if (bulkEdit) {
          setBulkEdit(null);
          setBulkReplaceOpen(false);
          return;
        }
        if (replaceOpen) {
          setReplaceOpen(false);
          return;
        }
        deselectMessages();
        setEditingId(null);
        return;
      }
      const target = e.target as HTMLElement;
      if (
        target.closest('input,textarea,select,[contenteditable=true]') ||
        editingId ||
        bulkEdit ||
        e.isComposing
      )
        return;
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.code === 'KeyC' || e.key.toLowerCase() === 'c')
      ) {
        const targetId = cursorId.current ?? [...selected][0];
        const targetBlock = targetId
          ? p.blocks.find((b) => b.id === targetId)
          : undefined;
        if (targetBlock) {
          e.preventDefault();
          eyedropBlock(targetBlock);
        }
        return;
      }
      if (!e.metaKey && e.ctrlKey !== e.altKey && (e.code === 'KeyD' || e.key.toLowerCase() === 'd')) {
        e.preventDefault();
        if (!e.repeat && !helpOpen) requestOperation(e.ctrlKey ? { kind: 'merge' } : { kind: 'split' }, e.shiftKey);
        return;
      }
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && !isTransferMode) {
        e.preventDefault();
        setComposerFocusRequest((n) => n + 1);
        return;
      }
      if (e.ctrlKey && !e.altKey) {
        const key = e.key.toLowerCase();
        if (cutIds) {
          if (key === 'v') {
            e.preventDefault();
            executePaste();
            return;
          }
          if (key === 'a') {
            e.preventDefault();
            setSelected(new Set(filteredBlocks.map((b) => b.id)));
          }
          return;
        }
        if (copyState) {
          if (key === 'v') {
            e.preventDefault();
            executePaste();
            return;
          }
          if (key === 'c' && !e.shiftKey && !window.getSelection()?.toString() && selected.size) {
            e.preventDefault();
            startCopyMode();
            return;
          }
          if (key === 'a') {
            e.preventDefault();
            setSelected(new Set(filteredBlocks.map((b) => b.id)));
          }
          return;
        }
        const slotNum = !e.shiftKey ? getQuickSlotNumber(e) : null;
        if (slotNum !== null) {
          const targetId =
            (target.closest('[data-message-id]') as HTMLElement | null)?.dataset
              .messageId ??
            cursorId.current ??
            [...selected].at(-1);
          const targetBlock = targetId
            ? p.blocks.find((b) => b.id === targetId)
            : undefined;
          if (targetBlock) {
            e.preventDefault();
            if (!e.repeat) {
              saveQuickSlot(
                slotNum,
                createSlotFromBlock(targetBlock, p.characters ?? []),
              );
            }
          }
          return;
        }
        if (key === 'c' && !e.shiftKey && !window.getSelection()?.toString() && selected.size) {
          e.preventDefault();
          startCopyMode();
          return;
        }
        if (key === 'x' && selected.size) {
          e.preventDefault();
          startCutMode();
          return;
        }
        if (
          e.shiftKey &&
          e.key === 'Enter' &&
          (selected.size >= 2 || hasSelectedCollapsedSection)
        ) {
          e.preventDefault();
          startBulkEdit();
          return;
        }
        if (key === 'z' || key === 'y') {
          e.preventDefault();
          if (key === 'y' || e.shiftKey) redo();
          else undo();
          return;
        }
        if (key === 'a') {
          e.preventDefault();
          setSelected(new Set(filteredBlocks.map((b) => b.id)));
          return;
        }
      }
      if (target.closest('button')) return;
      if (e.key === 'Delete') {
        if (isTransferMode) return;
        if (selected.size) e.preventDefault();
        deleteSelected();
        return;
      }
      const arrow = e.key === 'ArrowUp' || e.key === 'ArrowDown';
      if (e.altKey && arrow) {
        if (isTransferMode) return;
        const id = cursorId.current ?? [...selected].at(-1);
        if (!id || !selected.has(id)) return;
        e.preventDefault();
        const direction = e.key === 'ArrowDown' ? 1 : -1;
        const blocks = moveSelectedMessages(p.blocks, selected, direction);
        if (blocks === p.blocks) return;
        // Measure before reordering. The virtual list still has the old positions here.
        const scroller = scrollerRef.current;
        const node = scroller?.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(id)}"]`,
        );
        const viewportOffset = scroller && node
          ? visibleMessageOffset(scroller.getBoundingClientRect(), node.getBoundingClientRect())
          : undefined;
        pendingFocus.current = {
          id, direction, viewportOffset, center: viewportOffset === undefined,
        };
        commit({ ...p, blocks });
        return;
      }
      if (
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.shiftKey &&
        (e.key === 'PageUp' || e.key === 'PageDown')
      ) {
        e.preventDefault();
        const step = 1000;
        const currentIdx = cursorId.current
          ? visible.findIndex((b) => b.id === cursorId.current)
          : 0;
        const targetIdx =
          e.key === 'PageDown'
            ? Math.min(visible.length - 1, (currentIdx < 0 ? 0 : currentIdx) + step)
            : Math.max(0, (currentIdx < 0 ? 0 : currentIdx) - step);
        const targetBlock = visible[targetIdx];
        if (targetBlock) {
          cursorId.current = targetBlock.id;
          selectionAnchor.current = { id: targetBlock.id, selected: true };
          pendingFocus.current = {
            id: targetBlock.id,
            direction: e.key === 'PageDown' ? 1 : -1,
            top: true,
          };
          const syncedPageSel = syncSelectionWithCollapsedSections(
            new Set([targetBlock.id]),
            selected,
            collapsedSummaryByBlockId,
          );
          setSelectedRaw(syncedPageSel);
          scrollToIndex(targetIdx, 'start');
          setNotice(`${targetIdx + 1} / ${visible.length}번째 메시지로 이동했습니다.`);
        }
        return;
      }
      if (
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.key === 'PageUp' || e.key === 'PageDown')
      ) {
        e.preventDefault();
        const anchorId = cursorId.current ?? [...selected].at(-1) ?? null;
        const targetScene = findAdjacentScene(
          p.scenes,
          p.blocks,
          anchorId,
          e.key === 'PageDown' ? 1 : -1,
        );
        if (!targetScene) {
          setNotice('등록된 장면이 없습니다.');
          return;
        }
        jumpToScene(targetScene);
        return;
      }
      if (
        e.altKey ||
        !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)
      )
        return;
      const wholeLog = e.key === 'Home' || e.key === 'End';
      const wholeLogTimeline = wholeLog
        ? buildVisibleTimelineWithCollapsedSections(p.blocks, sectionRanges, false)
        : null;
      const order = (wholeLogTimeline ? wholeLogTimeline.visibleBlocks : visible).map(
        (b) => b.id,
      );
      const step = arrow && e.shiftKey ? 10 : 1;
      const next = navigateMessages(
        order,
        cursorId.current,
        selected,
        e.key as NavigationKey,
        e.ctrlKey && arrow,
        step,
        resumeId.current,
      );
      if (!next) return;
      e.preventDefault();
      if (wholeLog) {
        setQuery('');
        setSearchActive(false);
      }
      const syncedNav = syncSelectionWithCollapsedSections(
        next.selected,
        selected,
        wholeLogTimeline
          ? wholeLogTimeline.collapsedSummaryByBlockId
          : collapsedSummaryByBlockId,
      );
      cursorId.current = next.id;
      selectionAnchor.current = { id: next.id, selected: true };
      pendingFocus.current = { id: next.id, direction: next.direction };
      setSelectedRaw(syncedNav);
      if (isTransferMode) {
        const beforeFirst = e.key === 'Home' || (e.key === 'ArrowUp' && next.index === 0);
        setPasteTarget({ id: next.id, after: !beforeFirst });
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [
    tab,
    visible,
    selected,
    editingId,
    bulkEdit,
    cutIds,
    copyState,
    pasteTarget,
    scrollToIndex,
    past,
    future,
    searchActive,
    jumpOpen,
    replaceOpen,
    p.scenes,
    p.blocks,
    p.characters,
    p.quickSlots,
    p,
    helpOpen,
  ]);

  useLayoutEffect(() => {
    const request = pendingFocus.current;
    if (!request) return;
    const scroller = scrollerRef.current ?? document.querySelector<HTMLElement>('.log-scroll');
    if (!scroller) return;

    const node = scroller.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(request.id)}"]`);
    if (!node) {
      const idx = visible.findIndex((b) => b.id === request.id);
      if (idx >= 0) {
        scrollToIndex(idx, request.center ? 'center' : request.top ? 'start' : 'auto');
        return;
      }
      pendingFocus.current = null;
      return;
    }

    pendingFocus.current = null;
    const focusTarget = node.matches('.log-message')
      ? node
      : (node.querySelector<HTMLElement>('.log-message') ?? node);
    focusTarget.focus({ preventScroll: true });
    const rect = node.getBoundingClientRect(),
      bounds = scroller.getBoundingClientRect();
    if (request.viewportOffset !== undefined) {
      scroller.scrollTop += rect.top - bounds.top - request.viewportOffset;
      return;
    }
    if (request.center) {
      scroller.scrollTop +=
        rect.top - bounds.top - (scroller.clientHeight - rect.height) / 2;
      return;
    }
    if (request.top) {
      scroller.scrollTop += rect.top - bounds.top - 8;
      return;
    }
    const nodes = Array.from(
      scroller.querySelectorAll<HTMLElement>('[data-message-id]'),
    );
    const index = nodes.indexOf(node);
    const neighbors = [
      nodes[index + request.direction],
      nodes[index + 2 * request.direction],
    ].filter(Boolean);
    const margin = Math.min(
      300,
      neighbors.reduce((sum, n) => sum + n.getBoundingClientRect().height, 0),
      Math.max(0, scroller.clientHeight - rect.height),
    );
    if (request.direction > 0 && rect.bottom + margin > bounds.bottom)
      scroller.scrollTop += rect.bottom + margin - bounds.bottom;
    else if (request.direction < 0 && rect.top - margin < bounds.top)
      scroller.scrollTop += rect.top - margin - bounds.top;
  }, [
    selected,
    p.blocks,
    searchActive,
    query,
    bulkEdit,
    startIndex,
    endIndex,
    scrollToIndex,
    visible,
  ]);

  function save(value: string, name: string) {
    const u = URL.createObjectURL(
      new Blob([value], { type: 'application/json;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = u;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }

  async function handleSaveProject(saveAs = false) {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setSaveMenuOpen(false);
    try {
      const content = serializeProjectForSave(p);
      const suggestedName =
        fileHandle && !saveAs ? fileHandle.name : suggestProjectFilename(p.title);
      const res = await saveProjectWithFileSystem({
        content,
        suggestedName,
        handle: fileHandle,
        saveAs,
        fallbackDownload: save,
      });
      if (res.status === 'cancelled') return;
      updateLinkedHandle(res.handle);
      setSavedProject(p);
      const draftHint =
        editingId || bulkEdit ? ' (열려 있는 편집 초안은 먼저 저장해 주세요)' : '';
      if (res.method === 'overwrite') {
        setNotice(`'${res.fileName}' 파일에 저장했습니다.${draftHint}`);
      } else if (res.method === 'picker') {
        setNotice(
          `'${res.fileName}' 파일로 저장하고 연결했습니다. 이후 Ctrl+S로 바로 덮어씁니다.${draftHint}`,
        );
      } else {
        setNotice(`'${res.fileName}' 파일을 다운로드했습니다.${draftHint}`);
      }
    } catch (err) {
      notifyError(err);
    } finally {
      isSavingRef.current = false;
    }
  }

  function applyOpenedFileText(
    raw: string,
    name: string,
    handle: FileSystemFileHandleLike | null,
  ) {
    const isProjectFile = isProjectJsonText(raw);
    const next = parse(raw, name);
    if (
      (p.blocks.length || isDirty) &&
      !confirm(
        '현재 작업을 교체합니다. 저장하지 않은 편집은 사라집니다. 계속할까요?',
      )
    ) {
      return;
    }
    const linked = isProjectFile ? handle : null;
    setP(next);
    setPast([]);
    setFuture([]);
    resetInteraction();
    setQuery('');
    setSearchActive(false);
    updateLinkedHandle(linked);
    setSavedProject(isProjectFile ? next : null);
    setNotice(
      linked
        ? `${next.blocks.length.toLocaleString()}개 블록을 불러왔습니다. ('${linked.name}' 연결됨 — Ctrl+S로 바로 덮어씁니다)`
        : `${next.blocks.length.toLocaleString()}개 블록을 불러왔습니다.`,
    );
  }

  async function handleOpenProjectOrLogClick() {
    try {
      const res = await openFileWithFileSystem();
      if (res.status === 'unsupported') {
        openFileInputRef.current?.click();
        return;
      }
      if (res.status === 'cancelled') return;
      applyOpenedFileText(res.raw, res.name, res.handle);
    } catch (err) {
      notifyError(err);
    }
  }

  const saveProjectRef = useRef(handleSaveProject);
  saveProjectRef.current = handleSaveProject;

  useEffect(() => {
    const onSaveKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        (e.code === 'KeyS' || e.key.toLowerCase() === 's')
      ) {
        e.preventDefault();
        if (e.repeat || document.querySelector('dialog[open]')) return;
        void saveProjectRef.current(e.shiftKey);
      }
    };
    window.addEventListener('keydown', onSaveKey);
    return () => window.removeEventListener('keydown', onSaveKey);
  }, []);

  useEffect(() => {
    if (!saveMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (target.isConnected && !saveMenuWrapRef.current?.contains(target)) {
        setSaveMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSaveMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEsc, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, [saveMenuOpen]);

  const channels = useMemo(() => collectChannels(p.blocks), [p.blocks]);
  const sceneByMessageId = useMemo(
    () => new Map(normalizeScenes(p.scenes, p.blocks).map((s) => [s.messageId, s])),
    [p.scenes, p.blocks],
  );
  const sectionInfoByMessageId = useMemo(() => {
    const map = new Map<
      string,
      { section: Section; isStart: boolean; isEnd: boolean }
    >();
    const ranges = computeSectionRanges(p.sections, p.scenes, p.blocks);
    for (const r of ranges) {
      for (const id of r.blockIds) {
        map.set(id, {
          section: r.section,
          isStart: id === r.section.startMessageId,
          isEnd: id === r.section.endMessageId,
        });
      }
    }
    return map;
  }, [p.sections, p.scenes, p.blocks]);
  const sectionSelectionCheck = useMemo(
    () =>
      validateSectionFromSelection(
        p.sections,
        p.scenes,
        p.blocks,
        filteredBlocks,
        selected,
      ),
    [p.sections, p.scenes, p.blocks, filteredBlocks, selected],
  );

  function addSectionFromCurrentSelection() {
    if (cutIds || bulkEdit || editingId) return;
    const { sections: nextSections, added, reason } = addSectionFromSelection(
      p.sections,
      p.scenes,
      p.blocks,
      filteredBlocks,
      selected,
    );
    if (!added) {
      if (reason) setNotice(reason);
      return;
    }
    commit({ ...p, sections: nextSections });
    setSceneBarOpen(true);
    setEditingSceneId(null);
    setEditingId(null);
    setFocusSectionId(added.id);
    setEditingSectionId(added.id);
    setNotice(`‘${added.name}’ 섹션을 등록했습니다. 우측 장면 바에서 이름을 수정하세요.`);
  }

  function handleToggleSectionCollapse(sectionId: string) {
    if (bulkEdit) return;
    const nextSections = toggleSectionCollapsed(p.sections, p.scenes, p.blocks, sectionId);
    const updated = nextSections.find((s) => s.id === sectionId);
    commit({ ...p, sections: nextSections });
    if (updated) {
      setNotice(
        updated.collapsed
          ? `‘${updated.name || '섹션'}’ 섹션을 접었습니다.`
          : `‘${updated.name || '섹션'}’ 섹션을 펼쳤습니다.`,
      );
    }
  }

  function handleSectionBoundaryDrop(
    targetVisibleBlockId: string,
    payload: { sectionId: string; edge: 'start' | 'end' },
    after: boolean,
  ) {
    if (bulkEdit || cutIds) return;
    const vIdx = visible.findIndex((item) => item.id === targetVisibleBlockId);
    if (vIdx < 0) return;

    let newBoundaryId: string | null = null;
    if (payload.edge === 'start') {
      if (!after) {
        const cur = visible[vIdx];
        const cs = collapsedSummaryByBlockId.get(cur.id);
        newBoundaryId = cs ? cs.section.startMessageId : cur.id;
      } else {
        const nextItem = visible[vIdx + 1];
        if (nextItem) {
          const cs = collapsedSummaryByBlockId.get(nextItem.id);
          newBoundaryId = cs ? cs.section.startMessageId : nextItem.id;
        }
      }
    } else {
      if (after) {
        const cur = visible[vIdx];
        const cs = collapsedSummaryByBlockId.get(cur.id);
        newBoundaryId = cs ? cs.section.endMessageId : cur.id;
      } else {
        const prevItem = visible[vIdx - 1];
        if (prevItem) {
          const cs = collapsedSummaryByBlockId.get(prevItem.id);
          newBoundaryId = cs ? cs.section.endMessageId : prevItem.id;
        }
      }
    }

    const res = moveSectionBoundary(
      p.sections,
      p.scenes,
      p.blocks,
      payload.sectionId,
      payload.edge,
      newBoundaryId,
    );
    if (res.error) {
      notifyError(res.error);
      return;
    }
    if (res.updated) {
      commit({ ...p, sections: res.sections });
      setNotice(`‘${res.updated.name || '섹션'}’ 섹션 범위를 조정했습니다.`);
    }
  }

  function applySidebarGroupSelection(
    label: string,
    rawGroupIds: Set<string>,
    keys: SidebarSelectKeys,
  ) {
    if (bulkEdit) return;
    const filteredIdSet = new Set(filteredBlocks.map((b) => b.id));
    const matchingIds = p.blocks
      .filter((b) => rawGroupIds.has(b.id) && filteredIdSet.has(b.id))
      .map((b) => b.id);
    if (!matchingIds.length) {
      setNotice('현재 필터에 해당하는 메시지가 없습니다.');
      return;
    }
    const mode = keys.ctrlKey ? 'toggle' : 'replace';
    const res = applyGroupCardSelection(selected, matchingIds, mode);
    const synced = syncSelectionWithCollapsedSections(
      res.selected,
      selected,
      collapsedSummaryByBlockId,
    );
    resumeId.current = null;
    cursorId.current = [...synced].at(-1) ?? null;
    selectionAnchor.current = cursorId.current
      ? { id: cursorId.current, selected: true }
      : null;
    setSelectedRaw(synced);
    if (isTransferMode && cursorId.current) {
      setPasteTarget({ id: cursorId.current, after: true });
    }
    if (res.action === 'replaced') {
      setNotice(`‘${label}’의 메시지 ${res.count}개로 선택을 갱신했습니다.`);
    } else if (res.action === 'added') {
      setNotice(`‘${label}’의 메시지 ${res.count}개를 선택에 추가했습니다.`);
    } else {
      setNotice(`‘${label}’의 메시지 ${res.count}개를 선택에서 제외했습니다.`);
    }
  }

  const bulkTargetBlocks = bulkEdit
    ? p.blocks.filter((b) => bulkEdit.selectedIds.has(b.id))
    : [];
  const bulkFaceCharacter = bulkEdit
    ? getBulkFaceCharacter(p.blocks, bulkEdit, p.characters ?? [])
    : undefined;
  const bulkMixedSpeakers = bulkEdit
    ? new Set(
      bulkTargetBlocks.map((b) =>
        b.sourceType === 'system'
          ? 'system'
          : `${b.characterId ?? ''}:${b.speaker ?? ''}`,
      ),
    ).size > 1
    : false;
  const bulkMixedChannels = bulkEdit
    ? new Set(bulkTargetBlocks.map((b) => b.channel ?? '')).size > 1
    : false;
  const bulkHasAnyDice = bulkEdit ? bulkTargetBlocks.some((b) => !!b.diceResult) : false;
  const bulkRepOriginalText = bulkEdit
    ? (p.blocks.find((b) => b.id === bulkEdit.repId)?.text ?? '')
    : '';
  const bulkReplaceMatchCount =
    bulkEdit && bulkEdit.replaceFind
      ? bulkTargetBlocks.filter((b) =>
        hasReplaceMatch(b.text, bulkEdit.replaceFind, Boolean(bulkEdit.replaceRegex)),
      ).length
      : 0;

  const helpContext: HelpContext =
    tab === '스타일'
      ? 'styles'
      : tab === '설정'
        ? 'settings'
        : cutIds
          ? 'log-cut'
          : copyState
            ? 'log-copy'
          : bulkEdit
            ? 'log-bulk'
            : editingId
              ? 'log-editing'
              : 'log';

  return (
    <ImagePoolContext.Provider value={p.images ?? EMPTY_IMAGE_POOL}>
      <style>{inlineCss + motionCss}</style>
      <header className="app-header">
        <div className="header-left">
          <span className="brand-mark">LOG DIRECTOR</span>
          <nav className="top-tabs" aria-label="작업 화면 전환">
            {['로그', '스타일', '설정'].map((name) => (
              <button
                type="button"
                key={name}
                disabled={isTransferMode && name !== '로그'}
                aria-pressed={tab === name}
                onClick={() => setTab(name)}
              >
                {name}
              </button>
            ))}
            <button
              type="button"
              className="top-tab-help"
              aria-label="단축키 및 컨텍스트 도움말 (?)"
              aria-expanded={helpOpen}
              aria-pressed={helpOpen}
              title="단축키 및 컨텍스트 도움말 (?)"
              onClick={() => setHelpOpen((v) => !v)}
            >
              ?
            </button>
          </nav>
          <input
            className="header-title-input"
            aria-label="프로젝트 제목"
            title="프로젝트 제목 편집"
            placeholder="제목 없는 로그"
            disabled={isTransferMode}
            value={p.title}
            onChange={(e) => commit({ ...p, title: e.target.value })}
          />
          {fileHandle ? (
            <span
              className={`header-file-badge${isDirty ? ' is-dirty' : ''}`}
              title={`연결된 파일: ${fileHandle.name}${isDirty ? ' (저장되지 않은 변경 있음 · Ctrl+S)' : ' (저장됨)'}`}
            >
              <span className="header-file-name">{fileHandle.name}</span>
              {isDirty && (
                <span className="header-dirty-dot" aria-label="미저장 변경 있음">
                  ●
                </span>
              )}
            </span>
          ) : (
            isDirty && (
              <span
                className="header-file-badge is-unlinked is-dirty"
                title="저장되지 않은 변경 있음 (Ctrl+S로 파일 저장)"
              >
                <span>미저장</span>
                <span className="header-dirty-dot" aria-hidden="true">
                  ●
                </span>
              </span>
            )
          )}
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="compact-btn"
            title="JSON, HTML, Markdown, TXT 로그 또는 프로젝트 JSON 열기 (.project.json은 저장 대상에 자동 연결)"
            onClick={() => void handleOpenProjectOrLogClick()}
          >
            열기
          </button>
          <input
            ref={openFileInputRef}
            type="file"
            accept=".json,.html,.htm,.md,.markdown,.txt"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                applyOpenedFileText(await f.text(), f.name, null);
              } catch (err) {
                notifyError(err);
              } finally {
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            className="compact-btn"
            title="여러 로그 파일을 불러오거나 이어붙이기"
            onClick={() => {
              if (!isMeaningfulProject(p)) {
                multiImportInputRef.current?.click();
              } else {
                setInitialImportItems([]);
                setImportOpen(true);
              }
            }}
          >
            불러오기
          </button>
          <input
            ref={multiImportInputRef}
            type="file"
            multiple
            accept=".json,.html,.htm,.md,.markdown,.txt"
            hidden
            onChange={async (e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length === 0) return;
              const loaded: ImportedLogItem[] = [];
              for (const f of files) {
                try {
                  loaded.push(createImportedLogItem(f.name, await f.text()));
                } catch (err) {
                  notifyError(
                    err instanceof Error
                      ? `'${f.name}': ${err.message}`
                      : `'${f.name}' 파일을 읽거나 해석하지 못했습니다.`,
                  );
                }
              }
              if (loaded.length > 0) {
                setInitialImportItems(loaded);
                setImportOpen(true);
              }
            }}
          />
          <div className="save-split-wrap" ref={saveMenuWrapRef}>
            <button
              type="button"
              className="compact-btn save-split-main"
              title={
                fileHandle
                  ? `'${fileHandle.name}'에 덮어쓰기 저장 (Ctrl+S)`
                  : '프로젝트 저장 (.project.json · Ctrl+S)'
              }
              onClick={() => void handleSaveProject(false)}
            >
              저장
            </button>
            <button
              type="button"
              className="compact-btn save-split-caret"
              aria-label="저장 옵션 열기"
              aria-expanded={saveMenuOpen}
              aria-pressed={saveMenuOpen}
              title="다른 이름으로 저장 (Ctrl+Shift+S) 및 파일 연결 옵션"
              onClick={() => setSaveMenuOpen((v) => !v)}
            >
              ▾
            </button>
            {saveMenuOpen && (
              <div className="save-split-menu" role="menu" aria-label="저장 메뉴">
                <button
                  type="button"
                  role="menuitem"
                  className="save-menu-item"
                  onClick={() => void handleSaveProject(false)}
                >
                  <span className="save-menu-label">
                    {fileHandle ? `저장 (${fileHandle.name})` : '저장'}
                  </span>
                  <kbd className="save-menu-kbd">Ctrl+S</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="save-menu-item"
                  onClick={() => void handleSaveProject(true)}
                >
                  <span className="save-menu-label">다른 이름으로 저장…</span>
                  <kbd className="save-menu-kbd">Ctrl+Shift+S</kbd>
                </button>
                {fileHandle && (
                  <>
                    <div className="save-menu-divider" />
                    <button
                      type="button"
                      role="menuitem"
                      className="save-menu-item is-muted"
                      onClick={() => {
                        const prevName = fileHandle.name;
                        updateLinkedHandle(null);
                        setSaveMenuOpen(false);
                        setNotice(
                          `'${prevName}' 파일과의 직접 저장 연결을 해제했습니다.`,
                        );
                      }}
                    >
                      <span className="save-menu-label">파일 연결 해제</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className="primary compact-btn"
            onClick={() => setExportOpen(true)}
          >
            내보내기
          </button>
        </div>
      </header>

      {pendingRestore && (
        <RestoreDialog
          autosave={pendingRestore}
          linkedFileName={pendingRestoreHandle?.name ?? null}
          onConfirm={handleConfirmRestore}
          onCancel={handleCancelRestore}
        />
      )}
      {operation && <OperationDialog operation={operation} defaults={p.display ?? defaultDisplay}
        close={() => setOperation(null)} apply={runOperation} />}
      {exportOpen && <ExportDialog project={p} onClose={() => setExportOpen(false)} />}
      {importOpen && (
        <ImportDialog
          project={p}
          initialItems={initialImportItems}
          onClose={() => setImportOpen(false)}
          onApply={(nextProject, summaryText) => {
            commit(nextProject);
            resetInteraction();
            setNotice(summaryText);
          }}
          onError={(msg) => notifyError(msg)}
        />
      )}
      {helpOpen && <HelpSheet context={helpContext} onClose={() => setHelpOpen(false)} />}
      {tab === '스타일' && <StylePanel project={p} commit={commit} />}
      {tab === '설정' && (
        <div className="settings-scroll">
          <div className="settings-container">
            <SettingsPanel
              project={p}
              commit={commit}
              onDownload={save}
              onNotice={setNotice}
              onError={notifyError}
            />
          </div>
        </div>
      )}

      <div className="workspace" style={{ display: tab === '로그' ? undefined : 'none' }}>
        <main className="log-editor">
          <div className="toolbar">
            {(() => {
              const isSearchMinimized = !query.trim() && !searchActive && !searchFocused;
              return (
                <div
                  className={`toolbar-search${isSearchMinimized ? ' is-minimized' : ''}`}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    setSearchFocused(false);
                    if (!query.trim()) setSearchActive(false);
                  }}
                >
                  <SearchBar
                    inputRef={searchInput}
                    query={query}
                    searchActive={searchActive}
                    minimized={isSearchMinimized}
                    blocks={p.blocks}
                    characters={p.characters ?? []}
                    channels={channels}
                    scenes={p.scenes ?? []}
                    styleCards={p.styles?.cards ?? []}
                    onActivate={() => setSearchActive(true)}
                    onChangeQuery={(nextQuery) => {
                      selectionAnchor.current = null;
                      setSearchActive(true);
                      setQuery(nextQuery);
                    }}
                  />
                  {!isSearchMinimized && (
                    <button
                      type="button"
                      className="compact-btn filter-toggle-btn"
                      aria-pressed={searchActive}
                      onClick={toggleSearch}
                      title={
                        searchActive
                          ? '검색 필터 끄기 (Ctrl+F)'
                          : '검색 필터 켜기 (Ctrl+F)'
                      }
                    >
                      {searchActive ? '필터 ON' : '필터 OFF'}
                    </button>
                  )}
                </div>
              );
            })()}

            <div className="toolbar-divider" />

            <div className="toolbar-actions">
              <button
                type="button"
                className="compact-btn"
                disabled={!past.length || !!bulkEdit || isTransferMode}
                onClick={undo}
                title="되돌리기 (Ctrl+Z)"
              >
                ↶
              </button>
              <button
                type="button"
                className="compact-btn"
                disabled={!future.length || !!bulkEdit || isTransferMode}
                onClick={redo}
                title="다시 하기 (Ctrl+Y / Ctrl+Shift+Z)"
              >
                ↷
              </button>
              <button
                type="button"
                className="compact-btn"
                disabled={!visible.length || !!bulkEdit}
                onClick={() => setSelected(new Set(filteredBlocks.map((b) => b.id)))}
                title="현재 목록 전체 선택"
              >
                전체 선택
              </button>

              {/* 1개 이상 선택 시 나타나는 버튼들 */}
              {(selectedCount > 0 || !!bulkEdit) && (
                <button
                  type="button"
                  className="compact-btn"
                  onClick={deselectMessages}
                >
                  해제
                </button>
              )}

              {(selectedCount > 0 || !!copyState) && !cutIds && (
                <button
                  type="button"
                  className="compact-btn"
                  disabled={(!selected.size && !copyState) || !!bulkEdit || !!editingId}
                  aria-pressed={!!copyState}
                  onClick={() => (copyState ? cancelCopyMode() : startCopyMode())}
                  title={
                    copyState
                      ? '복사 모드 종료 (Esc)'
                      : '선택한 메시지 복사 (Ctrl+C · Ctrl+V 반복 붙여넣기)'
                  }
                >
                  {copyState ? '복사 취소' : '복사'}
                </button>
              )}

              {(selectedCount > 0 || !!cutIds) && !copyState && (
                <button
                  type="button"
                  className="compact-btn"
                  disabled={(!selected.size && !cutIds) || !!bulkEdit || !!editingId}
                  aria-pressed={!!cutIds}
                  onClick={() => (cutIds ? cancelCutMode() : startCutMode())}
                  title={
                    cutIds ? '오려붙이기 취소 (Esc)' : '선택한 메시지 오려붙이기 (Ctrl+X)'
                  }
                >
                  {cutIds ? '오리기 취소' : '오려붙이기'}
                </button>
              )}

              {/* 일괄 편집 및 연속 병합 */}
              {(canStartBulkEdit || !!bulkEdit) && !isTransferMode && (
                <>
                  <button
                    type="button"
                    className="compact-btn"
                    aria-pressed={!!bulkEdit}
                    onClick={startBulkEdit}
                    title="선택한 메시지 일괄 편집 (Ctrl+Shift+Enter)"
                  >
                    편집
                  </button>
                  {selectedCount >= 2 && !bulkEdit && !editingId && <>
                    <button type="button" className="compact-btn" title="연속 병합 (Ctrl+D)" onClick={() => requestOperation({ kind: 'merge' }, false)}>연속 병합</button>
                  </>}
                </>
              )}
              {selectedCount > 0 && !bulkEdit && !editingId && !isTransferMode && sectionSelectionCheck.ok && <>
                <button type="button" className="compact-btn" title="분할 (Alt+D)" onClick={() => requestOperation({ kind: 'split' }, false)}>분할</button>
                <button
                  type="button"
                  className="compact-btn"
                  // disabled={!sectionSelectionCheck.ok}
                  title='선택한 연속 메시지로 섹션 추가'
                  // {
                  //   sectionSelectionCheck.ok
                  //     ? 
                  //     : sectionSelectionCheck.reason
                  // }
                  onClick={addSectionFromCurrentSelection}
                >
                  ＋ 섹션
                </button>
              </>}

              {/* 치환: 메시지 선택 시 나타남 */}
              {(selectedCount > 0 || !!bulkEdit) && !isTransferMode && (
                <button
                  type="button"
                  className="compact-btn"
                  aria-pressed={bulkEdit ? bulkReplaceOpen : replaceOpen}
                  onClick={() => {
                    setJumpOpen(false);
                    bulkEdit ? setBulkReplaceOpen((v) => !v) : setReplaceOpen((v) => !v);
                  }}
                  title="일괄 치환 열기/닫기 (Ctrl+H)"
                >
                  치환
                </button>
              )}

              {/* 삭제: 메시지 선택 시 나타남 */}
              {(selectedCount > 0 || !!bulkEdit) && !isTransferMode && (
                <button
                  type="button"
                  className="compact-btn danger"
                  onClick={deleteSelected}
                  title="선택 블록 삭제 (Delete)"
                >
                  {bulkEdit
                    ? `삭제 (${bulkEdit.selectedIds.size})`
                    : selected.size
                      ? `삭제 (${selected.size})`
                      : '삭제'}
                </button>
              )}
            </div>
            {tab === '로그' && (
              <div className="header-pagination">
                <span className="count-pill" title="현재 표시 중인 메시지 수">
                  {visible.length.toLocaleString()}건
                </span>
                <select
                  className={`header-channel-select ${channelFilter !== CHANNEL_FILTER_ALL ? 'is-filtered' : ''}`}
                  aria-label="채널별 보기 선택"
                  title="검색 필터와 별개로 선택한 채널의 메시지만 모아봅니다."
                  value={channelFilter}
                  onChange={(e) => {
                    const next = e.target.value;
                    setChannelFilter(next);
                    setEditingId(null);
                    setBulkEdit(null);
                    selectionAnchor.current = null;
                    if (next !== CHANNEL_FILTER_ALL) {
                      setExternalComposerChannel({
                        channel: next === CHANNEL_FILTER_NONE ? '' : next,
                        key: Date.now() + Math.random(),
                      });
                    }
                  }}
                >
                  <option value={CHANNEL_FILTER_ALL}>
                    전체 채널
                  </option>
                  {channels
                    .filter((c) => c.count > 0)
                    .map((c) => {
                      const value = c.name === '' ? CHANNEL_FILTER_NONE : c.name;
                      const label = c.name === '' ? '빈 채널' : `# ${c.name}`;
                      return (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      );
                    })}
                </select>

              </div>
            )}
          </div>

          {replaceOpen && (
            <div className="replace-bar">
              <span className="count-pill">선택 {selected.size}개 대상</span>
              <input
                aria-label={replaceRegex ? '찾을 정규식' : '찾을 문자열'}
                placeholder={replaceRegex ? '찾을 정규식 (예: ([^.!?])"$)' : '찾을 문자열'}
                value={find}
                onChange={(e) => setFind(e.target.value)}
              />
              <button
                type="button"
                className="compact-btn regex-toggle-btn"
                aria-pressed={replaceRegex}
                aria-label="정규식 사용"
                title="정규식 사용 ($1, $2 캡처 그룹 · \n 줄바꿈 · /패턴/플래그 지원)"
                onClick={() => setReplaceRegex((v) => !v)}
              >
                .*
              </button>
              <span className="replace-arrow">→</span>
              <input
                aria-label="바꿀 문자열"
                placeholder={replaceRegex ? '바꿀 문자열 ($1, \\n 사용 가능)' : '바꿀 문자열'}
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
              <button
                type="button"
                className="primary compact-btn"
                disabled={!find || !selected.size}
                onClick={() => {
                  if (replaceRegex) {
                    try {
                      compileUserRegex(find, { global: true });
                    } catch (err) {
                      notifyError(err instanceof Error ? err.message : String(err));
                      return;
                    }
                  }
                  const count = p.blocks.filter(
                    (b) => selected.has(b.id) && hasReplaceMatch(b.text, find, replaceRegex),
                  ).length;
                  if (!count) {
                    setNotice(
                      replaceRegex
                        ? '선택된 블록에서 일치하는 정규식을 찾지 못했습니다.'
                        : '선택된 블록에서 일치하는 문자열을 찾지 못했습니다.',
                    );
                    return;
                  }
                  if (
                    confirm(
                      `${count}개 블록의 본문에서 ${replaceRegex ? '정규식 ' : ''}“${find}” → “${to}”로 모두 치환할까요?`,
                    )
                  ) {
                    commit(replaceBlocks(p, selected, find, to, replaceRegex));
                    setNotice(
                      `${count}개 블록 치환 완료. Ctrl+Z로 한 번에 취소할 수 있습니다.`,
                    );
                  }
                }}
              >
                치환 적용
              </button>
              <button
                type="button"
                className="ghost icon-btn"
                aria-label="치환 바 닫기"
                onClick={() => setReplaceOpen(false)}
              >
                ×
              </button>
            </div>
          )}

          {jumpOpen && (
            <div className="jump-bar">
              {/* <span className="jump-title">라인 이동</span> */}
              <span className="count-pill">전체 {p.blocks.length}개</span>
              <div className="jump-input-wrap">
                <span className="jump-prefix">#</span>
                <input
                  ref={jumpInputRef}
                  type="text"
                  inputMode="numeric"
                  aria-label="이동할 메시지 번호"
                  placeholder={`1 ~ ${p.blocks.length}`}
                  value={jumpValue}
                  onChange={(e) => setJumpValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const num = parseInt(jumpValue.trim().replace(/^[#:]/, ''), 10);
                      if (!isNaN(num)) jumpToLine(num);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setJumpOpen(false);
                    }
                  }}
                />
              </div>
              {parsedJumpTarget ? (
                <span
                  className="jump-preview"
                  title={
                    isSpecialNode(parsedJumpTarget)
                      ? getNodeSummaryLabel(parsedJumpTarget)
                      : `${parsedJumpTarget.speaker || '익명'}: ${parsedJumpTarget.text}`
                  }
                >
                  <strong className="jump-preview-speaker">
                    {isSpecialNode(parsedJumpTarget)
                      ? getNodeTypeLabel(parsedJumpTarget.nodeType ?? 'message')
                      : parsedJumpTarget.speaker || '익명'}
                  </strong>
                  <span className="jump-preview-text">
                    {(() => {
                      const previewStr = isSpecialNode(parsedJumpTarget)
                        ? getNodeSummaryLabel(parsedJumpTarget)
                        : parsedJumpTarget.text ||
                        parsedJumpTarget.diceResult ||
                        '(빈 메시지)';
                      return previewStr.length > 32
                        ? previewStr.slice(0, 32) + '…'
                        : previewStr;
                    })()}
                  </span>
                </span>
              ) : jumpValue.trim() ? (
                <span className="jump-warning">
                  1 ~ {p.blocks.length} 사이 번호 입력
                </span>
              ) : null}
              <button
                type="button"
                className="primary compact-btn"
                disabled={!parsedJumpTarget}
                onClick={() => {
                  const num = parseInt(jumpValue.trim().replace(/^[#:]/, ''), 10);
                  if (!isNaN(num)) jumpToLine(num);
                }}
                title="해당 번호 메시지로 이동 (Enter)"
              >
                이동
              </button>
              <button
                type="button"
                className="ghost icon-btn"
                aria-label="라인 이동 닫기"
                onClick={() => setJumpOpen(false)}
                title="닫기 (Esc)"
              >
                ×
              </button>
            </div>
          )}

          <div className="log-editor-body">
            <CharacterPanel
              open={charBarOpen}
              onToggleOpen={() => setCharBarOpen((v) => !v)}
              project={p}
              commit={commit}
              onSelectForComposer={(char) => {
                const isSystem = char.id === SYSTEM_CHARACTER_ID;
                const defaultIcon = isSystem
                  ? ''
                  : (char.iconUrl || char.faces?.[0]?.iconUrl || '');
                setEyedrop({
                  speaker: isSystem ? SYSTEM_LABEL : char.name,
                  characterId: char.id,
                  iconUrl: defaultIcon,
                  color: isSystem ? '' : (char.color ?? ''),
                  key: Date.now() + Math.random(),
                });
                setComposerFocusRequest((n) => n + 1);
                setNotice(isSystem ? '시스템 메시지 작성으로 전환했습니다.' : `‘${char.name}’ 캐릭터를 입력창에 가져왔습니다.`);
              }}
            />

            <div className="log-main-content">
              <div className="log-scroll-wrapper">
                <div
                  ref={scrollerRef}
                  className={`log-scroll${editorGlobalStyle?.baseTheme === 'log-director' ? ' is-director' : applyStylesInEditor ? ' is-styled' : ''}${showScrollbarOverlay ? ' has-custom-scrollbar' : ''}`}
                  style={
                    editorGlobalStyle
                      ? ({
                        '--styled-page-bg': editorGlobalStyle.pageBgColor,
                        '--styled-container-width': `${editorGlobalStyle.containerWidth}px`,
                        '--styled-message-gap': `${editorGlobalStyle.messageGap ?? 0}px`,
                        '--styled-meta-color': editorGlobalStyle.metaColor,
                        '--styled-divider-color': editorGlobalStyle.dividerColor,
                        '--styled-system-color':
                          editorGlobalStyle.systemDefaults?.textColor ||
                          editorGlobalStyle.systemTextColor,
                        '--styled-system-indent': editorGlobalStyle.messageDefaults
                          ?.avatarHidden
                          ? '0px'
                          : `${(editorGlobalStyle.messageDefaults?.avatarSize ?? 40) + 12}px`,
                        '--styled-font-family':
                          editorGlobalStyle.messageDefaults?.fontFamily ||
                          'system-ui, sans-serif',
                        '--styled-font-size': `${editorGlobalStyle.messageDefaults?.fontSize ?? 16}px`,
                        '--styled-text-color':
                          editorGlobalStyle.messageDefaults?.textColor || (editorGlobalStyle.baseTheme === 'log-director' ? '#e6edf5' : '#eeeeee'),
                      } as React.CSSProperties)
                      : undefined
                  }
                >
                  <div className="log-list">
                    {applyStylesInEditor &&
                      editorGlobalStyle &&
                      startIndex === 0 &&
                      p.title && (
                        <h1
                          className="styled-log-title"
                          style={{
                            color: editorGlobalStyle.titleColor,
                            fontSize: `${editorGlobalStyle.titleSize}px`,
                            textAlign: editorGlobalStyle.titleAlign,
                          }}
                        >
                          {p.title}
                        </h1>
                      )}
                    {!visible.length && (
                      <div className="empty">
                        <h2>
                          {p.blocks.length
                            ? '검색 조건과 일치하는 메시지가 없습니다.'
                            : '로그가 비어있습니다.'}
                        </h2>
                        <p>
                          {p.blocks.length
                            ? '검색어를 수정하거나 필터를 꺼보세요.'
                            : '상단에서 JSON 파일을 열거나 아래 입력창에서 메시지를 작성하세요.'}
                        </p>
                      </div>
                    )}
                    {offsetTop > 0 && (
                      <div
                        style={{ height: offsetTop, pointerEvents: 'none' }}
                        aria-hidden="true"
                      />
                    )}
                    {visible.slice(startIndex, endIndex + 1).map((b) => {
                      const isBulkTarget = !!bulkEdit?.selectedIds.has(b.id);
                      const isBulkRep = bulkEdit?.repId === b.id;
                      const displayBlock =
                        isBulkTarget && bulkEdit ? applyBulkPatch(b, bulkEdit) : b;
                      const sectionInfo = sectionInfoByMessageId.get(b.id);
                      const handleInfo = sectionHandleByBlockId.get(b.id);
                      const collapsedSummary = collapsedSummaryByBlockId.get(b.id);

                      return (
                        <MessageBlock
                          key={b.id}
                          block={displayBlock}
                          lineNumber={lineNumberMap.get(b.id)}
                          itemRef={measureElement}
                          characters={p.characters}
                          channels={channels}
                          display={p.display}
                          editing={!bulkEdit && !isTransferMode && editingId === b.id}
                          setEditing={(value) => {
                            if (bulkEdit || isTransferMode) return;
                            if (value) {
                              setEditingSceneId(null);
                              setEditingSectionId(null);
                            }
                            setEditingId(value ? b.id : null);
                          }}
                          selected={isBulkTarget || (!bulkEdit && selected.has(b.id))}
                          cut={!!cutIds?.has(b.id)}
                          copied={!!copyState?.ids.has(b.id)}
                          cutMode={isTransferMode}
                          pasteIndicator={
                            isTransferMode && pasteTarget?.id === b.id
                              ? pasteTarget.after
                                ? 'after'
                                : 'before'
                              : undefined
                          }
                          onPasteHover={
                            isTransferMode
                              ? (after) =>
                                setPasteTarget((prev) =>
                                  prev?.id === b.id && prev.after === after
                                    ? prev
                                    : { id: b.id, after },
                                )
                              : undefined
                          }
                          onPasteHere={
                            isTransferMode ? (after) => executePaste(b.id, after) : undefined
                          }
                          bulkTarget={isBulkTarget && !isBulkRep}
                          bulkDisabled={!!bulkEdit && !isBulkRep}
                          bulkContext={
                            isBulkRep && bulkEdit
                              ? {
                                count: bulkEdit.selectedIds.size,
                                targetBlocks: bulkTargetBlocks,
                                state: bulkEdit,
                                originalRepText: bulkRepOriginalText,
                                faceCharacter: bulkFaceCharacter,
                                mixedSpeakers: bulkMixedSpeakers,
                                mixedChannels: bulkMixedChannels,
                                hasAnyDice: bulkHasAnyDice,
                                replaceOpen: bulkReplaceOpen,
                                replaceMatchCount: bulkReplaceMatchCount,
                                onToggleReplace: () => setBulkReplaceOpen((v) => !v),
                                onCloseReplace: () => setBulkReplaceOpen(false),
                                onChangeState: (updater) =>
                                  setBulkEdit((prev) => (prev ? updater(prev) : null)),
                                onSave: saveBulkEdit,
                                onCancel: () => {
                                  setBulkEdit(null);
                                  setBulkReplaceOpen(false);
                                },
                                onDelete: deleteSelected,
                              }
                              : undefined
                          }
                          searchMatch={Boolean(searchMatchPredicate?.(b))}
                          styleProps={
                            editorStyleResolver
                              ? editorStyleResolver(displayBlock)
                              : undefined
                          }
                          styleCards={p.styles?.cards ?? []}
                          dividerColor={p.styles?.global.dividerColor}
                          dividerNodeColor={p.styles?.global.dividerNodeColor}
                          dividerNodePosition={p.styles?.global.dividerNodePosition}
                          metaColor={p.styles?.global.metaColor}
                          onJump={
                            !bulkEdit && searchActive && query.trim()
                              ? () => jumpToMessage(b.id)
                              : undefined
                          }
                          onEyedrop={() => eyedropBlock(b)}
                          scene={sceneByMessageId.get(b.id)}
                          section={sectionInfo?.section}
                          sectionMessageCount={handleInfo?.sectionRange.count}
                          showSectionStartHandle={handleInfo?.showStartHandle}
                          showSectionEndHandle={handleInfo?.showEndHandle}
                          collapsedSectionSummary={collapsedSummary}
                          onToggleSectionCollapse={handleToggleSectionCollapse}
                          onSectionHandleDrop={(payload, after) =>
                            handleSectionBoundaryDrop(b.id, payload, after)
                          }
                          onBookmark={
                            !bulkEdit && !isTransferMode ? () => bookmarkMessage(b.id) : undefined
                          }
                          toggle={(keys: SelectionKeys) => {
                            if (bulkEdit) return;
                            const next = selectMessage(
                              selected,
                              selectionAnchor.current,
                              visible.map((item) => item.id),
                              b.id,
                              keys,
                            );
                            const synced = syncSelectionWithCollapsedSections(
                              next.selected,
                              selected,
                              collapsedSummaryByBlockId,
                            );
                            cursorId.current = b.id;
                            selectionAnchor.current = next.anchor;
                            setSelectedRaw(synced);
                            if (isTransferMode) setPasteTarget({ id: b.id, after: true });
                          }}
                          onSplit={(draft, cursor, options) => requestOperation({ kind: 'split', draft, cursor }, options)}
                          save={(next) => commit(saveEditedBlock(p, next))}
                          remove={() => {
                            commit({
                              ...p,
                              blocks: p.blocks.filter((x) => x.id !== b.id),
                            });
                            setSelected(
                              new Set([...selected].filter((id) => id !== b.id)),
                            );
                          }}
                          drop={(id, after) => {
                            if (bulkEdit || isTransferMode) return;
                            const draggedCollapsed = collapsedSummaryByBlockId.get(id);
                            let movingIds: Set<string>;
                            if (selected.has(id) && selected.size > 1) {
                              movingIds = draggedCollapsed
                                ? new Set([...selected, ...draggedCollapsed.sectionRange.blockIds])
                                : selected;
                            } else if (draggedCollapsed) {
                              movingIds = new Set(draggedCollapsed.sectionRange.blockIds);
                            } else {
                              movingIds = new Set([id]);
                            }
                            const dropTargetId =
                              after && collapsedSummaryByBlockId.has(b.id)
                                ? collapsedSummaryByBlockId.get(b.id)!.endBlockId
                                : b.id;
                            const blocks = moveBlocks(
                              p.blocks,
                              movingIds,
                              dropTargetId,
                              after,
                            );
                            if (blocks !== p.blocks) commit({ ...p, blocks });
                          }}
                        />
                      );
                    })}
                    {offsetBottom > 0 && (
                      <div
                        style={{ height: offsetBottom, pointerEvents: 'none' }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>

                {showScrollbarOverlay && (
                  <TimelineScrollbarOverlay
                    items={visible}
                    scrollerRef={scrollerRef}
                    positions={positions}
                    totalHeight={totalHeight}
                    scrollTop={scrollTop}
                    viewportHeight={viewportHeight}
                    scenes={p.scenes}
                    selectedIds={bulkEdit ? bulkEdit.selectedIds : selected}
                    searchMatchPredicate={searchMatchPredicate}
                    searchFilterActive={searchActive}
                    query={query}
                  />
                )}
              </div>

              <Composer
                characters={p.characters ?? []}
                channels={channels}
                send={addMessage}
                disabled={isTransferMode || !!bulkEdit}
                eyedrop={eyedrop}
                focusRequest={composerFocusRequest}
                autoWrapQuotes={p.display?.autoWrapQuotes ?? true}
                onSaveQuickSlot={saveQuickSlot}
                externalChannel={externalComposerChannel}
              />
            </div>

            <SceneSidebar
              open={sceneBarOpen}
              onToggleOpen={() => setSceneBarOpen((v) => !v)}
              scenes={p.scenes ?? []}
              sections={p.sections ?? []}
              blocks={p.blocks}
              activeMessageId={cursorId.current ?? [...selected].at(-1) ?? null}
              selectedIds={bulkEdit ? bulkEdit.selectedIds : selected}
              canAddFromSelection={
                !isTransferMode && !bulkEdit && !editingId && sectionSelectionCheck.ok
              }
              addSectionTitle={
                sectionSelectionCheck.ok
                  ? '선택한 연속 메시지로 섹션 추가'
                  : sectionSelectionCheck.reason
              }
              editingSceneId={editingSceneId}
              onEditingSceneChange={(sceneId) => {
                if (sceneId) {
                  setEditingId(null);
                  setBulkEdit(null);
                  setEditingSectionId(null);
                }
                setEditingSceneId(sceneId);
              }}
              focusSceneId={focusSceneId}
              onClearFocusScene={() => setFocusSceneId(null)}
              editingSectionId={editingSectionId}
              onEditingSectionChange={(sectionId) => {
                if (sectionId) {
                  setEditingId(null);
                  setBulkEdit(null);
                  setEditingSceneId(null);
                }
                setEditingSectionId(sectionId);
              }}
              focusSectionId={focusSectionId}
              onClearFocusSection={() => setFocusSectionId(null)}
              onAddFromSelection={addSectionFromCurrentSelection}
              onSelectScene={(scene, keys) => {
                if (keys?.ctrlKey || keys?.shiftKey) {
                  const range = computeSceneRanges(p.scenes, p.blocks).find(
                    (r) => r.scene.id === scene.id,
                  );
                  if (range) {
                    applySidebarGroupSelection(
                      scene.name || '장면',
                      range.blockIds,
                      keys,
                    );
                  }
                  return;
                }
                jumpToScene(scene);
              }}
              onRenameScene={(sceneId, name) =>
                commit({
                  ...p,
                  scenes: updateSceneName(p.scenes, p.blocks, sceneId, name),
                })
              }
              onRemoveScene={(sceneId) => {
                commit({
                  ...p,
                  scenes: removeScene(p.scenes, p.blocks, sceneId),
                });
                if (editingSceneId === sceneId) {
                  setEditingSceneId(null);
                }
                setNotice('장면 북마크를 삭제했습니다.');
              }}
              onSelectSection={(section, keys) => {
                if (keys?.ctrlKey || keys?.shiftKey) {
                  const range = sectionRanges.find(
                    (r) => r.section.id === section.id,
                  );
                  if (range) {
                    applySidebarGroupSelection(
                      section.name || '섹션',
                      range.blockIds,
                      keys,
                    );
                  }
                  return;
                }
                jumpToSection(section);
              }}
              onRenameSection={(sectionId, name) =>
                commit({
                  ...p,
                  sections: updateSectionName(p.sections, p.scenes, p.blocks, sectionId, name),
                })
              }
              onRemoveSection={(sectionId) => {
                commit({
                  ...p,
                  sections: removeSection(p.sections, p.scenes, p.blocks, sectionId),
                });
                if (editingSectionId === sectionId) {
                  setEditingSectionId(null);
                }
                setNotice('섹션을 삭제했습니다.');
              }}
              onToggleCollapseSection={handleToggleSectionCollapse}
            />
          </div>

          <div className="status-bar">
            <span role="status" className="status-notice">
              {notice}
            </span>
            <span className="status-meta">
              전체 {p.blocks.length.toLocaleString()} · 선택{' '}
              {selected.size.toLocaleString()}
            </span>
          </div>
        </main>
      </div>
    </ImagePoolContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <>
    <ToastHost />
    <ImageLoupeOverlay />
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </>,
);
