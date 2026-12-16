import { useEffect, useRef, useState } from 'react';
import type { Block, Scene, Section } from './core';
import { computeSceneRanges, computeSectionRanges, type SectionRange } from './scenes';
import { getNodeSummaryLabel, getNodeTypeLabel, isSpecialNode } from './nodes';
import { BookmarkRibbon } from './BookmarkRibbon';

export type SidebarSelectKeys = {
  ctrlKey: boolean;
  shiftKey: boolean;
};

export function SceneSidebar({
  open,
  onToggleOpen,
  scenes,
  sections = [],
  blocks,
  activeMessageId,
  selectedIds,
  canAddFromSelection,
  addSectionTitle,
  editingSceneId: propEditingSceneId,
  onEditingSceneChange,
  focusSceneId,
  onClearFocusScene,
  editingSectionId: propEditingSectionId,
  onEditingSectionChange,
  focusSectionId,
  onClearFocusSection,
  onAddFromSelection,
  onSelectScene,
  onRenameScene,
  onRemoveScene,
  onSelectSection,
  onRenameSection,
  onRemoveSection,
  onToggleCollapseSection,
}: {
  open: boolean;
  onToggleOpen: () => void;
  scenes: Scene[];
  sections?: Section[];
  blocks: Block[];
  activeMessageId: string | null;
  selectedIds?: Set<string>;
  canAddFromSelection: boolean;
  addSectionTitle?: string;
  editingSceneId?: string | null;
  onEditingSceneChange?: (sceneId: string | null) => void;
  focusSceneId: string | null;
  onClearFocusScene: () => void;
  editingSectionId?: string | null;
  onEditingSectionChange?: (sectionId: string | null) => void;
  focusSectionId?: string | null;
  onClearFocusSection?: () => void;
  onAddFromSelection: () => void;
  onSelectScene: (scene: Scene, keys?: SidebarSelectKeys) => void;
  onRenameScene: (sceneId: string, name: string) => void;
  onRemoveScene: (sceneId: string) => void;
  onSelectSection?: (section: Section, keys?: SidebarSelectKeys) => void;
  onRenameSection?: (sectionId: string, name: string) => void;
  onRemoveSection?: (sectionId: string) => void;
  onToggleCollapseSection?: (sectionId: string) => void;
}) {
  const isControlled = propEditingSceneId !== undefined;
  const [localEditingSceneId, setLocalEditingSceneId] = useState<string | null>(null);
  const editingSceneId = isControlled ? propEditingSceneId : localEditingSceneId;

  const isSectionControlled = propEditingSectionId !== undefined;
  const [localEditingSectionId, setLocalEditingSectionId] = useState<string | null>(null);
  const editingSectionId = isSectionControlled
    ? propEditingSectionId
    : localEditingSectionId;

  const [draftName, setDraftName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const draftNameRef = useRef(draftName);
  draftNameRef.current = draftName;
  const prevEditingIdRef = useRef<string | null>(null);

  const [draftSectionName, setDraftSectionName] = useState('');
  const sectionInputRef = useRef<HTMLInputElement | null>(null);
  const draftSectionNameRef = useRef(draftSectionName);
  draftSectionNameRef.current = draftSectionName;
  const prevEditingSectionIdRef = useRef<string | null>(null);

  const ranges = computeSceneRanges(scenes, blocks);
  const sectionRanges = computeSectionRanges(sections, scenes, blocks);
  const sectionsBySceneId = new Map<string, SectionRange[]>();
  for (const sr of sectionRanges) {
    const list = sectionsBySceneId.get(sr.scene.id);
    if (list) list.push(sr);
    else sectionsBySceneId.set(sr.scene.id, [sr]);
  }
  const blockMap = new Map(blocks.map((b) => [b.id, b]));

  function setEditingIdState(id: string | null) {
    if (isControlled) {
      onEditingSceneChange?.(id);
    } else {
      setLocalEditingSceneId(id);
    }
  }

  function setEditingSectionIdState(id: string | null) {
    if (isSectionControlled) {
      onEditingSectionChange?.(id);
    } else {
      setLocalEditingSectionId(id);
    }
  }

  function startEdit(scene: Scene) {
    setEditingSectionIdState(null);
    setEditingIdState(scene.id);
    setDraftName(scene.name);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }

  function commitEdit(scene: Scene) {
    const nextName = draftName.trim() || scene.name || '장면';
    if (nextName !== scene.name) {
      onRenameScene(scene.id, nextName);
    }
    prevEditingIdRef.current = null;
    setEditingIdState(null);
  }

  function cancelEdit() {
    prevEditingIdRef.current = null;
    setEditingIdState(null);
  }

  function startEditSection(section: Section) {
    setEditingIdState(null);
    setEditingSectionIdState(section.id);
    setDraftSectionName(section.name);
    requestAnimationFrame(() => {
      sectionInputRef.current?.focus();
      sectionInputRef.current?.select();
    });
  }

  function commitEditSection(section: Section) {
    const nextName = draftSectionName.trim() || section.name || '섹션';
    if (nextName !== section.name) {
      onRenameSection?.(section.id, nextName);
    }
    prevEditingSectionIdRef.current = null;
    setEditingSectionIdState(null);
  }

  function cancelEditSection() {
    prevEditingSectionIdRef.current = null;
    setEditingSectionIdState(null);
  }

  // 외부(예: 메시지 편집 진입)에서 editingSceneId가 해제되었을 때, 수정 중이던 이름이 있다면 자동 저장
  useEffect(() => {
    if (prevEditingIdRef.current && !editingSceneId) {
      const prevId = prevEditingIdRef.current;
      const scene = scenes.find((s) => s.id === prevId);
      if (scene) {
        const nextName = draftNameRef.current.trim() || scene.name || '장면';
        if (nextName !== scene.name) {
          onRenameScene(scene.id, nextName);
        }
      }
    }
    prevEditingIdRef.current = editingSceneId;
  }, [editingSceneId, scenes, onRenameScene]);

  useEffect(() => {
    if (prevEditingSectionIdRef.current && !editingSectionId) {
      const prevId = prevEditingSectionIdRef.current;
      const sec = sections.find((s) => s.id === prevId);
      if (sec) {
        const nextName = draftSectionNameRef.current.trim() || sec.name || '섹션';
        if (nextName !== sec.name) {
          onRenameSection?.(sec.id, nextName);
        }
      }
    }
    prevEditingSectionIdRef.current = editingSectionId;
  }, [editingSectionId, sections, onRenameSection]);

  useEffect(() => {
    if (!open || !focusSceneId) return;
    const target = scenes.find((s) => s.id === focusSceneId);
    if (!target) return;
    setEditingSectionIdState(null);
    setEditingIdState(target.id);
    setDraftName(target.name);
    onClearFocusScene();
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [open, focusSceneId, scenes, onClearFocusScene, isControlled, onEditingSceneChange]);

  useEffect(() => {
    if (!open || !focusSectionId) return;
    const target = sections.find((s) => s.id === focusSectionId);
    if (!target) return;
    setEditingIdState(null);
    setEditingSectionIdState(target.id);
    setDraftSectionName(target.name);
    onClearFocusSection?.();
    requestAnimationFrame(() => {
      sectionInputRef.current?.focus();
      sectionInputRef.current?.select();
    });
  }, [
    open,
    focusSectionId,
    sections,
    onClearFocusSection,
    isSectionControlled,
    onEditingSectionChange,
  ]);

  if (!open) {
    return (
      <aside className="scene-sidebar is-collapsed" aria-label="장면 사이드바 (접힘)">
        <button
          type="button"
          className="scene-sidebar-expand-btn"
          title="장면 바 열기"
          aria-label="장면 바 열기"
          onClick={onToggleOpen}
        >
          <span className="scene-star-icon">★</span>
        </button>
      </aside>
    );
  }

  return (
    <aside className="scene-sidebar" aria-label="장면 관리 바">
      <div className="scene-sidebar-head">
        <div className="scene-sidebar-title">
          <span className="scene-star-icon">★</span>
          <span>장면 {ranges.length}개</span>
        </div>
        <div className="scene-sidebar-actions">
          <button
            type="button"
            className="primary compact-btn"
            disabled={!canAddFromSelection}
            title={
              addSectionTitle ??
              (canAddFromSelection
                ? '현재 선택한 연속 메시지로 섹션 추가'
                : '장면 구간 안에서 연속된 메시지를 먼저 선택하세요')
            }
            onClick={onAddFromSelection}
          >
            ＋ 섹션
          </button>
          <button
            type="button"
            className="ghost icon-btn"
            title="장면 바 접기"
            aria-label="장면 바 접기"
            onClick={onToggleOpen}
          >
            ▸
          </button>
        </div>
      </div>

      <div className="scene-sidebar-list" role="list">
        {!ranges.length && (
          <div className="scene-empty">
            <p>등록된 장면이 없습니다.</p>
            <small>
              메시지에 마우스를 올려 우상단의 <strong>★</strong> 버튼을 누르면 장면을
              등록할 수 있습니다.
            </small>
          </div>
        )}
        {ranges.map(({ scene, startIndex, count, blockIds }, idx) => {
          const refBlock = blockMap.get(scene.messageId);
          const isCurrent = activeMessageId === scene.messageId;
          const isEditing = editingSceneId === scene.id;
          const isGroupSelected =
            Boolean(selectedIds?.size) &&
            blockIds.size > 0 &&
            [...blockIds].every((id) => selectedIds?.has(id));
          const isSpecial = refBlock ? isSpecialNode(refBlock) : false;
          const speakerLabel = isSpecial && refBlock
            ? getNodeTypeLabel(refBlock.nodeType ?? 'message')
            : refBlock?.sourceType === 'system'
              ? 'SYSTEM'
              : refBlock?.speaker || '이름 없음';
          const snippet = (
            isSpecial && refBlock
              ? getNodeSummaryLabel(refBlock)
              : refBlock?.text || refBlock?.diceResult || '빈 메시지'
          ).replace(/\s+/g, ' ');
          const sceneSections = sectionsBySceneId.get(scene.id) ?? [];

          return (
            <div
              key={scene.id}
              role="listitem"
              className={`scene-card ${isCurrent ? 'is-active' : ''} ${isGroupSelected ? 'is-group-selected' : ''} ${isEditing ? 'is-editing' : ''}`}
              onMouseDown={(e) => {
                if (e.shiftKey || e.detail > 1) e.preventDefault();
              }}
              onClick={(e) => {
                const ctrlKey = e.ctrlKey || e.metaKey;
                const shiftKey = e.shiftKey;
                if (!ctrlKey && !shiftKey && e.detail > 1) return;
                onSelectScene(scene, { ctrlKey, shiftKey });
              }}
              onDoubleClick={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.stopPropagation();
                startEdit(scene);
              }}
            >
              <div className="scene-card-top">
                <button
                  type="button"
                  className="scene-index-ribbon-btn"
                  title="장면 제목 편집"
                  aria-label={`장면 ${idx + 1} 제목 편집`}
                  onClick={(e) => {
                    e.stopPropagation();
                    startEdit(scene);
                  }}
                >
                  <BookmarkRibbon className="scene-index-ribbon">
                    #{idx + 1}
                  </BookmarkRibbon>
                </button>
                {isEditing ? (
                  <input
                    ref={inputRef}
                    className="scene-name-input"
                    aria-label={`장면 ${idx + 1} 이름`}
                    placeholder="장면 이름 입력…"
                    value={draftName}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        commitEdit(scene);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        cancelEdit();
                      }
                    }}
                  />
                ) : (
                  <strong
                    className="scene-name-text"
                    title="클릭: 이동 · Ctrl+클릭: 메시지 선택 추가/제외 · Shift+클릭: 선택 갱신 · 더블클릭: 편집"
                  >
                    {scene.name || '이름 없는 장면'}
                  </strong>
                )}
                {isEditing ? (
                  <button
                    type="button"
                    className="primary compact-btn scene-save-btn"
                    title="장면 이름 저장 (Enter)"
                    onClick={(e) => {
                      e.stopPropagation();
                      commitEdit(scene);
                    }}
                  >
                    저장
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ghost icon-btn scene-remove-btn"
                    title="장면 북마크 삭제"
                    aria-label={`${scene.name || '장면'} 삭제`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveScene(scene.id);
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              {isEditing && (
                <div className="scene-card-ref">
                  <span className="scene-ref-meta">
                    #{startIndex + 1} · <strong>{speakerLabel}</strong>
                    <span className="scene-ref-count">{count}개 메시지</span>
                  </span>
                  <span className="scene-ref-snippet">{snippet}</span>
                </div>
              )}
              {sceneSections.length > 0 && (
                <div
                  className="scene-card-sections"
                  role="list"
                  aria-label="장면 내 섹션"
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  {sceneSections.map((sr) => {
                    const sec = sr.section;
                    const secActive = activeMessageId ? sr.blockIds.has(activeMessageId) : false;
                    const secGroupSelected =
                      Boolean(selectedIds?.size) &&
                      sr.blockIds.size > 0 &&
                      [...sr.blockIds].every((id) => selectedIds?.has(id));
                    const secEditing = editingSectionId === sec.id;
                    const secFirstBlock = blockMap.get(sec.startMessageId);
                    const secSnippet = (
                      secFirstBlock && isSpecialNode(secFirstBlock)
                        ? getNodeSummaryLabel(secFirstBlock)
                        : secFirstBlock?.text || secFirstBlock?.diceResult || '빈 메시지'
                    ).replace(/\s+/g, ' ');
                    const rangeLabel =
                      sr.startIndex === sr.endIndex
                        ? `#${sr.startIndex + 1}`
                        : `#${sr.startIndex + 1}~#${sr.endIndex + 1}`;
                    return (
                      <div
                        key={sec.id}
                        role="listitem"
                        className={`section-card ${secActive ? 'is-active' : ''} ${secGroupSelected ? 'is-group-selected' : ''} ${secEditing ? 'is-editing' : ''}`}
                        onMouseDown={(e) => {
                          if (e.shiftKey || e.detail > 1) e.preventDefault();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          const ctrlKey = e.ctrlKey || e.metaKey;
                          const shiftKey = e.shiftKey;
                          if (!ctrlKey && !shiftKey && e.detail > 1) return;
                          onSelectSection?.(sec, { ctrlKey, shiftKey });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                          startEditSection(sec);
                        }}
                      >
                        <div className="section-card-top">
                          {onToggleCollapseSection ? (
                            <button
                              type="button"
                              className={`section-collapse-btn ${sec.collapsed ? 'is-collapsed' : ''}`}
                              title={sec.collapsed ? '타임라인에서 섹션 펼치기' : '타임라인에서 섹션 접기'}
                              aria-label={sec.collapsed ? '섹션 펼치기' : '섹션 접기'}
                              aria-expanded={!sec.collapsed}
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleCollapseSection(sec.id);
                              }}
                            >
                              {sec.collapsed ? '▸' : '▾'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="section-icon-btn"
                              title="섹션 제목 편집"
                              aria-label={`섹션 ${sec.name || '섹션'} 제목 편집`}
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditSection(sec);
                              }}
                            >
                              §
                            </button>
                          )}
                          {secEditing ? (
                            <input
                              ref={sectionInputRef}
                              className="section-name-input"
                              aria-label="섹션 이름"
                              placeholder="섹션 이름 입력…"
                              value={draftSectionName}
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onChange={(e) => setDraftSectionName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.nativeEvent.isComposing) return;
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  commitEditSection(sec);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  cancelEditSection();
                                }
                              }}
                            />
                          ) : (
                            <span
                              className="section-name-text"
                              title="클릭: 이동 · Ctrl+클릭: 메시지 선택 추가/제외 · Shift+클릭: 선택 갱신 · 더블클릭: 이름 수정"
                            >
                              {sec.name || '이름 없는 섹션'}
                            </span>
                          )}
                          {/* {!secEditing && (
                            <span className="section-inline-range">{rangeLabel}</span>
                          )} */}
                          {secEditing ? (
                            <button
                              type="button"
                              className="primary compact-btn section-save-btn"
                              title="섹션 이름 저장 (Enter)"
                              onClick={(e) => {
                                e.stopPropagation();
                                commitEditSection(sec);
                              }}
                            >
                              저장
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="ghost icon-btn section-remove-btn"
                              title="섹션 삭제"
                              aria-label={`${sec.name || '섹션'} 삭제`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveSection?.(sec.id);
                              }}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        {secEditing && (
                          <div className="section-card-ref">
                            <span className="section-ref-meta">
                              <span>{rangeLabel}</span>
                              <span className="section-ref-count">{sr.count}개</span>
                            </span>
                            <span className="section-ref-snippet">{secSnippet}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
