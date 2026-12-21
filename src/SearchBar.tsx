import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Block, Character, Scene } from './core';
import type { StyleCard } from './styles';
import { SYSTEM_CHARACTER_ID } from './systemCharacter';
import { fuzzyName } from './characters';
import { formatChannelLabel, type ChannelSummary } from './channels';
import { CharacterCard } from './CharacterCard';
import { computeSceneRanges } from './scenes';
import {
  applyChipEditCommit,
  formatChipDisplay,
  formatChipForEdit,
  formatChipToken,
  IS_FLAGS,
  parseQueryToChipsAndText,
  tokenizeQuery,
  tryParseFilterToken,
  type SearchChip,
  parseFilterValueInput,
  splitSearchTokens,
} from './query';
import { tryCompileUserRegex } from './inline';
import { notifyError } from './Toast';

const HISTORY_STORAGE_KEY = 'log-director:search-history';
const LEGACY_HISTORY_STORAGE_KEY = 'log-studio:search-history';
const MAX_HISTORY = 6;

type SuggestionItem =
  | {
    id: string;
    section: string;
    kind: 'prefix';
    prefix: string;
    icon: string;
    label: string;
    syntax: string;
    description: string;
  }
  | {
    id: string;
    section: string;
    kind: 'chip';
    chip: Omit<SearchChip, 'id'>;
    icon: string;
    label: string;
    syntax: string;
    meta?: string;
    characterCard?: { name: string; iconUrl: string; color: string };
  }
  | {
    id: string;
    section: string;
    kind: 'text-commit';
    icon: string;
    label: string;
    syntax: string;
  }
  | {
    id: string;
    section: string;
    kind: 'history';
    query: string;
    icon: string;
    label: string;
  }
  | {
    id: string;
    section: string;
    kind: 'invalid-regex';
    pattern: string;
    icon: string;
    label: string;
    syntax: string;
  };

function loadSearchHistory(): string[] {
  try {
    const raw =
      localStorage.getItem(HISTORY_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && !!x.trim());
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveSearchHistory(list: string[]) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
  } catch {
    // ignore storage errors
  }
}

function splitTrailingToken(input: string): {
  leading: string;
  activeToken: string;
} {
  if (!input) {
    return { leading: input, activeToken: '' };
  }
  const tokens = splitSearchTokens(input);
  if (!tokens.length) {
    return { leading: input, activeToken: '' };
  }
  const last = tokens[tokens.length - 1];
  if (last.end < input.length) {
    return { leading: input, activeToken: '' };
  }
  return {
    leading: input.slice(0, last.start),
    activeToken: last.raw,
  };
}

export function SearchBar({
  inputRef,
  query,
  searchActive,
  minimized = false,
  blocks,
  characters,
  channels,
  scenes = [],
  styleCards = [],
  onActivate,
  onChangeQuery,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  query: string;
  searchActive: boolean;
  minimized?: boolean;
  blocks: Block[];
  characters: Character[];
  channels: ChannelSummary[];
  scenes?: Scene[];
  styleCards?: StyleCard[];
  onActivate: () => void;
  onChangeQuery: (nextQuery: string) => void;
}) {
  const initialParsed = useMemo(() => parseQueryToChipsAndText(query), []);
  const [chips, setChips] = useState<SearchChip[]>(initialParsed.chips);
  const [text, setText] = useState<string>(initialParsed.text);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [focusedChipIndex, setFocusedChipIndex] = useState<number | null>(null);
  const [editingChipIndex, setEditingChipIndex] = useState<number | null>(null);
  const [editingChipText, setEditingChipText] = useState<string>('');
  const [history, setHistory] = useState<string[]>(() => loadSearchHistory());

  const containerRef = useRef<HTMLDivElement>(null);
  const chipEditInputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();

  function buildFullQuery(
    nextChips: SearchChip[],
    nextText: string,
    editIdx: number | null = null,
    editDraft = '',
  ): string {
    const chipTokens: string[] = [];
    nextChips.forEach((c, idx) => {
      if (editIdx === idx) {
        const trimmedDraft = editDraft.trim();
        if (trimmedDraft) chipTokens.push(trimmedDraft);
      } else {
        chipTokens.push(formatChipToken(c));
      }
    });
    const chipPart = chipTokens.join(' ');
    const textPart = nextText.trim();
    return [chipPart, textPart].filter(Boolean).join(' ');
  }

  // 외부에서 query가 초기화된 경우(예: 필터 해제 등) 동기화
  useEffect(() => {
    const currentBuilt = buildFullQuery(
      chips,
      text,
      editingChipIndex,
      editingChipText,
    );
    if (query === currentBuilt) return;
    setEditingChipIndex(null);
    setEditingChipText('');
    if (!query.trim()) {
      setChips([]);
      setText('');
      setFocusedChipIndex(null);
    } else {
      const parsed = parseQueryToChipsAndText(query);
      setChips(parsed.chips);
      setText(parsed.text);
    }
  }, [query]);

  function startEditingChip(
    idx: number,
    baseChips: SearchChip[] = chips,
  ) {
    const target = baseChips[idx];
    if (!target) return;
    const { text: initText, valueStart } = formatChipForEdit(target);
    setEditingChipIndex(idx);
    setEditingChipText(initText);
    setFocusedChipIndex(null);
    setActiveIndex(0);
    setDropdownOpen(true);
    onActivate();
    requestAnimationFrame(() => {
      const el = chipEditInputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(valueStart, initText.length);
      }
    });
  }

  function cancelEditingChip(focusChipAfter = true) {
    const prevIdx = editingChipIndex;
    setEditingChipIndex(null);
    setEditingChipText('');
    setDropdownOpen(false);
    const full = buildFullQuery(chips, text);
    onChangeQuery(full);
    if (focusChipAfter && prevIdx !== null && prevIdx < chips.length) {
      setFocusedChipIndex(prevIdx);
      inputRef.current?.focus();
    }
  }

  function commitEditingChip(
    silentFallbackOnError = false,
  ): { chips: SearchChip[]; text: string } | null {
    if (editingChipIndex === null) return { chips, text };
    const res = applyChipEditCommit(chips, editingChipIndex, editingChipText, text);
    if (!res.ok) {
      if (silentFallbackOnError) {
        setEditingChipIndex(null);
        setEditingChipText('');
        onChangeQuery(buildFullQuery(chips, text));
        return { chips, text };
      }
      notifyError(res.error);
      chipEditInputRef.current?.focus();
      return null;
    }
    setEditingChipIndex(null);
    setEditingChipText('');
    updateSearch(res.chips, res.text, true);
    setDropdownOpen(false);
    return { chips: res.chips, text: res.text };
  }

  const commitEditingRef = useRef(commitEditingChip);
  commitEditingRef.current = commitEditingChip;

  useEffect(() => {
    if (!dropdownOpen && editingChipIndex === null) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (target.isConnected && !containerRef.current?.contains(target)) {
        if (editingChipIndex !== null) {
          commitEditingRef.current(true);
        }
        setDropdownOpen(false);
        setFocusedChipIndex(null);
      }
    }
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [dropdownOpen, editingChipIndex]);

  function recordHistory(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setHistory((prev) => {
      const next = [trimmed, ...prev.filter((item) => item !== trimmed)].slice(
        0,
        MAX_HISTORY,
      );
      saveSearchHistory(next);
      return next;
    });
  }

  function removeHistoryItem(targetQuery: string) {
    setHistory((prev) => {
      const next = prev.filter((item) => item !== targetQuery);
      saveSearchHistory(next);
      return next;
    });
  }

  function updateSearch(
    nextChips: SearchChip[],
    nextText: string,
    saveToHistory = false,
  ) {
    setChips(nextChips);
    setText(nextText);
    setFocusedChipIndex(null);
    const full = buildFullQuery(nextChips, nextText);
    onActivate();
    onChangeQuery(full);
    if (saveToHistory && full) {
      recordHistory(full);
    }
  }

  // 캐릭터 및 미연결 화자 목록 집계
  const speakerCandidates = useMemo(() => {
    const counts = new Map<
      string,
      { name: string; count: number; isLinked: boolean; iconUrl: string; color: string }
    >();
    for (const c of characters) {
      if (c.id === SYSTEM_CHARACTER_ID) continue;
      counts.set(c.name, {
        name: c.name,
        count: 0,
        isLinked: true,
        iconUrl: c.iconUrl || c.faces[0]?.iconUrl || '',
        color: c.color || '',
      });
    }
    for (const b of blocks) {
      if (b.sourceType === 'system' || b.characterId === SYSTEM_CHARACTER_ID) continue;
      const linkedChar = b.characterId
        ? characters.find((c) => c.id === b.characterId)
        : undefined;
      const speakerName = linkedChar?.name || b.speaker || '';
      if (!speakerName) continue;
      const existing = counts.get(speakerName);
      if (existing) {
        existing.count += 1;
        if (!existing.iconUrl && b.iconUrl) existing.iconUrl = b.iconUrl;
        if (!existing.color && b.color) existing.color = b.color;
      } else {
        counts.set(speakerName, {
          name: speakerName,
          count: 1,
          isLinked: !!linkedChar,
          iconUrl:
            linkedChar?.iconUrl || linkedChar?.faces[0]?.iconUrl || b.iconUrl || '',
          color: linkedChar?.color || b.color || '',
        });
      }
    }
    return [...counts.values()];
  }, [blocks, characters]);

  const isEditingChip =
    editingChipIndex !== null &&
    editingChipIndex >= 0 &&
    editingChipIndex < chips.length;
  const trailingSplit = splitTrailingToken(text);
  const chipSplit = isEditingChip
    ? splitTrailingToken(editingChipText)
    : { leading: '', activeToken: '' };
  const leading = isEditingChip ? chipSplit.leading : trailingSplit.leading;
  const activeToken = isEditingChip ? chipSplit.activeToken : trailingSplit.activeToken;
  const sceneRanges = useMemo(() => computeSceneRanges(scenes, blocks), [scenes, blocks]);

  // 컨텍스트 드롭다운 항목 생성
  const suggestions = useMemo<SuggestionItem[]>(() => {
    const items: SuggestionItem[] = [];
    const lowerToken = activeToken.toLowerCase();

    // 1. from: 또는 -from: (캐릭터 검색)
    if (lowerToken.startsWith('from:') || lowerToken.startsWith('-from:')) {
      const negative = lowerToken.startsWith('-');
      const rawVal = parseFilterValueInput(activeToken.slice(negative ? 6 : 5));
      const sub = rawVal.toLowerCase();
      const section = negative ? '제외할 캐릭터 (-from:)' : '캐릭터로 검색 (from:)';

      const matched = speakerCandidates.filter(
        (s) => !sub || fuzzyName(s.name, sub) || s.name.toLowerCase().includes(sub),
      );

      for (const s of matched) {
        items.push({
          id: `from-${negative ? 'neg' : 'pos'}-${s.name}`,
          section,
          kind: 'chip',
          chip: { key: 'from', value: s.name, negative },
          icon: negative ? '-👤' : '👤',
          label: s.name,
          syntax: `${negative ? '-' : ''}from:${s.name}`,
          meta: `${s.isLinked ? '캐릭터' : '화자'} · ${s.count}`,
          characterCard: { name: s.name, iconUrl: s.iconUrl, color: s.color },
        });
      }

      if (
        rawVal.trim() &&
        !matched.some((s) => s.name.toLowerCase() === rawVal.trim().toLowerCase())
      ) {
        const clean = rawVal.trim();
        items.push({
          id: `from-custom-${clean}`,
          section,
          kind: 'chip',
          chip: { key: 'from', value: clean, negative },
          icon: negative ? '-👤' : '👤',
          label: `"${clean}" 캐릭터 지정`,
          syntax: `${negative ? '-' : ''}from:${clean}`,
          meta: '직접 지정',
        });
      }
      return items;
    }

    // 2. in: 또는 -in: (채널 검색)
    if (lowerToken.startsWith('in:') || lowerToken.startsWith('-in:')) {
      const negative = lowerToken.startsWith('-');
      const rawVal = parseFilterValueInput(activeToken.slice(negative ? 4 : 3));
      const sub = rawVal.toLowerCase();
      const section = negative ? '제외할 채널 (-in:)' : '채널로 검색 (in:)';

      for (const ch of channels) {
        const label = formatChannelLabel(ch.name);
        const tokenValue = ch.name === '' ? 'none' : ch.name;
        if (
          !sub ||
          label.toLowerCase().includes(sub) ||
          tokenValue.toLowerCase().includes(sub)
        ) {
          items.push({
            id: `in-${negative ? 'neg' : 'pos'}-${tokenValue}`,
            section,
            kind: 'chip',
            chip: { key: 'in', value: tokenValue, negative },
            icon: negative ? '-#' : '#',
            label,
            syntax: `${negative ? '-' : ''}in:${tokenValue}`,
            meta: `${ch.count}건`,
          });
        }
      }

      if (
        rawVal.trim() &&
        !channels.some((c) => c.name.toLowerCase() === rawVal.trim().toLowerCase())
      ) {
        const clean = rawVal.trim();
        items.push({
          id: `in-custom-${clean}`,
          section,
          kind: 'chip',
          chip: { key: 'in', value: clean, negative },
          icon: negative ? '-#' : '#',
          label: `"${clean}" 채널 지정`,
          syntax: `${negative ? '-' : ''}in:${clean}`,
        });
      }
      return items;
    }

    // 3. dice: 또는 -dice: (주사위 판정 텍스트 필터)
    if (lowerToken.startsWith('dice:') || lowerToken.startsWith('-dice:')) {
      const negative = lowerToken.startsWith('-');
      const rawVal = parseFilterValueInput(activeToken.slice(negative ? 6 : 5));
      const clean = rawVal.trim();
      const section = negative ? '제외할 주사위 판정 (-dice:)' : '주사위 필터 (dice:)';

      if (clean) {
        items.push({
          id: `dice-custom-${clean}`,
          section,
          kind: 'chip',
          chip: { key: 'dice', value: clean, negative },
          icon: negative ? '-🎲' : '🎲',
          label: `"${clean}" 판정 검색`,
          syntax: `${negative ? '-' : ''}dice:${clean}`,
        });
      }

      const presets = ['성공', '실패', '크리티컬', '펌블', '1D100', '2D6'];
      for (const kw of presets) {
        if (!clean || (kw.toLowerCase().includes(clean.toLowerCase()) && kw !== clean)) {
          items.push({
            id: `dice-preset-${kw}`,
            section,
            kind: 'chip',
            chip: { key: 'dice', value: kw, negative },
            icon: negative ? '-🎲' : '🎲',
            label: kw,
            syntax: `${negative ? '-' : ''}dice:${kw}`,
            meta: '판정 키워드',
          });
        }
      }
      return items;
    }

    // 4. is: 또는 -is: (상태 필터)
    if (lowerToken.startsWith('is:') || lowerToken.startsWith('-is:')) {
      const negative = lowerToken.startsWith('-');
      const sub = activeToken.slice(negative ? 4 : 3).toLowerCase();
      const section = negative ? '제외할 상태 (-is:)' : '상태 필터 (is:)';

      for (const flag of IS_FLAGS) {
        if (
          !sub ||
          flag.value.includes(sub) ||
          flag.label.includes(sub) ||
          flag.description.includes(sub)
        ) {
          items.push({
            id: `is-${negative ? 'neg' : 'pos'}-${flag.value}`,
            section,
            kind: 'chip',
            chip: { key: 'is', value: flag.value, negative },
            icon: `${negative ? '-' : ''}${flag.icon}`,
            label: `${flag.label} — ${flag.description}`,
            syntax: `${negative ? '-' : ''}is:${flag.value}`,
          });
        }
      }
      return items;
    }

    // 4-2. scene: 또는 -scene: (장면 검색)
    if (lowerToken.startsWith('scene:') || lowerToken.startsWith('-scene:')) {
      const negative = lowerToken.startsWith('-');
      const rawVal = parseFilterValueInput(activeToken.slice(negative ? 7 : 6));
      const sub = rawVal.toLowerCase();
      const section = negative ? '제외할 장면 (-scene:)' : '장면으로 검색 (scene:)';

      const matched = sceneRanges.filter(
        (r) =>
          !sub ||
          fuzzyName(r.scene.name, sub) ||
          r.scene.name.toLowerCase().includes(sub),
      );

      for (const r of matched) {
        items.push({
          id: `scene-${negative ? 'neg' : 'pos'}-${r.scene.id}`,
          section,
          kind: 'chip',
          chip: { key: 'scene', value: r.scene.name, negative },
          icon: negative ? '-★' : '★',
          label: r.scene.name,
          syntax: `${negative ? '-' : ''}scene:${r.scene.name}`,
          meta: `장면 · ${r.count}건`,
        });
      }

      if (
        rawVal.trim() &&
        !matched.some((r) => r.scene.name.toLowerCase() === rawVal.trim().toLowerCase())
      ) {
        const clean = rawVal.trim();
        items.push({
          id: `scene-custom-${clean}`,
          section,
          kind: 'chip',
          chip: { key: 'scene', value: clean, negative },
          icon: negative ? '-★' : '★',
          label: `"${clean}" 장면 지정`,
          syntax: `${negative ? '-' : ''}scene:${clean}`,
          meta: '직접 지정',
        });
      }
      return items;
    }

    // 4-3. style: 또는 -style: (스타일 검색)
    if (lowerToken.startsWith('style:') || lowerToken.startsWith('-style:')) {
      const negative = lowerToken.startsWith('-');
      const rawVal = parseFilterValueInput(activeToken.slice(negative ? 7 : 6));
      const sub = rawVal.toLowerCase();
      const section = negative ? '제외할 스타일 (-style:)' : '스타일로 검색 (style:)';

      const matched = styleCards.filter(
        (c) =>
          !sub ||
          fuzzyName(c.name, sub) ||
          c.name.toLowerCase().includes(sub),
      );

      for (const c of matched) {
        items.push({
          id: `style-${negative ? 'neg' : 'pos'}-${c.id}`,
          section,
          kind: 'chip',
          chip: { key: 'style', value: c.name, negative },
          icon: negative ? '-🎨' : '🎨',
          label: c.name,
          syntax: `${negative ? '-' : ''}style:${c.name}`,
          meta: '스타일',
        });
      }

      if (!sub || 'none'.includes(sub) || '스타일 없음'.includes(sub)) {
        items.push({
          id: `style-${negative ? 'neg' : 'pos'}-none`,
          section,
          kind: 'chip',
          chip: { key: 'style', value: 'none', negative },
          icon: negative ? '-🎨' : '🎨',
          label: '(스타일 없음)',
          syntax: `${negative ? '-' : ''}style:none`,
          meta: '스타일 미적용',
        });
      }

      if (
        rawVal.trim() &&
        !matched.some((c) => c.name.toLowerCase() === rawVal.trim().toLowerCase()) &&
        rawVal.trim().toLowerCase() !== 'none'
      ) {
        const clean = rawVal.trim();
        items.push({
          id: `style-custom-${clean}`,
          section,
          kind: 'chip',
          chip: { key: 'style', value: clean, negative },
          icon: negative ? '-🎨' : '🎨',
          label: `"${clean}" 스타일 지정`,
          syntax: `${negative ? '-' : ''}style:${clean}`,
          meta: '직접 지정',
        });
      }
      return items;
    }

    // 4-4. regex: 또는 -regex: (정규식 검색)
    if (lowerToken.startsWith('regex:') || lowerToken.startsWith('-regex:')) {
      const negative = lowerToken.startsWith('-');
      const rawSlice = activeToken.slice(negative ? 7 : 6);
      const pattern = rawSlice.startsWith('"')
        ? parseFilterValueInput(rawSlice)
        : rawSlice.replace(/\\"/g, '"').trim();
      const section = negative ? '제외할 정규식 (-regex:)' : '정규식 검색 (regex:)';

      if (pattern) {
        const compiled = tryCompileUserRegex(pattern);
        if (compiled) {
          const matchCount = blocks.filter(
            (b) =>
              compiled.test(b.text) ||
              (Boolean(b.diceResult) && compiled.test(b.diceResult)),
          ).length;
          items.push({
            id: `regex-custom-${negative ? 'neg' : 'pos'}-${pattern}`,
            section,
            kind: 'chip',
            chip: { key: 'regex', value: pattern, negative },
            icon: negative ? '-.*' : '.*',
            label: `/${pattern}/ 정규식 ${negative ? '제외' : '검색'}`,
            syntax: `${negative ? '-' : ''}regex:${pattern}`,
            meta: `${matchCount}건`,
          });
        } else {
          items.push({
            id: `regex-invalid-${pattern}`,
            section,
            kind: 'invalid-regex',
            pattern,
            icon: '⚠️',
            label: `유효하지 않은 정규식: ${pattern}`,
            syntax: '문법 확인 필요',
          });
        }
      }

      const regexPresets: { pattern: string; label: string }[] = [
        { pattern: '[^.!?…"]"$', label: '문장부호 없이 큰따옴표로 끝나는 대사' },
        { pattern: '^".*"$', label: '큰따옴표로 시작하고 끝나는 대사' },
        { pattern: '^\\(.*\\)$', label: '소괄호로만 이루어진 대사' },
        { pattern: '\\.{3,}', label: '마침표 3개 이상 말줄임표(...)' },
        { pattern: '\\d+', label: '숫자가 포함된 메시지' },
      ];
      for (const preset of regexPresets) {
        if (
          !pattern ||
          (preset.pattern !== pattern &&
            (preset.pattern.toLowerCase().includes(pattern.toLowerCase()) ||
              preset.label.includes(pattern)))
        ) {
          items.push({
            id: `regex-preset-${negative ? 'neg' : 'pos'}-${preset.pattern}`,
            section,
            kind: 'chip',
            chip: { key: 'regex', value: preset.pattern, negative },
            icon: negative ? '-.*' : '.*',
            label: preset.label,
            syntax: `${negative ? '-' : ''}regex:${preset.pattern}`,
            meta: '예시',
          });
        }
      }
      return items;
    }

    // 5. 제외 조건 (-)
    if (lowerToken.startsWith('-')) {
      const sub = parseFilterValueInput(activeToken.slice(1)).trim();
      const section = '제외 조건 (-)';

      if (sub) {
        items.push({
          id: `neg-text-${sub}`,
          section,
          kind: 'chip',
          chip: { key: 'text', value: sub, negative: true },
          icon: '🚫',
          label: `"${sub}" 포함 메시지 제외`,
          syntax: `-${sub}`,
        });
      }

      const negPrefixes: {
        prefix: string;
        icon: string;
        label: string;
        description: string;
      }[] = [
          {
            prefix: '-from:',
            icon: '-👤',
            label: '특정 캐릭터 제외',
            description: '화자가 해당 캐릭터가 아닌 메시지',
          },
          {
            prefix: '-in:',
            icon: '-#',
            label: '특정 채널 제외',
            description: '해당 탭/채널이 아닌 메시지',
          },
          {
            prefix: '-dice:',
            icon: '-🎲',
            label: '특정 주사위 판정 제외',
            description: '판정 결과에 특정 텍스트가 없는 메시지',
          },
          {
            prefix: '-is:',
            icon: '-✨',
            label: '특정 상태 메시지 제외',
            description: '시스템·판정·미연결 등 제외',
          },
          {
            prefix: '-scene:',
            icon: '-★',
            label: '특정 장면 제외',
            description: '해당 장면 구간에 속하지 않는 메시지',
          },
          {
            prefix: '-style:',
            icon: '-🎨',
            label: '특정 스타일 제외',
            description: '해당 스타일이 적용되지 않은 메시지',
          },
          {
            prefix: '-regex:',
            icon: '-.*',
            label: '특정 정규식 제외',
            description: '정규식 패턴과 일치하지 않는 메시지',
          },
        ];

      for (const np of negPrefixes) {
        if (!sub || np.prefix.includes(lowerToken)) {
          items.push({
            id: `neg-prefix-${np.prefix}`,
            section,
            kind: 'prefix',
            prefix: np.prefix,
            icon: np.icon,
            label: np.label,
            syntax: np.prefix,
            description: np.description,
          });
        }
      }
      return items;
    }

    // 6. 기본 루트 메뉴 및 일반 텍스트 타이핑 중 추천
    const rootOptions: {
      prefix: string;
      icon: string;
      label: string;
      description: string;
      keywords: string[];
    }[] = [
        {
          prefix: 'from:',
          icon: '👤',
          label: '캐릭터로 검색',
          description: '특정 캐릭터/화자의 메시지 필터링',
          keywords: ['from', 'character', 'speaker', '캐릭터', '화자'],
        },
        {
          prefix: 'in:',
          icon: '#',
          label: '채널로 검색',
          description: '특정 탭/채널의 메시지 필터링',
          keywords: ['in', 'channel', 'tab', '채널', '탭'],
        },
        {
          prefix: 'dice:',
          icon: '🎲',
          label: '주사위 필터',
          description: '주사위 판정 내부 텍스트 필터링',
          keywords: ['dice', 'roll', '주사위', '판정'],
        },
        {
          prefix: 'is:',
          icon: '✨',
          label: '상태 필터',
          description: 'is:dice, is:system, is:normal, is:unlinked',
          keywords: ['is', 'system', 'normal', 'unlinked', '상태', '시스템', '미연결'],
        },
        {
          prefix: 'scene:',
          icon: '★',
          label: '장면으로 검색',
          description: '특정 장면부터 다음 장면까지의 메시지',
          keywords: ['scene', 'bookmark', '장면', '북마크'],
        },
        {
          prefix: 'style:',
          icon: '🎨',
          label: '스타일로 검색',
          description: '특정 스타일이 적용된 메시지 필터링',
          keywords: ['style', 'theme', '스타일', '테마'],
        },
        {
          prefix: 'regex:',
          icon: '.*',
          label: '정규식 검색',
          description: '정규표현식 패턴으로 본문·판정 필터링 (/패턴/플래그 지원)',
          keywords: ['regex', 'regexp', '정규식', '정규표현식', '패턴'],
        },
        {
          prefix: '-',
          icon: '🚫',
          label: '제외 조건',
          description: '조건에 해당하지 않는 메시지',
          keywords: ['-', 'not', 'exclude', '제외'],
        },
      ];

    const matchingRoot = rootOptions.filter(
      (opt) =>
        !lowerToken ||
        opt.prefix.startsWith(lowerToken) ||
        opt.keywords.some((k) => k.includes(lowerToken)),
    );

    // 사용자가 일반 단어를 입력 중일 때:
    // 키워드 프리픽스('from', 'in', 'dice', 'is')와 정확히 시작 일치하지 않으면 일반 텍스트 검색을 첫 항목으로 제공
    const isTypingPrefixKeyword = [
      'from',
      'in',
      'dice',
      'is',
      'scene',
      'style',
      'regex',
    ].some((k) => k.startsWith(lowerToken));
    if (activeToken && !isTypingPrefixKeyword) {
      items.push({
        id: `text-commit-${activeToken}`,
        section: '텍스트 검색',
        kind: 'text-commit',
        icon: '🔍',
        label: `"${activeToken}" 전체 텍스트 검색`,
        syntax: 'Enter',
      });
    }

    for (const opt of matchingRoot) {
      items.push({
        id: `root-${opt.prefix}`,
        section: '검색 옵션',
        kind: 'prefix',
        prefix: opt.prefix,
        icon: opt.icon,
        label: opt.label,
        syntax: opt.prefix,
        description: opt.description,
      });
    }

    // 입력어가 있을 때 캐릭터/채널/상태 빠른 매칭
    if (lowerToken) {
      for (const s of speakerCandidates) {
        if (fuzzyName(s.name, lowerToken) || s.name.toLowerCase().includes(lowerToken)) {
          items.push({
            id: `quick-from-${s.name}`,
            section: '캐릭터로 검색',
            kind: 'chip',
            chip: { key: 'from', value: s.name, negative: false },
            icon: '👤',
            label: s.name,
            syntax: `from:${s.name}`,
            meta: `${s.count}건`,
            characterCard: { name: s.name, iconUrl: s.iconUrl, color: s.color },
          });
        }
      }
      for (const ch of channels) {
        if (!ch.name) continue;
        if (ch.name.toLowerCase().includes(lowerToken)) {
          items.push({
            id: `quick-in-${ch.name}`,
            section: '채널로 검색',
            kind: 'chip',
            chip: { key: 'in', value: ch.name, negative: false },
            icon: '#',
            label: ch.name,
            syntax: `in:${ch.name}`,
            meta: `${ch.count}건`,
          });
        }
      }
      for (const r of sceneRanges) {
        if (
          fuzzyName(r.scene.name, lowerToken) ||
          r.scene.name.toLowerCase().includes(lowerToken)
        ) {
          items.push({
            id: `quick-scene-${r.scene.id}`,
            section: '장면으로 검색',
            kind: 'chip',
            chip: { key: 'scene', value: r.scene.name, negative: false },
            icon: '★',
            label: r.scene.name,
            syntax: `scene:${r.scene.name}`,
            meta: `${r.count}건`,
          });
        }
      }
      for (const c of styleCards) {
        if (fuzzyName(c.name, lowerToken) || c.name.toLowerCase().includes(lowerToken)) {
          items.push({
            id: `quick-style-${c.id}`,
            section: '스타일로 검색',
            kind: 'chip',
            chip: { key: 'style', value: c.name, negative: false },
            icon: '🎨',
            label: c.name,
            syntax: `style:${c.name}`,
            meta: '스타일',
          });
        }
      }
      for (const flag of IS_FLAGS) {
        if (flag.value.includes(lowerToken) || flag.label.includes(lowerToken)) {
          items.push({
            id: `quick-is-${flag.value}`,
            section: '상태 필터',
            kind: 'chip',
            chip: { key: 'is', value: flag.value, negative: false },
            icon: flag.icon,
            label: `${flag.label} (${flag.description})`,
            syntax: `is:${flag.value}`,
          });
        }
      }
    }

    // 히스토리 (최근에 검색한 조건들 — 개별 칩 편집 중에는 숨김)
    if (!isEditingChip) {
      for (const h of history) {
        if (!lowerToken || h.toLowerCase().includes(lowerToken)) {
          items.push({
            id: `history-${h}`,
            section: '히스토리',
            kind: 'history',
            query: h,
            icon: '🕒',
            label: h,
          });
        }
      }
    }

    return items;
  }, [
    activeToken,
    isEditingChip,
    blocks,
    speakerCandidates,
    channels,
    sceneRanges,
    styleCards,
    history,
  ]);

  const safeIndex = suggestions.length
    ? Math.min(activeIndex, suggestions.length - 1)
    : 0;

  function applySuggestion(item: SuggestionItem) {
    if (isEditingChip && editingChipIndex !== null) {
      if (item.kind === 'prefix') {
        const nextDraft = `${leading}${item.prefix}`;
        setEditingChipText(nextDraft);
        onActivate();
        onChangeQuery(buildFullQuery(chips, text, editingChipIndex, nextDraft));
        setActiveIndex(0);
        setDropdownOpen(true);
        chipEditInputRef.current?.focus();
        return;
      }

      if (item.kind === 'chip') {
        const committed = applyChipEditCommit(
          chips,
          editingChipIndex,
          `${leading}${formatChipToken(item.chip)}`,
          text,
        );
        setEditingChipIndex(null);
        setEditingChipText('');
        if (committed.ok) {
          updateSearch(committed.chips, committed.text, true);
        }
        setActiveIndex(0);
        setDropdownOpen(false);
        inputRef.current?.focus();
        return;
      }

      if (item.kind === 'text-commit') {
        if (commitEditingChip(false)) {
          inputRef.current?.focus();
        }
        return;
      }

      if (item.kind === 'invalid-regex') {
        notifyError(`잘못된 정규식입니다: ${item.pattern}`);
        chipEditInputRef.current?.focus();
        return;
      }
    }

    if (item.kind === 'prefix') {
      const nextText = `${leading}${item.prefix}`;
      updateSearch(chips, nextText, false);
      setActiveIndex(0);
      setDropdownOpen(true);
      inputRef.current?.focus();
      return;
    }

    if (item.kind === 'chip') {
      const nextChips: SearchChip[] = [
        ...chips,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ...item.chip,
        },
      ];
      const nextText = leading.trimEnd() ? `${leading.trimEnd()} ` : '';
      updateSearch(nextChips, nextText, true);
      setActiveIndex(0);
      setDropdownOpen(true);
      inputRef.current?.focus();
      return;
    }

    if (item.kind === 'text-commit') {
      const full = buildFullQuery(chips, text);
      if (full) recordHistory(full);
      setDropdownOpen(false);
      return;
    }

    if (item.kind === 'history') {
      const parsed = parseQueryToChipsAndText(item.query);
      setChips(parsed.chips);
      setText(parsed.text);
      setFocusedChipIndex(null);
      onActivate();
      onChangeQuery(item.query);
      recordHistory(item.query);
      setDropdownOpen(false);
      inputRef.current?.focus();
      return;
    }

    if (item.kind === 'invalid-regex') {
      notifyError(`잘못된 정규식입니다: ${item.pattern}`);
      inputRef.current?.focus();
    }
  }

  function removeChipAt(idx: number) {
    if (editingChipIndex !== null) {
      setEditingChipIndex(null);
      setEditingChipText('');
    }
    const nextChips = chips.filter((_, i) => i !== idx);
    updateSearch(nextChips, text, false);
    inputRef.current?.focus();
  }

  function handleInputChange(rawValue: string) {
    setFocusedChipIndex(null);
    setDropdownOpen(true);
    setActiveIndex(0);

    // 공백이 입력되었을 때 앞선 토큰이 완성된 필터 토큰이면 자동으로 Chip으로 변환
    if (/\s$/.test(rawValue)) {
      const tokens = splitSearchTokens(rawValue);
      if (tokens.length > 0 && tokens[tokens.length - 1].end < rawValue.length) {
        const addedChips: SearchChip[] = [];
        const keptTokens: string[] = [];
        for (const tok of tokens) {
          const normalizedTok = tokenizeQuery(tok.raw).tokens[0] ?? tok.raw;
          const parsed = tryParseFilterToken(normalizedTok);
          if (parsed) {
            addedChips.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              ...parsed,
            });
          } else {
            keptTokens.push(tok.raw);
          }
        }
        if (addedChips.length > 0) {
          const nextChips = [...chips, ...addedChips];
          const nextText = keptTokens.length ? `${keptTokens.join(' ')} ` : '';
          updateSearch(nextChips, nextText, true);
          return;
        }
      }
    }

    updateSearch(chips, rawValue, false);
  }

  // 섹션별 그룹화 렌더링용
  let lastSection = '';

  return (
    <div className="search-bar-container" ref={containerRef}>
      <div
        className={`search-input-wrap${dropdownOpen ? ' is-open' : ''}`}
        onClick={() => {
          if (editingChipIndex !== null) {
            commitEditingChip(true);
          }
          onActivate();
          setDropdownOpen(true);
          inputRef.current?.focus();
        }}
      >
        {chips.map((chip, idx) => {
          const { icon, label } = formatChipDisplay(chip);
          const isFocused = focusedChipIndex === idx;
          if (editingChipIndex === idx) {
            const widthCh = Math.max(
              8,
              Array.from(editingChipText).reduce(
                (sum, c) => sum + (c.charCodeAt(0) > 127 ? 2 : 1),
                0,
              ) + 2,
            );
            return (
              <span
                key={chip.id}
                className={`search-chip is-editing key-${chip.key}${chip.negative ? ' is-negative' : ''}`}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <input
                  ref={chipEditInputRef}
                  type="text"
                  className="search-chip-edit-input"
                  aria-label={`${label} 필터 칩 편집`}
                  aria-expanded={dropdownOpen && suggestions.length > 0}
                  aria-controls={listboxId}
                  aria-activedescendant={
                    dropdownOpen && suggestions[safeIndex]
                      ? `${listboxId}-${safeIndex}`
                      : undefined
                  }
                  style={{ width: `${widthCh}ch` }}
                  value={editingChipText}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setEditingChipText(nextVal);
                    setDropdownOpen(true);
                    setActiveIndex(0);
                    onActivate();
                    onChangeQuery(
                      buildFullQuery(chips, text, editingChipIndex, nextVal),
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      cancelEditingChip(true);
                      return;
                    }
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!dropdownOpen) {
                        setDropdownOpen(true);
                        setActiveIndex(0);
                      } else if (suggestions.length > 0) {
                        setActiveIndex(
                          (safeIndex +
                            (e.key === 'ArrowDown' ? 1 : suggestions.length - 1)) %
                            suggestions.length,
                        );
                      }
                      return;
                    }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (dropdownOpen && suggestions.length > 0) {
                        const chosen = suggestions[safeIndex];
                        if (chosen) {
                          applySuggestion(chosen);
                          return;
                        }
                      }
                      if (commitEditingChip(false)) {
                        inputRef.current?.focus();
                      }
                    }
                  }}
                />
              </span>
            );
          }
          return (
            <span
              key={chip.id}
              className={`search-chip key-${chip.key}${chip.negative ? ' is-negative' : ''}${isFocused ? ' is-focused' : ''}`}
              title="클릭하여 선택 · 더블클릭 또는 Enter/F2로 편집"
              onClick={(e) => {
                e.stopPropagation();
                if (editingChipIndex !== null && editingChipIndex !== idx) {
                  commitEditingChip(true);
                }
                setFocusedChipIndex(idx);
                inputRef.current?.focus();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                let nextBase = chips;
                if (editingChipIndex !== null && editingChipIndex !== idx) {
                  const committed = commitEditingChip(true);
                  if (committed) nextBase = committed.chips;
                }
                const targetIdx = nextBase.findIndex((c) => c.id === chip.id);
                startEditingChip(targetIdx >= 0 ? targetIdx : idx, nextBase);
              }}
            >
              <span className="search-chip-icon" aria-hidden="true">
                {icon}
              </span>
              <span className="search-chip-label">{label}</span>
              <button
                type="button"
                className="search-chip-remove"
                aria-label={`${label} 필터 해제`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  removeChipAt(idx);
                }}
              >
                ×
              </button>
            </span>
          );
        })}

        <input
          ref={inputRef}
          role="combobox"
          aria-label="로그 검색"
          aria-expanded={dropdownOpen && suggestions.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={
            dropdownOpen && suggestions[safeIndex]
              ? `${listboxId}-${safeIndex}`
              : undefined
          }
          placeholder={
            minimized
              ? '🔎 검색'
              : chips.length
                ? '검색어 또는 필터 추가...'
                : '검색 필터'
          }
          value={text}
          onFocus={() => {
            if (editingChipIndex !== null) {
              commitEditingChip(true);
            }
            onActivate();
            setDropdownOpen(true);
          }}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;

            // 선택된 칩이 있을 때 Enter/F2로 제자리 편집, Backspace/Delete로 칩 제거
            if (focusedChipIndex !== null) {
              if (e.key === 'Enter' || e.key === 'F2') {
                e.preventDefault();
                e.stopPropagation();
                startEditingChip(focusedChipIndex);
                return;
              }
              if (e.key === 'Backspace' || e.key === 'Delete') {
                e.preventDefault();
                e.stopPropagation();
                removeChipAt(focusedChipIndex);
                return;
              }
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setFocusedChipIndex(Math.max(0, focusedChipIndex - 1));
                return;
              }
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                if (focusedChipIndex + 1 < chips.length) {
                  setFocusedChipIndex(focusedChipIndex + 1);
                } else {
                  setFocusedChipIndex(null);
                }
                return;
              }
              if (e.key === 'Escape') {
                setFocusedChipIndex(null);
                return;
              }
            }

            const caretAtStart =
              e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0;

            // 커서가 맨 앞일 때 F2로 마지막 칩 즉시 편집, Backspace/Delete로 해제, ←로 칩 포커스
            if (caretAtStart && chips.length > 0) {
              if (e.key === 'F2') {
                e.preventDefault();
                e.stopPropagation();
                startEditingChip(chips.length - 1);
                return;
              }
              if (e.key === 'Backspace' || (e.key === 'Delete' && !text)) {
                e.preventDefault();
                e.stopPropagation();
                removeChipAt(chips.length - 1);
                return;
              }
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setFocusedChipIndex(chips.length - 1);
                return;
              }
            }

            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              if (!dropdownOpen) {
                setDropdownOpen(true);
                setActiveIndex(0);
              } else if (suggestions.length > 0) {
                setActiveIndex(
                  (safeIndex + (e.key === 'ArrowDown' ? 1 : suggestions.length - 1)) %
                  suggestions.length,
                );
              }
              return;
            }

            if (
              (e.key === 'Enter' || e.key === 'Tab') &&
              dropdownOpen &&
              suggestions.length > 0
            ) {
              e.preventDefault();
              e.stopPropagation();
              // 만약 사용자가 완성된 필터 토큰(예: from:제타)을 직접 입력하고 Enter/Tab을 누른 경우
              const normalizedActive = tokenizeQuery(activeToken).tokens[0] ?? activeToken;
              const directChip = tryParseFilterToken(normalizedActive);
              const chosen = suggestions[safeIndex];
              if (chosen) {
                applySuggestion(chosen);
              } else if (directChip) {
                applySuggestion({
                  id: 'direct',
                  section: '',
                  kind: 'chip',
                  chip: directChip,
                  icon: '',
                  label: '',
                  syntax: '',
                });
              }
              return;
            }

            if (e.key === 'Escape') {
              if (dropdownOpen) {
                e.preventDefault();
                e.stopPropagation();
                setDropdownOpen(false);
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              inputRef.current?.blur();
            }
          }}
        />

        {(chips.length > 0 || text || editingChipIndex !== null) && (
          <button
            type="button"
            className="search-clear"
            aria-label="검색어 지우기"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              setChips([]);
              setText('');
              setFocusedChipIndex(null);
              setEditingChipIndex(null);
              setEditingChipText('');
              onChangeQuery('');
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        )}
      </div>

      {dropdownOpen && suggestions.length > 0 && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="검색 조건 자동완성"
          className="search-suggest-dropdown"
        >
          {suggestions.map((item, idx) => {
            const showHeader = item.section !== lastSection;
            lastSection = item.section;
            const isSelected = safeIndex === idx;

            return (
              <React.Fragment key={item.id}>
                {showHeader && (
                  <div className="search-suggest-section">{item.section}</div>
                )}
                <div
                  id={`${listboxId}-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  className={`search-suggest-item${isSelected ? ' is-active' : ''}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    applySuggestion(item);
                  }}
                >
                  {item.kind === 'chip' && item.characterCard ? (
                    <div className="search-suggest-body">
                      <CharacterCard
                        name={item.characterCard.name}
                        iconUrl={item.characterCard.iconUrl}
                        color={item.characterCard.color}
                      />
                    </div>
                  ) : (
                    <>
                      <span className="search-suggest-icon" aria-hidden="true">
                        {item.icon}
                      </span>
                      <div className="search-suggest-body">
                        <span className="search-suggest-label">{item.label}</span>
                        {item.kind === 'prefix' && (
                          <span className="search-suggest-desc">{item.description}</span>
                        )}
                      </div>
                    </>
                  )}
                  {item.kind === 'history' ? (
                    <button
                      type="button"
                      className="search-history-remove"
                      title="기록에서 삭제"
                      aria-label={`${item.label} 기록 삭제`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        removeHistoryItem(item.query);
                      }}
                    >
                      ×
                    </button>
                  ) : (
                    <span className="search-suggest-syntax">
                      {item.kind === 'chip' && item.meta ? `${item.meta} · ` : ''}
                      <code>{item.syntax}</code>
                    </span>
                  )}
                </div>
              </React.Fragment>
            );
          })}
          <div className="search-suggest-footer">
            <span>
              ↑↓ 이동 · Enter/Tab 확정 · 칩 더블클릭 또는 ← 후 Enter/F2 편집 · Backspace 해제
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
