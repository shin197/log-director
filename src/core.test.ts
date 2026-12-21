import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, replaceBlocks, saveEditedBlock } from './core.ts';
import {
  clearDividerCustomOverride,
  createNodeBlock,
  enableDividerCustomOverride,
  getNodeSummaryLabel,
  hasDividerCustomOverride,
  isSpecialNode,
} from './nodes.ts';
import {
  addFilterToStyleCard,
  buildMessageStyleObjects,
  collectStyleCardUsages,
  createStyleCard,
  createStyleResolver,
  defaultProjectStyles,
  switchBaseTheme,
  duplicateStyleCard,
  exportStylesConfig,
  moveStyleCard,
  normalizeMessageStyleProps,
  parseStylesConfig,
  removeStyleCardFromProject,
  unlinkStyleUsageFromProject,
} from './styles.ts';
import {
  formatColorCodeForInput,
  getContrastTextColor,
  palette,
  vivid,
  quickPalette,
  recentColors,
  hexToRgb,
  rgbToHex,
  hexToHsv,
  hsvToHex,
  normalizeColorCodeInput,
  resolvePickerColor,
  toStoredColorValue,
} from './color.ts';
import {
  collapsePositionRanges,
  collapseToRanges,
  computeThumbHeight,
  computeViewportThumbLayout,
  estimateBlockHeight,
  getMarkerBoundsPercent,
  getPositionMarkerBoundsPercent,
} from './scrollbarOverview.ts';
import {
  createSlotFromBlock,
  getQuickSlotNumber,
  removeQuickCharacterSlot,
  resolveQuickSlotForComposer,
  setQuickCharacterSlot,
} from './quickSlots.ts';
import {
  applyBulkEditToProject,
  createBulkEditState,
  getBulkFaceCharacter,
  getBulkStyleCheckboxState,
  pickRepresentativeId,
  toggleBulkStyleOp,
} from './bulkEdit.ts';
import {
  applyChipEditCommit,
  compileQuery,
  compileQueryUnion,
  formatChipDisplay,
  formatChipForEdit,
  formatChipToken,
  moveBlocks,
  parseFilterValueInput,
  parseQueryToChipsAndText,
  reorder,
  sanitizeLiveQuery,
  splitSearchTokens,
} from './query.ts';
test('쿼리 조건 조합, 제외, 인용문과 오류 (Discord/GitHub 스타일)', () => {
  const b = {
    id: '1',
    characterId: 'c-zeta',
    speaker: '제타',
    text: '급한 일 공격',
    diceResult: '1D100<=50 성공',
    channel: '메인',
    sourceType: 'normal',
  };
  const sysBlock = {
    id: '2',
    characterId: 'builtin:system',
    text: '전투가 시작됩니다.',
    diceResult: '',
    channel: '메인',
    sourceType: 'system',
  };
  const charNamedSystem = {
    id: '3',
    characterId: null,
    speaker: 'system',
    text: '내 이름은 system입니다.',
    diceResult: '',
    channel: '잡담',
    sourceType: 'normal',
  };

  // 일반 텍스트(캐릭터/대사/판정 통합), from:, in:, dice:, is:, 제외(-) 조합
  assert.equal(
    compileQuery('from:제타 in:메인 dice:성공 "급한 일" -실패 -from:GM')(b),
    true,
  );
  assert.equal(compileQuery('from:GM')(b), false);
  assert.equal(compileQuery('-from:제타')(b), false);
  assert.equal(compileQuery('-from:제타')(sysBlock), true);

  // from:system은 캐릭터/화자 이름이 "system"인 메시지만 매칭하며 시스템 메시지는 매칭하지 않음
  assert.equal(compileQuery('from:system')(sysBlock), false);
  assert.equal(compileQuery('from:system')(charNamedSystem), true);

  // is:dice, is:system, is:normal, is:unlinked 검증
  assert.equal(compileQuery('is:dice')(b), true);
  assert.equal(compileQuery('is:dice')(sysBlock), false);
  assert.equal(compileQuery('is:system')(sysBlock), true);
  assert.equal(compileQuery('is:system')(charNamedSystem), false);
  assert.equal(compileQuery('is:normal')(b), true);
  assert.equal(compileQuery('is:normal')(sysBlock), false);
  assert.equal(compileQuery('is:unlinked')(charNamedSystem), true);
  assert.equal(compileQuery('is:unlinked')(b), false);
  assert.equal(compileQuery('is:unlinked')(sysBlock), false);

  // 기존 한글 문법 및 알 수 없는 필드/조건 거부
  assert.throws(() => compileQuery('화자:제타'));
  assert.throws(() => compileQuery('내용:공격'));
  assert.throws(() => compileQuery('unknown:value'));
  assert.throws(() => compileQuery('is:unknown'));
  assert.throws(() => compileQuery('from:"미완성'));

  // 칩 파싱 및 포맷팅, 실시간 입력 보정 검증
  const parsed = parseQueryToChipsAndText('from:제타 -in:잡담 is:dice "급한 일"');
  assert.equal(parsed.chips.length, 3);
  assert.equal(formatChipToken(parsed.chips[0]), 'from:제타');
  assert.deepEqual(formatChipDisplay(parsed.chips[0]), { icon: '👤', label: '제타' });
  assert.equal(formatChipToken(parsed.chips[1]), '-in:잡담');
  assert.deepEqual(formatChipDisplay(parsed.chips[2]), {
    icon: '🎲',
    label: '판정 있음',
  });
  assert.equal(parsed.text, '"급한 일"');
  assert.equal(sanitizeLiveQuery('from:제타 in:'), 'from:제타');

  // 따옴표 이스케이프(\") 및 따옴표 문자 자체 검색 검증
  const quoteBlock = {
    id: '4',
    characterId: null,
    speaker: 'A',
    text: '그는 "안녕"이라고 말했다.',
    diceResult: '',
    channel: '메인',
    sourceType: 'normal',
  };
  const normalBlock = {
    id: '5',
    characterId: null,
    speaker: 'B',
    text: '일반적인 대사입니다.',
    diceResult: '',
    channel: '메인',
    sourceType: 'normal',
  };

  // 1) 따옴표(\") 검색: 따옴표가 있는 블록만 일치
  const predQuote = compileQuery('\\"');
  assert.equal(predQuote(quoteBlock), true);
  assert.equal(predQuote(normalBlock), false);

  // 2) 따옴표 제외(-\"): 따옴표가 없는 블록만 일치
  const predNoQuote = compileQuery('-\\"');
  assert.equal(predNoQuote(quoteBlock), false);
  assert.equal(predNoQuote(normalBlock), true);

  // 3) 구문 내부 따옴표 이스케이프: "\"안녕\""
  const predPhrase = compileQuery('"\\"안녕\\""');
  assert.equal(predPhrase(quoteBlock), true);
  assert.equal(predPhrase(normalBlock), false);

  // 4) 구문 내부 따옴표 제외: -"\"안녕\""
  const predNoPhrase = compileQuery('-"\\"안녕\\""');
  assert.equal(predNoPhrase(quoteBlock), false);
  assert.equal(predNoPhrase(normalBlock), true);

  // 5) 칩 파싱에서 제외 텍스트 칩으로 정상 인식
  const quoteChipParse = parseQueryToChipsAndText('-\\" -"\\"안녕\\""');
  assert.equal(quoteChipParse.chips.length, 2);
  assert.equal(quoteChipParse.chips[0].key, 'text');
  assert.equal(quoteChipParse.chips[0].value, '"');
  assert.equal(quoteChipParse.chips[0].negative, true);
  assert.equal(quoteChipParse.chips[1].value, '"안녕"');
  assert.equal(quoteChipParse.chips[1].negative, true);

  // 6) 칩 UI 표시에서는 백슬래시가 제거되고, 직렬화 토큰은 compileQuery와 왕복 일치
  assert.deepEqual(formatChipDisplay(quoteChipParse.chips[0]), {
    icon: '🚫',
    label: '"',
  });
  assert.deepEqual(formatChipDisplay(quoteChipParse.chips[1]), {
    icon: '🚫',
    label: '"안녕"',
  });
  const roundTripQuery = formatChipToken(quoteChipParse.chips[0]);
  assert.equal(compileQuery(roundTripQuery)(quoteBlock), false);
  assert.equal(compileQuery(roundTripQuery)(normalBlock), true);

  // 7) SearchBar 자동완성/칩 입력 파싱 및 토큰 분리 (백슬래시 이스케이프 포함)
  assert.equal(parseFilterValueInput('\\"'), '"');
  assert.equal(parseFilterValueInput('"\\"'), '"');
  assert.equal(parseFilterValueInput('"\\""'), '"');
  assert.equal(parseFilterValueInput('"안녕 \\"세상\\""'), '안녕 "세상"');
  assert.equal(parseFilterValueInput('"a\\\\b"'), 'a\\b');

  assert.deepEqual(
    splitSearchTokens('-"a \\"b\\"" -from:"제타 \\"1\\"" \\"').map((t) => t.raw),
    ['-"a \\"b\\""', '-from:"제타 \\"1\\""', '\\"'],
  );

  // 8) sanitizeLiveQuery 후 compileQuery에서도 일반 텍스트 \" 및 -"\"가 정상 동작
  const livePlainQuote = sanitizeLiveQuery('\\"');
  assert.equal(compileQuery(livePlainQuote)(quoteBlock), true);
  assert.equal(compileQuery(livePlainQuote)(normalBlock), false);

  const liveNegPartialQuote = sanitizeLiveQuery('-"\\"');
  assert.equal(compileQuery(liveNegPartialQuote)(quoteBlock), false);
  assert.equal(compileQuery(liveNegPartialQuote)(normalBlock), true);
});
test('드래그 앞뒤 이동은 원본 배열을 변경하지 않음', () => {
  const blocks = ['a', 'b', 'c', 'd'].map((id) => ({
    id,
    speaker: '',
    text: '',
    diceResult: '',
  }));
  assert.deepEqual(
    reorder(blocks, 'a', 'c', true).map((b) => b.id),
    ['b', 'c', 'a', 'd'],
  );
  assert.deepEqual(
    reorder(blocks, 'd', 'b', false).map((b) => b.id),
    ['a', 'd', 'b', 'c'],
  );
  assert.deepEqual(
    blocks.map((b) => b.id),
    ['a', 'b', 'c', 'd'],
  );
});
test('원본과 빈 본문 판정 및 알 수 없는 필드 보존', () => {
  const raw =
    '\uFEFF' +
    JSON.stringify({
      messages: [
        { text: '', diceResult: '두 판정\n결과', extra: 42 },
        { text: '안녕 안녕', speaker: 'GM' },
      ],
    });
  const p = parse(raw, 'sample.json');
  const next = replaceBlocks(p, new Set([p.blocks[1].id]), '안녕', '안녕하세요');
  assert.equal(next.original[0]?.raw, raw);
  assert.equal(next.blocks[0].diceResult, '두 판정\n결과');
  assert.equal(next.blocks[1].text, '안녕하세요 안녕하세요');
  assert.equal(p.blocks[1].text, '안녕 안녕');
  assert.deepEqual(parse(JSON.stringify(next), 'project.json'), next);
});
test('유효하지 않은 로그를 조용히 버리지 않음', () => {
  assert.throws(() => parse('{"messages":[{"text":null}]}', 'bad.json'));
});

import { selectMessage } from './selection.ts';
test('일반 클릭 단일 선택과 Ctrl 추가 및 해제', () => {
  const order = ['a', 'b', 'c', 'd'];
  let result = selectMessage(new Set(['b', 'c']), null, order, 'a', {
    ctrlKey: false,
    shiftKey: false,
  });
  assert.deepEqual([...result.selected], ['a']);
  result = selectMessage(result.selected, result.anchor, order, 'c', {
    ctrlKey: true,
    shiftKey: false,
  });
  assert.deepEqual([...result.selected], ['a', 'c']);
  result = selectMessage(result.selected, result.anchor, order, 'a', {
    ctrlKey: true,
    shiftKey: false,
  });
  assert.deepEqual([...result.selected], ['c']);
  assert.equal(result.anchor.selected, false);
});
test('Shift 구간 선택 및 해제, 역방향, 구간 밖 보존', () => {
  const order = ['a', 'b', 'c', 'd', 'e'];
  let result = selectMessage(
    new Set(['b', 'e']),
    { id: 'b', selected: true },
    order,
    'd',
    { ctrlKey: false, shiftKey: true },
  );
  assert.deepEqual([...result.selected].sort(), ['b', 'c', 'd', 'e']);
  result = selectMessage(result.selected, result.anchor, order, 'd', {
    ctrlKey: true,
    shiftKey: false,
  });
  result = selectMessage(result.selected, result.anchor, order, 'b', {
    ctrlKey: false,
    shiftKey: true,
  });
  assert.deepEqual([...result.selected], ['e']);
});
test('같은 상태의 Shift 클릭은 변경 없음, 필터 밖은 유지, 앵커 누락은 단일 선택', () => {
  const selected = new Set(['a', 'c', 'hidden']);
  const result = selectMessage(
    selected,
    { id: 'a', selected: true },
    ['a', 'b', 'c'],
    'c',
    { ctrlKey: false, shiftKey: true },
  );
  assert.deepEqual(result.selected, selected);
  assert.deepEqual(
    [
      ...selectMessage(selected, { id: 'missing', selected: true }, ['a', 'b'], 'b', {
        ctrlKey: false,
        shiftKey: true,
      }).selected,
    ],
    ['b'],
  );
  assert.deepEqual(
    [
      ...selectMessage(
        new Set(['a', 'hidden']),
        { id: 'a', selected: true },
        ['a', 'c'],
        'c',
        { ctrlKey: false, shiftKey: true },
      ).selected,
    ],
    ['a', 'hidden', 'c'],
  );
});

import { exportLog } from './export.ts';
import { readFileSync } from 'node:fs';
test('샘플 JSON 내보내기 구조와 원본 보존', () => {
  const raw = readFileSync('sample_log/json_sample.json', 'utf8');
  const p = parse(raw, 'sample.json');
  const before = JSON.stringify(p);
  const data = JSON.parse(exportLog(p, 'json'));
  assert.equal(data.messageCount, p.blocks.length);
  assert.equal(data.format, undefined);
  assert.equal(data.original, undefined);
  assert.deepEqual(
    data.messages.map((m: any) => m.text),
    p.blocks.map((b) => b.text),
  );
  assert.equal(JSON.stringify(p), before);
  for (const format of ['html', 'txt', 'md'] as const)
    assert.ok(exportLog(p, format).includes(p.title));
});
test('수정한 판정의 오래된 roll 제거와 HTML 이스케이프', () => {
  const p = parse(
    JSON.stringify({
      title: '<script>bad</script>',
      messages: [
        {
          text: '<img onerror="bad">',
          speaker: 'GM',
          diceResult: 'old',
          roll: { result: 'old' },
        },
      ],
    }),
    'test.json',
  );
  p.blocks[0].diceResult = 'new';
  const data = JSON.parse(exportLog(p, 'json'));
  assert.equal(data.messages[0].diceResult, 'new');
  assert.equal(data.messages[0].roll, undefined);
  const html = exportLog(p, 'html');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;img'));
});

import { defaultDisplay, displayTime } from './presentation.ts';
test('타임스탬프 형식과 오전 오후 변환', () => {
  assert.equal(
    displayTime('2026. 11. 13. 오후 09:05:30', {
      ...defaultDisplay,
      timestampFormat: 'YYYY-MM-DD',
    }),
    '2026-11-13',
  );
  assert.equal(
    displayTime('2026. 11. 13. 오전 12:05:30', {
      ...defaultDisplay,
      timestampFormat: 'HH:mm',
    }),
    '00:05',
  );
  assert.equal(
    displayTime('2026. 11. 13. 오후 12:05:30', {
      ...defaultDisplay,
      timestampFormat: 'HH:mm',
    }),
    '12:05',
  );
  assert.equal(displayTime('custom', defaultDisplay), 'custom');
});
test('표시 옵션을 모든 출력에 적용하고 프로젝트 설정과 표정 이름 보존', () => {
  const p = parse(
    JSON.stringify({
      title: 'test',
      messages: [
        {
          speaker: 'GM',
          text: 'hello',
          channelName: '잡담',
          timestamp: '2026. 11. 13. 오후 09:05:30',
          createdAt: 123,
        },
      ],
    }),
    'test.json',
  );
  p.display = { ...defaultDisplay, showChannel: false, showTimestamp: false };
  p.expressions = [{ speaker: 'GM', iconUrl: 'https://example.com/a.png', name: '' }];
  for (const format of ['html', 'txt', 'md', 'json'] as const) {
    const result = exportLog(p, format);
    assert.ok(!result.includes('잡담'));
    assert.ok(!result.includes('09:05'));
  }
  const json = JSON.parse(exportLog(p, 'json'));
  assert.equal(json.messages[0].createdAt, undefined);
  assert.deepEqual(parse(JSON.stringify(p), 'project.json'), p);
});

import {
  updateCharacter,
  inheritCharacter,
  hasCharacterName,
  speakerCandidates,
  fuzzyName,
  moveCharacter,
} from './characters.ts';
test('캐릭터 ID 마이그레이션과 이름 변경 격리 및 저장', () => {
  const raw = JSON.stringify({
    messages: [
      { speaker: 'GM', text: 'a', iconUrl: 'https://example.com/a', color: '#123456' },
      { speaker: 'GM', text: 'b', iconUrl: 'https://example.com/b' },
      { speaker: '메튜', text: 'c' },
    ],
  });
  const p = parse(raw, 'sample.json');
  assert.equal(p.characters?.length, 3);
  const gm = p.characters![0];
  assert.equal(gm.faces.length, 2);
  assert.equal(gm.faces[0].name, '');
  assert.equal(p.blocks[0].characterId, p.blocks[1].characterId);
  assert.throws(() => updateCharacter(p, { ...gm, name: '메튜' }));
  const changed = updateCharacter(p, { ...gm, name: '진행자', color: '#abcdef' });
  assert.equal(changed.blocks[0].speaker, '진행자');
  assert.equal(changed.blocks[2].speaker, '메튜');
  assert.equal(changed.blocks[0].characterId, gm.id);
  assert.equal(changed.original[0]?.raw, raw);
  assert.deepEqual(parse(JSON.stringify(changed), 'project.json'), changed);
  const custom = { ...p, blocks: p.blocks.map((b) => ({ ...b, characterId: null })) };
  assert.equal(
    updateCharacter(custom, { ...gm, name: '다른 이름' }).blocks[0].speaker,
    'GM',
  );
});
test('캐릭터 상속과 부분 순서 검색', () => {
  const p = parse(
    JSON.stringify({
      messages: [
        { speaker: 'GM', text: 'a', iconUrl: 'https://example.com/a', color: '#123456' },
      ],
    }),
    'sample.json',
  );
  const b = inheritCharacter({ ...p.blocks[0], speaker: 'custom' }, p.characters![0]);
  assert.equal(b.speaker, 'GM');
  assert.equal(b.iconUrl, 'https://example.com/a');
  assert.equal(b.color, '#123456');
  assert.equal(fuzzyName('사령관 그레샴', '사그샴'), true);
  assert.equal(fuzzyName('메튜', 'GM'), false);
});

import { parseClipboardCharacter } from './clipboardCharacter.ts';
test('코코포리아 붙여넣기는 필요한 필드와 표정만 추출', () => {
  const url = 'https://example.com/normal.png';
  const c = parseClipboardCharacter(
    JSON.stringify({
      kind: 'character',
      data: {
        name: '라르코',
        color: '#A69BAC',
        iconUrl: `[${url}](${url})`,
        faces: [
          { label: '@평소', iconUrl: url },
          { label: '@대화', iconUrl: 'https://example.com/talk.png' },
        ],
        memo: '제외',
        status: [{ label: 'HP', value: 28 }],
        commands: '제외',
      },
    }),
  );
  assert.equal(c.name, '라르코');
  assert.equal(c.iconUrl, url);
  assert.equal(c.faces.length, 2);
  assert.equal(c.faces[0].name, '@평소');
  assert.deepEqual(Object.keys(c).sort(), ['color', 'faces', 'iconUrl', 'id', 'name']);
  assert.notEqual(
    parseClipboardCharacter(
      JSON.stringify({ kind: 'character', data: { name: '라르코' } }),
    ).id,
    c.id,
  );
  assert.throws(() => parseClipboardCharacter('{bad'));
  assert.throws(() =>
    parseClipboardCharacter(JSON.stringify({ kind: 'item', data: { name: '라르코' } })),
  );
  assert.throws(() =>
    parseClipboardCharacter(
      JSON.stringify({
        kind: 'character',
        data: { name: '라르코', iconUrl: 'javascript:alert(1)' },
      }),
    ),
  );
  const fallback = parseClipboardCharacter(
    JSON.stringify({
      kind: 'character',
      data: { name: '라르코', faces: [{ iconUrl: url }] },
    }),
  );
  assert.equal(fallback.iconUrl, url);
  assert.equal(fallback.faces[0].name, '');
});

import { SYSTEM_CHARACTER_ID, systemCharacter, updateSystemBadge } from './systemCharacter.ts';
test('시스템 배지 문구는 프로젝트에만 저장되며 화자와 메시지를 변경하지 않는다', () => {
  assert.ok(isMeaningfulProject(updateSystemBadge(blank(), '안내')));
  const p = parse(JSON.stringify({
    messages: [
      { type: 'system', text: '안내' }, { speaker: '시스템', text: '대사' },
    ]
  }), 'badge.json');
  const edited = updateSystemBadge(p, '  <GM & KP>  ');
  assert.equal(edited.blocks, p.blocks);
  assert.deepEqual(JSON.parse(exportLog(edited, 'json')), JSON.parse(exportLog(p, 'json')));
  assert.doesNotMatch(exportLog(edited, 'html'), /class="system-tag"/);
  const styles = defaultProjectStyles();
  styles.global = switchBaseTheme(styles.global, 'log-director');
  const saved = parse(JSON.stringify({ ...edited, styles }), 'badge.project.json');
  const sys = saved.characters!.find(c => c.id === SYSTEM_CHARACTER_ID)!;
  assert.equal(sys.systemBadge, '<GM & KP>');
  assert.equal(sys.name, systemCharacter().name);
  assert.equal('speaker' in saved.blocks[0], false);
  assert.equal(saved.blocks[1].speaker, '시스템');
  assert.match(exportLog(saved, 'html'), /class="system-tag">&lt;GM &amp; KP&gt;<\/span>/);
  const reset = updateSystemBadge(saved, '  ');
  assert.match(exportLog(reset, 'html'), /class="system-tag">SYSTEM<\/span>/);
  assert.deepEqual(reset.characters, p.characters);
});
test('시스템 캐릭터는 고정 ID로 생성되고 화자 키 없이 전용 형식으로 왕복', () => {
  const p = parse(
    JSON.stringify({
      messages: [
        { type: 'system', text: '알림' },
        {
          type: 'normal',
          speaker: 'GM',
          text: '대사',
          iconUrl: 'https://example.com/a',
          color: '#123456',
        },
      ],
    }),
    'log.json',
  );
  assert.equal(p.characters!.filter((c) => c.id === SYSTEM_CHARACTER_ID).length, 1);
  assert.equal(Object.hasOwn(p.blocks[0], 'speaker'), false);
  assert.equal(p.blocks[0].characterId, SYSTEM_CHARACTER_ID);
  assert.throws(() => updateCharacter(p, { ...systemCharacter(), name: '변경' }));
  const system = inheritCharacter(p.blocks[1], systemCharacter());
  assert.equal(Object.hasOwn(system, 'speaker'), false);
  assert.equal(system.sourceType, 'system');
  assert.equal(system.iconUrl, '');
  const next = { ...p, blocks: [system] };
  const exported = JSON.parse(exportLog(next, 'json'));
  assert.equal(Object.hasOwn(exported.messages[0], 'speaker'), false);
  assert.equal(exported.messages[0].type, 'system');
  assert.equal(exported.messages[0].iconUrl, undefined);
  assert.equal(exported.messages[0].color, undefined);
  assert.equal(
    Object.hasOwn(parse(JSON.stringify(exported), 'log.json').blocks[0], 'speaker'),
    false,
  );
  assert.deepEqual(parse(JSON.stringify(next), 'project.json'), next);
  assert.ok(exportLog(next, 'html').includes('class="message system"'));
  assert.ok(!exportLog(next, 'html').includes('<img'));
  assert.ok(exportLog(next, 'md').includes('> 대사'));
  const normal = inheritCharacter(
    system,
    p.characters!.find((c) => c.name === 'GM')!,
  );
  assert.equal(normal.sourceType, 'normal');
  assert.equal(normal.speaker, 'GM');
});

test('시스템과 시스템 메시지라는 일반 화자는 내장 항목과 독립적으로 편집·검색된다', () => {
  const builtin = systemCharacter();
  assert.equal(hasCharacterName([builtin], '시스템'), false);
  assert.equal(hasCharacterName([builtin], builtin.name), false);
  assert.deepEqual(speakerCandidates([builtin], '시스템').normal, []);
  const p = parse(JSON.stringify({
    messages: [
      { type: 'system', text: '안내' },
      { speaker: '시스템 메시지', text: '일반 대사' },
      { speaker: '시스템', text: '인공지능' },
    ]
  }), 'system.json');
  const [sys, other, ai] = p.blocks;
  const list = p.characters!;
  const selected = speakerCandidates(list, '시스템').normal[0];
  assert.equal(selected.id, ai.characterId);
  assert.notEqual(selected.id, SYSTEM_CHARACTER_ID);
  assert.equal(hasCharacterName(list, selected.name), true);
  assert.equal(compileQuery('from:시스템')(sys), false);
  assert.equal(compileQuery('from:시스템')(ai), true);
  assert.equal(compileQuery('is:system')(ai), false);
  assert.equal(compileQuery('is:system')(sys), true);
  assert.throws(() => updateCharacter(p, { ...selected, name: other.speaker! }));
  const edited = updateCharacter(p, { ...selected, color: '#ABCDEF' });
  assert.equal(edited.blocks[2].color, '#ABCDEF');
  assert.equal(edited.blocks[0].characterId, SYSTEM_CHARACTER_ID);
  assert.equal('speaker' in edited.blocks[0], false);
  const only = { ...p, characters: list.filter(c => c.id !== other.characterId), blocks: [sys, ai] };
  assert.equal(updateCharacter(only, { ...selected, name: builtin.name }).blocks[1].speaker, builtin.name);
  const pinned = [builtin, selected];
  assert.equal(moveCharacter(pinned, 0, 1, true), pinned);
  assert.equal(moveCharacter(pinned, 1, 0, false), pinned);
  const reopened = parse(JSON.stringify(edited), 'p.project.json');
  assert.equal(reopened.blocks[2].characterId, selected.id);
  const messages = JSON.parse(exportLog(reopened, 'json')).messages;
  assert.equal('speaker' in messages[0], false);
  assert.equal(messages[2].speaker, '시스템');
});

test('TXT의 system 예약어와 같은 일반 화자 이름도 왕복된다', () => {
  const names = ['시스템', 'system', 'SYSTEM', '\\system', '\\\\system'];
  const p = parse(JSON.stringify({
    messages: [
      { type: 'system', text: '알림' },
      ...names.map(speaker => ({ speaker, text: '대사' })),
    ]
  }), 'names.json');
  const [builtin, ...normal] = parse(exportLog(p, 'txt'), 'names.txt').blocks;
  assert.equal(builtin.characterId, SYSTEM_CHARACTER_ID);
  assert.equal('speaker' in builtin, false);
  assert.deepEqual(normal.map(b => b.speaker), names);
  assert.ok(normal.every(b => b.sourceType === 'normal' && b.characterId !== SYSTEM_CHARACTER_ID));
});

test('이전 null 시스템 화자는 불러올 때 키 제거', () => {
  const p = parse(
    JSON.stringify({ messages: [{ type: 'system', speaker: null, text: '알림' }] }),
    'old.json',
  );
  assert.equal(Object.hasOwn(p.blocks[0], 'speaker'), false);
  const oldProject = { ...p, blocks: p.blocks.map((b) => ({ ...b, speaker: null })) };
  assert.equal(
    Object.hasOwn(
      parse(JSON.stringify(oldProject), 'old.project.json').blocks[0],
      'speaker',
    ),
    false,
  );
});

import {
  cloneBlockForPaste,
  insertClonedBlocks,
  splitBlock,
  mergeConsecutive,
  PAGE_SIZE,
  resolveMergeSeparator,
} from './logOperations.ts';
test('연속 병합은 화자와 채널 경계를 지키고 첫 표정과 시각을 유지', () => {
  const p = parse(
    JSON.stringify({
      messages: [
        {
          speaker: 'GM',
          text: '첫 줄',
          channelName: '메인',
          iconUrl: 'https://example.com/a',
          timestamp: 'first',
        },
        {
          speaker: 'GM',
          text: '다음 줄',
          channelName: '메인',
          iconUrl: 'https://example.com/b',
          timestamp: 'second',
        },
        { speaker: 'GM', text: '잡담', channelName: '잡담' },
        { type: 'system', text: '공지1', channelName: '메인' },
        { type: 'system', text: '공지2', channelName: '메인' },
      ],
    }),
    'sample.json',
  );
  const before = JSON.stringify(p);
  // 기본 동작: 표정이 다르면 병합하지 않고 분리 유지
  const defaultBlocks = mergeConsecutive(p.blocks);
  assert.equal(defaultBlocks.length, 4);
  assert.equal(defaultBlocks[0].text, '첫 줄');
  assert.equal(defaultBlocks[1].text, '다음 줄');

  // mergeDifferentFaces = true: 표정이 달라도 첫 표정과 시각을 유지하며 병합
  const blocks = mergeConsecutive(p.blocks, undefined, '\n', true);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].text, '첫 줄\n다음 줄');
  assert.equal(blocks[0].timestamp, 'first');
  assert.equal(blocks[0].iconUrl, 'https://example.com/a');
  assert.equal(blocks[2].text, '공지1\n공지2');
  assert.equal(Object.hasOwn(blocks[2], 'speaker'), false);
  // 선택된 메시지만 병합하고 선택되지 않은 연속 메시지는 유지
  const partial = mergeConsecutive(p.blocks, new Set([p.blocks[0].id, p.blocks[1].id]), '\n', true);
  assert.equal(partial.length, 4);
  assert.equal(partial[0].text, '첫 줄\n다음 줄');
  assert.equal(partial[2].text, '공지1');
  assert.equal(partial[3].text, '공지2');
  assert.equal(JSON.stringify(p), before);
  assert.equal(PAGE_SIZE, 1000);

  // 주사위 판정이 있는 메시지 직후의 메시지는 같은 화자·채널이어도 병합하지 않음
  const withDice = parse(
    JSON.stringify({
      messages: [
        { speaker: 'GM', text: '선언', channelName: '메인' },
        {
          speaker: 'GM',
          text: '판정 굴림',
          diceResult: '(1D100<=50) ＞ 20 ＞ 성공',
          channelName: '메인',
        },
        { speaker: 'GM', text: '판정 후 대사', channelName: '메인' },
        { speaker: 'GM', text: '이어진 대사', channelName: '메인' },
      ],
    }),
    'dice-merge.json',
  );
  const mergedDice = mergeConsecutive(withDice.blocks);
  assert.equal(mergedDice.length, 2);
  assert.equal(mergedDice[0].text, '선언\n판정 굴림');
  assert.equal(mergedDice[0].diceResult, '(1D100<=50) ＞ 20 ＞ 성공');
  assert.equal(mergedDice[1].text, '판정 후 대사\n이어진 대사');
});

import { navigateMessages, swapMessage, visibleMessageOffset } from './keyboardNavigation.ts';

test('선택 해제 후 현재 목록에서 마지막 커서의 앞뒤로 이동한다', () => {
  const order = ['a', 'd', 'g', 'k'];
  const move = (key: 'ArrowUp' | 'ArrowDown', last: string, cursor: string | null = null) =>
    navigateMessages(order, cursor, new Set(), key, false, 1, last);
  assert.deepEqual(move('ArrowUp', 'g')?.selected, new Set(['d']));
  assert.deepEqual(move('ArrowDown', 'g')?.selected, new Set(['k']));
  assert.equal(move('ArrowDown', 'g', 'a')?.id, 'd');
  assert.equal(move('ArrowUp', 'missing')?.id, 'a');
  assert.equal(move('ArrowDown', 'k')?.id, 'k');
});

test('순서 이동 기준은 화면 안에서 메시지가 차지하던 상대 위치다', () => {
  const viewport = { top: 100, bottom: 600 };
  const offset = (top: number) => visibleMessageOffset(viewport, { top, bottom: top + 90 });
  assert.equal(offset(300), 200);
  assert.equal(offset(100), 0);
  assert.equal(offset(75), -25);
  assert.equal(offset(599), 499);
  assert.equal(offset(600), undefined);
  assert.equal(offset(10), undefined);
});
test('Ctrl 방향키는 커서를 되돌려도 선택을 보존하고 일반 방향키는 단일 선택', () => {
  const order = ['a', 'b', 'c', 'd'];
  let next = navigateMessages(order, 'a', new Set(['a']), 'ArrowDown', true)!;
  next = navigateMessages(order, next.id, next.selected, 'ArrowDown', true)!;
  next = navigateMessages(order, next.id, next.selected, 'ArrowUp', true)!;
  assert.equal(next.id, 'b');
  assert.deepEqual([...next.selected], ['a', 'b', 'c']);
  next = navigateMessages(order, next.id, next.selected, 'ArrowDown', false)!;
  assert.deepEqual([...next.selected], ['c']);
});
test('Home End와 10개 이동 및 페이지 경계', () => {
  const order = Array.from({ length: 1012 }, (_, i) => String(i));
  assert.equal(navigateMessages(order, '999', new Set(), 'PageDown', false)?.index, 1009);
  assert.equal(navigateMessages(order, '1009', new Set(), 'PageUp', false)?.index, 999);
  // Shift + 위/아래 10칸 이동 (step=10, 단일 선택)
  assert.equal(navigateMessages(order, '50', new Set(), 'ArrowDown', false, 10)?.index, 60);
  assert.equal(navigateMessages(order, '50', new Set(), 'ArrowUp', false, 10)?.index, 40);
  // Ctrl+Shift + 위/아래 10칸 이동 (extend=true, step=10): 지나간 10개를 모두 선택에 포함
  const bulkDown = navigateMessages(order, '50', new Set(['50']), 'ArrowDown', true, 10)!;
  assert.equal(bulkDown.index, 60);
  assert.equal(bulkDown.selected.size, 11);
  for (let i = 50; i <= 60; i++) {
    assert.ok(bulkDown.selected.has(String(i)));
  }
  const bulkUp = navigateMessages(order, '60', new Set(['60']), 'ArrowUp', true, 10)!;
  assert.equal(bulkUp.index, 50);
  assert.equal(bulkUp.selected.size, 11);
  for (let i = 50; i <= 60; i++) {
    assert.ok(bulkUp.selected.has(String(i)));
  }
  assert.equal(navigateMessages(order, '999', new Set(), 'Home', false)?.index, 0);
  assert.equal(navigateMessages(order, '999', new Set(), 'End', false)?.index, 1011);
  assert.equal(navigateMessages(order, '0', new Set(), 'ArrowUp', false)?.index, 0);
  assert.equal(navigateMessages([], null, new Set(), 'Home', false), null);
});
test('Alt 이동은 인접 메시지만 교환하며 입력과 원본은 보존', () => {
  const blocks = ['a', 'b', 'c'].map((id) => ({
    id,
    speaker: 'GM',
    text: id,
    diceResult: '',
  }));
  assert.deepEqual(
    swapMessage(blocks, 'b', 1).map((b) => b.id),
    ['a', 'c', 'b'],
  );
  assert.deepEqual(
    swapMessage(blocks, 'b', -1).map((b) => b.id),
    ['b', 'a', 'c'],
  );
  assert.equal(swapMessage(blocks, 'a', -1), blocks);
  assert.deepEqual(
    blocks.map((b) => b.id),
    ['a', 'b', 'c'],
  );
});

import {
  autoClosePair,
  deletePairOnBackspace,
  shouldSkipCloseChar,
  wrapSelectedText,
} from './textEdit.ts';
test('선택 텍스트 따옴표·괄호 자동 감싸기 및 자동 닫기', () => {
  // 1) 선택된 텍스트 감싸기
  assert.deepEqual(wrapSelectedText('안녕 세상', 3, 5, '"'), {
    text: '안녕 "세상"',
    selectionStart: 4,
    selectionEnd: 6,
  });
  assert.deepEqual(wrapSelectedText('대사', 0, 2, '('), {
    text: '(대사)',
    selectionStart: 1,
    selectionEnd: 3,
  });
  assert.deepEqual(wrapSelectedText('대사', 0, 2, '['), {
    text: '[대사]',
    selectionStart: 1,
    selectionEnd: 3,
  });
  assert.deepEqual(wrapSelectedText('대사', 0, 2, '{'), {
    text: '{대사}',
    selectionStart: 1,
    selectionEnd: 3,
  });
  assert.deepEqual(wrapSelectedText('대사', 0, 2, "'"), {
    text: "'대사'",
    selectionStart: 1,
    selectionEnd: 3,
  });
  assert.deepEqual(wrapSelectedText('대사', 2, 0, '「'), {
    text: '「대사」',
    selectionStart: 1,
    selectionEnd: 3,
  });
  assert.equal(wrapSelectedText('대사', 1, 1, '"'), null);
  assert.equal(wrapSelectedText('대사', 0, 2, 'a'), null);

  // 2) 커서 위치에서 " 또는 ( 입력 시 자동 닫기 및 커서 이동
  assert.deepEqual(autoClosePair('', 0, '"'), {
    text: '""',
    cursor: 1,
  });
  assert.deepEqual(autoClosePair('안녕하세요 ', 6, '('), {
    text: '안녕하세요 ()',
    cursor: 7,
  });
  assert.deepEqual(autoClosePair('메모 ', 3, '「'), {
    text: '메모 「」',
    cursor: 4,
  });
  // 영문 단어 중간 apostrophe(don't)는 자동 닫기 제외
  assert.equal(autoClosePair("don", 3, "'"), null);
  // 지원하지 않는 일반 키는 null
  assert.equal(autoClosePair('테스트', 2, 'a'), null);

  // 3) 닫힘 문자 입력 시 이미 앞에 닫힘 문자가 있으면 스킵
  assert.equal(shouldSkipCloseChar('()', 1, ')'), true);
  assert.equal(shouldSkipCloseChar('""', 1, '"'), true);
  assert.equal(shouldSkipCloseChar('(안녕)', 3, ')'), true);
  assert.equal(shouldSkipCloseChar('(안녕', 3, ')'), false); // 뒤에 닫힘 문자가 없으면 false

  // 4) 백스페이스로 빈 쌍 삭제
  assert.deepEqual(deletePairOnBackspace('()', 1), {
    text: '',
    cursor: 0,
  });
  assert.deepEqual(deletePairOnBackspace('""', 1), {
    text: '',
    cursor: 0,
  });
  assert.deepEqual(deletePairOnBackspace('「」', 1), {
    text: '',
    cursor: 0,
  });
  assert.equal(deletePairOnBackspace('(안녕)', 1), null); // 내용이 있으면 삭제 안 함
});

test('일괄 편집 대표 선택, 표정 조건, 일괄 패치 및 단일 적용', () => {
  const charA = {
    id: 'c-a',
    name: '제타',
    color: '#112233',
    iconUrl: 'https://example.com/a1.png',
    faces: [
      { name: '기본', iconUrl: 'https://example.com/a1.png' },
      { name: '웃음', iconUrl: 'https://example.com/a2.png' },
    ],
  };
  const charB = {
    id: 'c-b',
    name: '알파',
    color: '#445566',
    iconUrl: 'https://example.com/b1.png',
    faces: [{ name: '기본', iconUrl: 'https://example.com/b1.png' }],
  };
  const sys = systemCharacter();
  const baseProject = {
    format: 'log-studio' as const,
    version: 1 as const,
    title: '테스트',
    original: [],
    characters: [charA, charB, sys],
    blocks: [
      {
        id: 'm1',
        characterId: 'c-a',
        speaker: '제타',
        color: '#112233',
        iconUrl: 'https://example.com/a1.png',
        text: '첫 대사',
        diceResult: '성공',
        channel: '메인',
        timestamp: '10:00',
        sourceType: 'normal',
      },
      {
        id: 'm2',
        characterId: 'c-b',
        speaker: '알파',
        color: '#445566',
        iconUrl: 'https://example.com/b1.png',
        text: '둘째 대사',
        diceResult: '',
        channel: '잡담',
        timestamp: '10:01',
        sourceType: 'normal',
      },
      {
        id: 'm3',
        characterId: 'c-a',
        speaker: '제타',
        color: '#112233',
        iconUrl: 'https://example.com/a1.png',
        text: '셋째 대사',
        diceResult: '실패',
        channel: '메인',
        timestamp: '10:02',
        sourceType: 'normal',
      },
    ],
  };

  // 대표 메시지 선택: 커서가 선택 안에 있으면 커서, 없으면 맨 위 선택 메시지
  assert.equal(
    pickRepresentativeId(
      baseProject.blocks,
      baseProject.blocks,
      new Set(['m2', 'm3']),
      'm3',
    ),
    'm3',
  );
  assert.equal(
    pickRepresentativeId(
      baseProject.blocks,
      baseProject.blocks,
      new Set(['m2', 'm3']),
      'm1',
    ),
    'm2',
  );
  assert.equal(
    pickRepresentativeId(
      baseProject.blocks,
      [baseProject.blocks[2]],
      new Set(['m2', 'm3']),
      'm2',
    ),
    'm3',
  );

  // 같은 캐릭터만 선택했을 때만 표정 일괄 변경 가능
  const sameCharBulk = createBulkEditState(
    'm1',
    new Set(['m1', 'm3']),
    baseProject.blocks[0],
  );
  assert.equal(
    getBulkFaceCharacter(baseProject.blocks, sameCharBulk, baseProject.characters)?.id,
    'c-a',
  );

  const mixedBulk = createBulkEditState(
    'm1',
    new Set(['m1', 'm2']),
    baseProject.blocks[0],
  );
  assert.equal(
    getBulkFaceCharacter(baseProject.blocks, mixedBulk, baseProject.characters),
    undefined,
  );

  // 캐릭터 일괄 지정 + 표정 + 대사 앞뒤 추가 및 기존 대사 내부 일괄 치환
  const edited = applyBulkEditToProject(baseProject, {
    ...mixedBulk,
    speakerAction: { type: 'character', character: charA },
    iconUrl: 'https://example.com/a2.png',
    channel: '정보',
    textPrefix: '"',
    textSuffix: '"',
    replaceFind: '대사',
    replaceTo: '발언',
    diceMode: 'remove',
  });
  assert.equal(edited.blocks[0].text, '"첫 발언"');
  assert.equal(edited.blocks[1].text, '"둘째 발언"');
  assert.equal(edited.blocks[2].text, '셋째 대사');
  assert.equal(edited.blocks[0].characterId, 'c-a');
  assert.equal(edited.blocks[1].characterId, 'c-a');
  assert.equal(edited.blocks[1].iconUrl, 'https://example.com/a2.png');
  assert.equal(edited.blocks[0].channel, '정보');
  assert.equal(edited.blocks[1].channel, '정보');
  assert.equal(edited.blocks[0].diceResult, '');
  assert.equal(edited.blocks[2].channel, '메인');
  // 원본 project는 불변 유지
  assert.equal(baseProject.blocks[1].speaker, '알파');

  // 사용자 지정으로 연결 해제 시 기존 화자 이름은 유지하고 characterId만 해제
  const unlinked = applyBulkEditToProject(baseProject, {
    ...mixedBulk,
    speakerAction: { type: 'unlink' },
  });
  assert.equal(unlinked.blocks[0].characterId, null);
  assert.equal(unlinked.blocks[0].speaker, '제타');
  assert.equal(unlinked.blocks[1].characterId, null);
  assert.equal(unlinked.blocks[1].speaker, '알파');

  // 시스템 전환 시 speaker 키 제거 불변 조건 준수
  const systemConverted = applyBulkEditToProject(baseProject, {
    ...mixedBulk,
    speakerAction: { type: 'character', character: sys },
  });
  assert.equal('speaker' in systemConverted.blocks[0], false);
  assert.equal('speaker' in systemConverted.blocks[1], false);
  assert.equal(systemConverted.blocks[1].sourceType, 'system');
});

import { moveSelectedMessages } from './keyboardNavigation.ts';
test('일괄 이동(moveBlocks, moveSelectedMessages): 떨어진 선택 블록 응집 및 사이 틈 삽입', () => {
  const blocks = ['1', '2', '3', '4'].map((id) => ({
    id,
    speaker: 'A',
    text: id,
    diceResult: '',
  }));

  // [1, 2, 3, 4]에서 [1, 2, 4]를 선택해 [3] 바로 앞으로 이동 -> [1, 2, 4, 3]
  assert.deepEqual(
    moveBlocks(blocks, new Set(['1', '2', '4']), '3', false).map((b) => b.id),
    ['1', '2', '4', '3'],
  );

  // [1, 2, 3, 4]에서 [1, 2, 4]를 선택해 [3] 바로 뒤로 이동 -> [3, 1, 2, 4]
  assert.deepEqual(
    moveBlocks(blocks, new Set(['1', '2', '4']), '3', true).map((b) => b.id),
    ['3', '1', '2', '4'],
  );

  // 떨어진 블록 [1, 3]을 [4] 뒤로 이동 -> [2, 4, 1, 3]
  assert.deepEqual(
    moveBlocks(blocks, new Set(['1', '3']), '4', true).map((b) => b.id),
    ['2', '4', '1,3'.split(',')[0], '3'],
  );

  // 순서 변화가 없는 경우 원본 배열 참조를 그대로 반환 (불필요한 히스토리 방지)
  assert.equal(moveBlocks(blocks, new Set(['1', '2']), '3', false), blocks);

  // Alt+방향키 일괄 이동: 떨어진 [1, 3]을 위로 이동 시 첫 비선택 [2] 앞으로 응집 -> [1, 3, 2, 4]
  assert.deepEqual(
    moveSelectedMessages(blocks, new Set(['1', '3']), -1).map((b) => b.id),
    ['1', '3', '2', '4'],
  );

  // Alt+방향키 일괄 이동: 떨어진 [2, 4]를 아래로 이동 시 마지막 비선택 [3] 뒤로 응집 -> [1, 3, 2, 4]
  assert.deepEqual(
    moveSelectedMessages(blocks, new Set(['2', '4']), 1).map((b) => b.id),
    ['1', '3', '2', '4'],
  );

  // 원본 배열 불변 유지
  assert.deepEqual(
    blocks.map((b) => b.id),
    ['1', '2', '3', '4'],
  );
});

import {
  CHANNEL_FILTER_ALL,
  CHANNEL_FILTER_NONE,
  collectChannels,
  filterBlocksByChannel,
} from './channels.ts';
test('채널 집계: 기본 채널 유지, 메시지 수 카운트, 빈 커스텀 채널 자동 제거', () => {
  const blocks = [
    { id: '1', speaker: 'A', text: '1', diceResult: '', channel: '메인' },
    { id: '2', speaker: 'A', text: '2', diceResult: '', channel: '잡담' },
    { id: '3', speaker: 'A', text: '3', diceResult: '', channel: '잡담' },
    { id: '4', speaker: 'A', text: '4', diceResult: '', channel: '비밀' },
  ];

  assert.deepEqual(collectChannels(blocks), [
    { name: '', count: 0, isDefault: true },
    { name: '메인', count: 1, isDefault: true },
    { name: '잡담', count: 2, isDefault: false },
    { name: '비밀', count: 1, isDefault: false },
  ]);

  // '비밀' 채널의 마지막 메시지가 다른 채널로 변경되거나 삭제되면 집계에서 자연스럽게 제거됨
  const afterMove = blocks.map((b) => (b.id === '4' ? { ...b, channel: '메인' } : b));
  assert.deepEqual(collectChannels(afterMove), [
    { name: '', count: 0, isDefault: true },
    { name: '메인', count: 2, isDefault: true },
    { name: '잡담', count: 2, isDefault: false },
  ]);

  // 빈 로그에서도 기본 채널('', '메인')은 항상 존재
  assert.deepEqual(collectChannels([]), [
    { name: '', count: 0, isDefault: true },
    { name: '메인', count: 0, isDefault: true },
  ]);
});

import {
  formatRelativeTime,
  isMeaningfulProject,
  saveAutosave,
  loadAutosave,
  clearAutosave,
} from './storage.ts';
function createMockIndexedDB() {
  const stores = new Map<string, Map<string, unknown>>();
  return {
    open(_name: string, _version?: number) {
      const req: any = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      const db: any = {
        objectStoreNames: {
          contains: (storeName: string) => stores.has(storeName),
        },
        createObjectStore: (storeName: string) => {
          if (!stores.has(storeName)) stores.set(storeName, new Map());
        },
        transaction: (storeName: string) => {
          const map = stores.get(storeName) ?? new Map<string, unknown>();
          stores.set(storeName, map);
          const tx: any = { oncomplete: null, onerror: null, onabort: null };
          const scheduleComplete = () =>
            queueMicrotask(() => {
              tx.oncomplete?.();
            });
          return {
            objectStore: () => ({
              get: (key: string) => {
                const getReq: any = { result: undefined, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  getReq.result = map.get(key);
                  getReq.onsuccess?.();
                });
                return getReq;
              },
              put: (val: unknown, key: string) => {
                map.set(key, val);
                scheduleComplete();
              },
              delete: (key: string) => {
                map.delete(key);
                scheduleComplete();
              },
            }),
            set oncomplete(fn: any) {
              tx.oncomplete = fn;
            },
            set onerror(fn: any) {
              tx.onerror = fn;
            },
            set onabort(fn: any) {
              tx.onabort = fn;
            },
          };
        },
        close: () => { },
      };
      req.result = db;
      queueMicrotask(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

test('자동저장: 상대 시간 포맷팅, 유의미한 프로젝트 판별, IndexedDB 저장 및 복원', async () => {
  const baseTime = 1700000000000;
  assert.equal(formatRelativeTime(baseTime, baseTime + 20_000), '방금 전');
  assert.equal(formatRelativeTime(baseTime, baseTime + 5 * 60_000), '5분 전');
  assert.equal(formatRelativeTime(baseTime, baseTime + 2 * 3600_000), '2시간 전');
  assert.equal(formatRelativeTime(baseTime, baseTime + 3 * 86400_000), '3일 전');

  // 유의미한 프로젝트 판별: 빈 프로젝트는 저장하지 않음
  assert.equal(
    isMeaningfulProject({
      format: 'log-studio',
      version: 1,
      title: '새 로그',
      original: [],
      blocks: [],
    }),
    false,
  );
  assert.equal(
    isMeaningfulProject({
      format: 'log-studio',
      version: 1,
      title: '제목 있는 로그',
      original: [],
      blocks: [],
    }),
    true,
  );
  assert.equal(
    isMeaningfulProject({
      format: 'log-studio',
      version: 1,
      title: '새 로그',
      original: [{ name: 'sample.json', raw: '{}' }],
      blocks: [],
    }),
    true,
  );

  // mock IndexedDB + localStorage 설정 후 저장 및 복원 검증
  const legacyStore = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => legacyStore.get(k) ?? null,
    setItem: (k: string, v: string) => legacyStore.set(k, v),
    removeItem: (k: string) => legacyStore.delete(k),
  };
  (globalThis as any).indexedDB = createMockIndexedDB();

  const sampleProject = {
    format: 'log-studio' as const,
    version: 1 as const,
    title: '테스트 세션',
    original: [],
    blocks: [
      {
        id: 'b1',
        speaker: 'GM',
        text: '세션 시작',
        diceResult: '',
        sourceType: 'normal',
      },
    ],
  };

  await clearAutosave();
  assert.equal(await loadAutosave(), null);

  assert.equal(await saveAutosave(sampleProject, baseTime), true);
  const loaded = await loadAutosave();
  assert.ok(loaded);
  assert.equal(loaded.savedAt, baseTime);
  assert.equal(loaded.project.title, '테스트 세션');
  assert.equal(loaded.project.blocks.length, 1);
  assert.equal(loaded.project.blocks[0].text, '세션 시작');

  await clearAutosave();
  assert.equal(await loadAutosave(), null);

  // 5MB 이상 대용량 프로젝트도 IndexedDB에서는 정상 자동저장 및 복원 가능
  const oversizedProject = {
    format: 'log-studio' as const,
    version: 1 as const,
    title: '대용량 테스트',
    original: [{ name: 'big.json', raw: 'x'.repeat(6 * 1024 * 1024) }],
    blocks: [],
  };
  assert.equal(await saveAutosave(oversizedProject, baseTime), true);
  const loadedOversized = await loadAutosave();
  assert.ok(loadedOversized);
  assert.equal(loadedOversized.project.title, '대용량 테스트');

  await clearAutosave();
});

import fs from 'node:fs';
import { isSafeImageUrl } from './importFormats.ts';
import {
  blobToDataUrl,
  collectExternalImageUrls,
  embedExternalImagesInProject,
  getUnusedImageStats,
  internProjectImages,
  isImagePoolRef,
  normalizeProjectImagePool,
  resolveImageUrl,
} from './imagePool.ts';
test('다중 포맷 파싱: HTML(일반/Raw/CCF base64), Markdown, JSON 및 project.json', () => {
  // 1) base64 이미지 URL 안전성 검증
  assert.equal(isSafeImageUrl('https://example.com/a.png'), true);
  assert.equal(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);

  // 2) sample_log 포맷 파일 검증
  const jsonRaw = fs.readFileSync('sample_log/json_sample.json', 'utf8');
  const jsonProj = parse(jsonRaw, 'json_sample.json');
  assert.ok(jsonProj.blocks.length > 100);

  const jsonBase64Raw = fs.readFileSync('sample_log/json_sample_base64.json', 'utf8');
  const jsonBase64Proj = parse(jsonBase64Raw, 'json_sample_base64.json');
  assert.equal(jsonBase64Proj.blocks.length, jsonProj.blocks.length);
  assert.ok(jsonBase64Proj.images && Object.keys(jsonBase64Proj.images).length > 0);
  assert.ok(jsonBase64Proj.blocks.some((b) => isImagePoolRef(b.iconUrl)));
  assert.ok(
    jsonBase64Proj.blocks.some((b) =>
      resolveImageUrl(b.iconUrl, jsonBase64Proj.images).startsWith('data:image/'),
    ),
  );

  const htmlRaw = fs.readFileSync('sample_log/html_sample.html', 'utf8');
  const htmlProj = parse(htmlRaw, 'html_sample.html');
  assert.ok(htmlProj.blocks.length > 100);
  assert.ok(htmlProj.blocks.some((b) => b.diceResult.length > 0));
  assert.ok(htmlProj.blocks.some((b) => b.sourceType === 'system' && !('speaker' in b)));
  assert.equal(htmlProj.blocks[0]?.channel, '메인');
  assert.ok(!htmlProj.blocks[0]?.text.startsWith('[메인]'));

  const htmlCcfRaw = fs.readFileSync('sample_log/html_ccf_sample.html', 'utf8');
  const htmlCcfProj = parse(htmlCcfRaw, 'html_ccf_sample.html');
  assert.ok(htmlCcfProj.blocks.length > 100);
  assert.ok(htmlCcfProj.images && Object.keys(htmlCcfProj.images).length > 0);
  assert.ok(
    htmlCcfProj.blocks.some((b) =>
      resolveImageUrl(b.iconUrl, htmlCcfProj.images).startsWith('data:image/'),
    ),
  );

  const htmlRawText = fs.readFileSync('sample_log/html_raw_sample.html', 'utf8');
  const htmlRawProj = parse(htmlRawText, 'html_raw_sample.html');
  assert.ok(htmlRawProj.blocks.length > 100);

  const mdRaw = fs.readFileSync('sample_log/markdown_sample.md', 'utf8');
  const mdProj = parse(mdRaw, 'markdown_sample.md');
  assert.ok(mdProj.blocks.length > 100);
  assert.ok(mdProj.blocks.some((b) => b.sourceType === 'system' && !('speaker' in b)));
  assert.ok(mdProj.blocks.some((b) => b.diceResult.length > 0));
  assert.equal(mdProj.blocks[0]?.channel, '메인');
  assert.ok(!mdProj.blocks[0]?.text.startsWith('*[메인]*'));
  assert.equal(mdProj.blocks[1]?.channel, '잡담');

  const txtRaw = fs.readFileSync('sample_log/txt_sample.txt', 'utf8');
  const txtProj = parse(txtRaw, 'txt_sample.txt');
  assert.ok(txtProj.blocks.length > 100);
  assert.ok(txtProj.blocks.some((b) => b.sourceType === 'system' && !('speaker' in b)));
  assert.ok(txtProj.blocks.some((b) => b.diceResult.length > 0));
  assert.equal(txtProj.blocks[0]?.channel, '메인');
  assert.equal(txtProj.blocks[1]?.channel, '잡담');

  // 3) 채널 미표기 시 빈 채널('') 처리 및 JSON channelName 우선 참조 검증
  const emptyChJson = parse(
    JSON.stringify({
      title: 'Empty Channel JSON',
      messages: [
        { type: 'normal', speaker: 'A', channel: 'main', channelName: '', text: 'hello' },
        { type: 'normal', speaker: 'A', channel: 'other', text: 'world' },
      ],
    }),
    'empty.json',
  );
  assert.equal(emptyChJson.blocks[0]?.channel, '');
  assert.equal(emptyChJson.blocks[1]?.channel, '');

  const emptyChMd = parse('# Title\n\n---\n\n> 시스템 안내\n\n**A** :\n대사', 'empty.md');
  assert.equal(emptyChMd.blocks[0]?.channel, '');
  assert.equal(emptyChMd.blocks[1]?.channel, '');

  const emptyChTxt = parse('Title\n=====\n\nsystem :\n안내\n\nA :\n대사', 'empty.txt');
  assert.equal(emptyChTxt.blocks[0]?.channel, '');
  assert.equal(emptyChTxt.blocks[1]?.channel, '');

  // 4) project.json 왕복
  const roundtrip = parse(JSON.stringify(htmlCcfProj), 'test.project.json');
  assert.equal(roundtrip.blocks.length, htmlCcfProj.blocks.length);
});

test('imageUrl allows safe data:image base64 and HTML export deduplicates identical avatars', async () => {
  const { imageUrl } = await import('./clipboardCharacter.ts');
  const dataUri =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal(imageUrl(dataUri), dataUri);
  assert.throws(() => imageUrl('javascript:alert(1)'));

  const proj: Project = {
    version: 1,
    title: 'Base64 Dedupe Test',
    characters: [
      {
        id: 'c1',
        name: 'A',
        color: '#888888',
        iconUrl: dataUri,
        aliases: [],
        faces: [{ name: '기본', imageUrl: dataUri }],
        defaultFace: '기본',
      },
    ],
    blocks: [
      {
        id: 'b1',
        sourceIndex: 0,
        channel: 'main',
        speaker: 'A',
        characterId: 'c1',
        iconUrl: dataUri,
        text: '첫 번째',
      },
      {
        id: 'b2',
        sourceIndex: 1,
        channel: 'main',
        speaker: 'A',
        characterId: 'c1',
        iconUrl: dataUri,
        text: '두 번째',
      },
    ],
  };

  const html = exportLog(proj, 'html');
  assert.equal(html.split(dataUri).length - 1, 1);
  assert.ok(html.includes('.avatar-image-0{background-image:url("'));
  assert.ok(
    html.includes('<span class="avatar avatar-image-0" aria-hidden="true"></span>'),
  );

  const reparsed = parse(html, 'dedupe.html');
  assert.equal(reparsed.blocks.length, 2);
  assert.ok(isImagePoolRef(reparsed.blocks[0]?.iconUrl));
  assert.equal(reparsed.blocks[0]?.iconUrl, reparsed.blocks[1]?.iconUrl);
  assert.equal(resolveImageUrl(reparsed.blocks[0]?.iconUrl, reparsed.images), dataUri);
  assert.equal(resolveImageUrl(reparsed.blocks[1]?.iconUrl, reparsed.images), dataUri);
});

test('내보내기 옵션(검색 필터, 시스템 채널 표시, Base64 인코딩) 및 4종 포맷 왕복 파싱', () => {
  const dataUri =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const extUrl = 'https://example.com/avatar.png';

  const proj = parse(
    JSON.stringify({
      title: '왕복 테스트 세션',
      messages: [
        {
          type: 'system',
          channelName: '메인',
          timestamp: '2026. 10. 20. 오후 08:00:00',
          text: '세션 시작 안내',
        },
        {
          type: 'normal',
          speaker: '몰토',
          color: '#b8342c',
          iconUrl: extUrl,
          channelName: '잡담',
          timestamp: '2026. 10. 20. 오후 08:01:00',
          text: '안녕하세요',
          diceResult: '(1B8) ＞ 8 ＞ 🎲S=8 강성공',
        },
        {
          type: 'normal',
          speaker: '몰토',
          color: '#b8342c',
          iconUrl: extUrl,
          channelName: '메인',
          timestamp: '2026. 10. 20. 오후 08:02:00',
          text: '메인 대사입니다',
        },
      ],
    }),
    'roundtrip.json',
  );

  // 1) 4개 포맷(html, txt, json, md) 모두 내보내기 후 다시 parse() 왕복 검증
  for (const fmt of ['html', 'txt', 'json', 'md'] as const) {
    const out = exportLog(proj, fmt);
    const re = parse(out, `out.${fmt}`);
    assert.equal(re.title, '왕복 테스트 세션');
    assert.equal(re.blocks.length, 3);
    assert.equal(re.blocks[0]?.sourceType, 'system');
    assert.equal(re.blocks[0]?.channel, '메인');
    assert.equal(re.blocks[0]?.text, '세션 시작 안내');
    assert.equal(re.blocks[1]?.speaker, '몰토');
    assert.equal(re.blocks[1]?.channel, '잡담');
    assert.equal(re.blocks[1]?.timestamp, '2026. 10. 20. 오후 08:01:00');
    assert.equal(re.blocks[1]?.text, '안녕하세요');
    assert.equal(re.blocks[1]?.diceResult, '(1B8) ＞ 8 ＞ 🎲S=8 강성공');
  }

  // 2) 검색 필터(query) 적용 내보내기
  const filteredMd = exportLog(proj, 'md', { query: 'in:잡담' });
  const parsedFiltered = parse(filteredMd, 'filtered.md');
  assert.equal(parsedFiltered.blocks.length, 1);
  assert.equal(parsedFiltered.blocks[0]?.channel, '잡담');

  // 3) 시스템 메시지 채널 비표시(showSystemChannel: false)
  for (const fmt of ['html', 'txt', 'json', 'md'] as const) {
    const outNoSysCh = exportLog(proj, fmt, { showSystemChannel: false });
    const reNoSysCh = parse(outNoSysCh, `nosys.${fmt}`);
    assert.equal(reNoSysCh.blocks[0]?.channel, '');
    assert.equal(reNoSysCh.blocks[1]?.channel, '잡담');
  }

  // 4) URL 이미지 Base64 인코딩(encodeBase64: true) 시 HTML CSS 및 JSON images 맵 중복 제거
  const urlMap = { [extUrl]: dataUri };
  const htmlB64 = exportLog(proj, 'html', { encodeBase64: true, urlToBase64: urlMap });
  assert.equal(htmlB64.split(dataUri).length - 1, 1);
  assert.ok(!htmlB64.includes(extUrl));
  const reHtmlB64 = parse(htmlB64, 'b64.html');
  assert.equal(resolveImageUrl(reHtmlB64.blocks[1]?.iconUrl, reHtmlB64.images), dataUri);
  assert.equal(resolveImageUrl(reHtmlB64.blocks[2]?.iconUrl, reHtmlB64.images), dataUri);

  const jsonB64 = exportLog(proj, 'json', { encodeBase64: true, urlToBase64: urlMap });
  assert.equal(jsonB64.split(dataUri).length - 1, 1);
  const parsedJsonObj = JSON.parse(jsonB64);
  assert.ok(parsedJsonObj.images && Object.keys(parsedJsonObj.images).length === 1);
  assert.equal(parsedJsonObj.messages[1].iconUrl, undefined);
  assert.ok(typeof parsedJsonObj.messages[1].iconImage === 'string');
  const reJsonB64 = parse(jsonB64, 'b64.json');
  assert.equal(resolveImageUrl(reJsonB64.blocks[1]?.iconUrl, reJsonB64.images), dataUri);
  assert.equal(resolveImageUrl(reJsonB64.blocks[2]?.iconUrl, reJsonB64.images), dataUri);
});

test('moveCharacter는 드래그 순서 변경 시 원본 불변성과 객체 참조를 유지한다', () => {
  const c1 = { id: 'c1', name: 'A', color: '#111111', iconUrl: '', faces: [] };
  const c2 = { id: 'c2', name: 'B', color: '#222222', iconUrl: '', faces: [] };
  const c3 = { id: 'c3', name: 'C', color: '#333333', iconUrl: '', faces: [] };
  const list = [c1, c2, c3];

  const forward = moveCharacter(list, 0, 2, true);
  assert.deepEqual(
    forward.map((x) => x.id),
    ['c2', 'c3', 'c1'],
  );
  assert.equal(forward[2], c1);
  assert.deepEqual(
    list.map((x) => x.id),
    ['c1', 'c2', 'c3'],
  );

  const backward = moveCharacter(list, 2, 0, false);
  assert.deepEqual(
    backward.map((x) => x.id),
    ['c3', 'c1', 'c2'],
  );

  assert.equal(moveCharacter(list, 1, 1, false), list);
  assert.equal(moveCharacter(list, 0, 1, false), list);
});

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
  normalizeSections,
  reconcileSections,
  removeScene,
  removeSection,
  setSectionCollapsed,
  syncSelectionWithCollapsedSections,
  toggleSectionCollapsed,
  updateSceneName,
  updateSectionName,
} from './scenes.ts';

test('장면(북마크): 단일 메시지 중복 방지, 구간 계산, scene: 검색 필터, 이전/다음 전환', () => {
  const blocks = [
    { id: 'm1', speaker: 'GM', text: '오프닝 1', diceResult: '' },
    { id: 'm2', speaker: 'A', text: '도입 시작', diceResult: '' },
    { id: 'm3', speaker: 'B', text: '도입 대화', diceResult: '' },
    { id: 'm4', speaker: 'GM', text: '클라이맥스 진입', diceResult: '' },
    { id: 'm5', speaker: 'A', text: '마지막 결전', diceResult: '' },
  ];

  // m4에 먼저 등록 후 m2에 등록해도 블록 순서대로 정렬됨
  const r1 = addSceneForMessage([], blocks, 'm4', '클라이맥스');
  assert.ok(r1.added);
  assert.equal(r1.existing, null);

  // 같은 메시지에 중복 등록 불가
  const dup = addSceneForMessage(r1.scenes, blocks, 'm4', '중복 장면');
  assert.equal(dup.added, null);
  assert.equal(dup.existing?.id, r1.added.id);
  assert.equal(dup.scenes.length, 1);

  const r2 = addSceneForMessage(r1.scenes, blocks, 'm2', '도입부');
  assert.ok(r2.added);
  const scenes = r2.scenes;
  assert.deepEqual(
    scenes.map((s) => s.name),
    ['도입부', '클라이맥스'],
  );

  // 구간 계산: 도입부는 m2~m3 (2개), 클라이맥스는 m4~m5 (2개)
  const ranges = computeSceneRanges(scenes, blocks);
  assert.equal(ranges.length, 2);
  assert.equal(ranges[0].count, 2);
  assert.deepEqual([...ranges[0].blockIds], ['m2', 'm3']);
  assert.equal(ranges[1].count, 2);
  assert.deepEqual([...ranges[1].blockIds], ['m4', 'm5']);

  // scene: 검색 필터 및 -scene: 제외 필터
  const predIntro = compileQuery('scene:도입', [], scenes, blocks);
  assert.deepEqual(
    blocks.filter(predIntro).map((b) => b.id),
    ['m2', 'm3'],
  );
  const predExcl = compileQuery('-scene:도입', [], scenes, blocks);
  assert.deepEqual(
    blocks.filter(predExcl).map((b) => b.id),
    ['m1', 'm4', 'm5'],
  );

  // 이전/다음 장면 전환 (Ctrl+PgUp / PgDn)
  assert.equal(findAdjacentScene(scenes, blocks, 'm1', 1)?.messageId, 'm2');
  assert.equal(findAdjacentScene(scenes, blocks, 'm2', 1)?.messageId, 'm4');
  assert.equal(findAdjacentScene(scenes, blocks, 'm5', -1)?.messageId, 'm4');
  assert.equal(findAdjacentScene(scenes, blocks, 'm4', -1)?.messageId, 'm2');

  // 이름 변경 및 삭제
  const renamed = updateSceneName(scenes, blocks, r2.added.id, '1장 도입');
  assert.equal(renamed[0].name, '1장 도입');
  const afterRemove = removeScene(renamed, blocks, r2.added.id);
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].messageId, 'm4');
});

import { blank } from './core.ts';
import {
  createImportedLogItem,
  mergeImportedLogs,
  moveImportedItem,
  parseLogTimestamp,
} from './importManager.ts';

test('불러오기 매니저: 파일 순서 이동, 이어붙이기(Append/Insert/Interleave), 경계 중복 제거, 캐릭터·표정 병합, 장면 등록, 다중 원본 보존', () => {
  const raw1 = JSON.stringify({
    title: '1부',
    messages: [
      {
        type: 'normal',
        speaker: '몰토',
        color: '#b8342c',
        iconUrl: 'https://example.com/molto-1.png',
        timestamp: '2026. 10. 20. 오후 08:00:00',
        text: '1부 첫 대사',
      },
      {
        type: 'normal',
        speaker: '몰토',
        color: '#b8342c',
        iconUrl: 'https://example.com/molto-1.png',
        timestamp: '2026. 10. 20. 오후 08:05:00',
        text: '경계 중복 대사',
      },
    ],
  });

  const raw2 = JSON.stringify({
    title: '2부',
    messages: [
      {
        type: 'normal',
        speaker: '몰토',
        color: '#b8342c',
        iconUrl: 'https://example.com/molto-1.png',
        timestamp: '2026. 10. 20. 오후 08:05:00',
        text: '경계 중복 대사',
      },
      {
        type: 'normal',
        speaker: '몰토',
        color: '#b8342c',
        iconUrl: 'https://example.com/molto-2.png',
        timestamp: '2026. 10. 20. 오후 08:10:00',
        text: '2부 새 표정 대사',
      },
    ],
  });

  const item1 = createImportedLogItem('part1.json', raw1);
  const item2 = createImportedLogItem('part2.json', raw2);

  // 파일 순서 변경
  const moved = moveImportedItem([item1, item2], 0, 1);
  assert.deepEqual(
    moved.map((i) => i.name),
    ['part2.json', 'part1.json'],
  );

  // 빈 프로젝트에 다중 파일 Append + 경계 중복 제거 + 캐릭터·표정 병합 + 파일 시작점 장면 등록
  const mergedResult = mergeImportedLogs(blank(), [item1, item2], {
    mode: 'append',
    registerScenes: true,
    mergeCharacters: true,
    skipBoundaryDuplicates: true,
  });

  assert.equal(mergedResult.skippedDuplicateCount, 1);
  assert.equal(mergedResult.addedBlockCount, 3);
  assert.equal(mergedResult.project.blocks.length, 3);
  assert.deepEqual(
    mergedResult.project.blocks.map((b) => b.text),
    ['1부 첫 대사', '경계 중복 대사', '2부 새 표정 대사'],
  );

  // 다중 원본 보존 확인
  assert.equal(mergedResult.project.original.length, 2);
  assert.equal(mergedResult.project.original[0].name, 'part1.json');
  assert.equal(mergedResult.project.original[1].name, 'part2.json');

  // 동일 캐릭터 병합 및 표정(faces) 추가 확인
  const moltoChars = mergedResult.project.characters.filter((c) => c.name === '몰토');
  assert.equal(moltoChars.length, 1);
  assert.equal(moltoChars[0].faces.length, 2);

  // 파일 시작점 장면 북마크 등록 확인
  assert.deepEqual(
    mergedResult.project.scenes.map((s) => s.name),
    ['part1', 'part2'],
  );
  assert.equal(
    mergedResult.project.scenes[0].messageId,
    mergedResult.project.blocks[0].id,
  );
  assert.equal(
    mergedResult.project.scenes[1].messageId,
    mergedResult.project.blocks[2].id,
  );

  // 장면에 삽입 (Insert) 모드 확인: part2 장면 바로 앞에 삽입
  const rawInsert = JSON.stringify({
    messages: [{ type: 'normal', speaker: 'GM', text: '중간 삽입 나레이션' }],
  });
  const insertItem = createImportedLogItem('mid.json', rawInsert);
  const part2SceneId = mergedResult.project.scenes[1].id;
  const insertedResult = mergeImportedLogs(mergedResult.project, [insertItem], {
    mode: 'insert-scene',
    targetSceneId: part2SceneId,
    registerScenes: false,
    mergeCharacters: true,
    skipBoundaryDuplicates: false,
  });
  assert.deepEqual(
    insertedResult.project.blocks.map((b) => b.text),
    ['1부 첫 대사', '경계 중복 대사', '중간 삽입 나레이션', '2부 새 표정 대사'],
  );
  assert.equal(insertedResult.project.original.length, 3);

  // 시간순 정렬 (Interleave) 모드 및 타임스탬프 미기재 메시지 순서 보존 확인
  assert.ok(
    (parseLogTimestamp('2026. 10. 20. 오후 08:03:00') ?? 0) >
    (parseLogTimestamp('2026. 10. 20. 오후 08:00:00') ?? 0),
  );
  const rawSide = JSON.stringify({
    messages: [
      {
        type: 'normal',
        speaker: '서브',
        timestamp: '2026. 10. 20. 오후 08:02:00',
        text: '8시 2분 귓속말',
      },
      {
        type: 'normal',
        speaker: '서브',
        timestamp: '',
        text: '타임스탬프 없는 연속 귓속말',
      },
    ],
  });
  const sideItem = createImportedLogItem('side.json', rawSide);
  const interleaved = mergeImportedLogs(blank(), [item1, sideItem], {
    mode: 'interleave',
    registerScenes: false,
    mergeCharacters: true,
    skipBoundaryDuplicates: false,
  });
  assert.deepEqual(
    interleaved.project.blocks.map((b) => b.text),
    ['1부 첫 대사', '8시 2분 귓속말', '타임스탬프 없는 연속 귓속말', '경계 중복 대사'],
  );
});

test('내부 이미지 풀: oversized_json 중복 제거 직렬화, 미사용 이미지 정리, IndexedDB 자동저장', async () => {
  (globalThis as any).indexedDB = createMockIndexedDB();
  const oversizedRaw = fs.readFileSync('sample_log/oversized_json.json', 'utf8');
  const oversized = parse(oversizedRaw, 'oversized_json.json');

  assert.equal(oversized.blocks.length, 7108);
  assert.ok(oversized.images && Object.keys(oversized.images).length === 50);
  assert.ok(
    oversized.blocks.every((b) => !b.iconUrl || isImagePoolRef(b.iconUrl)),
    '모든 블록의 data:image는 내부 이미지 풀 참조(img:)로 저장되어야 함',
  );

  // 기존에는 ~2.86 GB 문자열 생성으로 Invalid string length가 발생했으나 이제 정상 직렬화 가능
  const serialized = JSON.stringify(oversized);
  assert.ok(serialized.length < 20 * 1024 * 1024);

  // project.json 왕복 및 IndexedDB 대용량 자동저장/복원 확인
  const roundtrip = parse(serialized, 'oversized.project.json');
  assert.equal(roundtrip.blocks.length, 7108);
  assert.equal(Object.keys(roundtrip.images ?? {}).length, 50);
  assert.equal(await saveAutosave(oversized), true);
  const restored = await loadAutosave();
  assert.ok(restored);
  assert.equal(restored.project.blocks.length, 7108);
  await clearAutosave();

  // 참조가 모두 사라진 이미지는 normalizeProjectImagePool에서 정리됨
  const pruned = normalizeProjectImagePool({
    ...roundtrip,
    characters: roundtrip.characters?.filter((c) => c.id === SYSTEM_CHARACTER_ID),
    blocks: [],
  });
  assert.equal(pruned.images, undefined);
});

test('스타일 시스템: 합연산 필터, 속성별 계층 충돌 해결(하단 우선), 사용처 해제·복제·삭제 및 HTML 출력', () => {
  const baseProj = blank();
  const cZeta = {
    id: 'c-zeta',
    name: '제타',
    color: '#6CD4BC',
    iconUrl: 'https://example.com/zeta.png',
    faces: [],
    styleIds: ['s-char'],
  };
  const blocks = [
    {
      id: 'b1',
      characterId: 'c-zeta',
      speaker: '제타',
      text: '성공적인 공격!',
      diceResult: '1D100<=50 ＞ 12 ＞ 성공',
      channel: '메인',
      sourceType: 'normal',
    },
    {
      id: 'b2',
      characterId: null,
      speaker: '알파',
      text: '귓속말 대화',
      diceResult: '',
      channel: '잡담',
      sourceType: 'normal',
      styleIds: ['s-char'],
    },
    {
      id: 'b3',
      characterId: null,
      speaker: '베타',
      text: '일반 대사',
      diceResult: '1D100<=50 ＞ 99 ＞ 실패',
      channel: '메인',
      sourceType: 'normal',
    },
  ];

  // 카드 1 (상단): from:제타 또는 in:잡담 (합연산 OR) -> 글씨체 serif, 패널색 #112233, 인장 원형
  let card1 = createStyleCard({
    id: 's-char',
    name: '제타 & 잡담 스타일',
    filters: ['from:제타'],
    props: {
      fontFamily: 'serif',
      panelBgColor: '#112233',
      avatarShape: 'circle',
    },
  });
  card1 = addFilterToStyleCard(card1, 'in:잡담');
  assert.deepEqual(card1.filters, ['from:제타', 'in:잡담']);

  // 카드 2 (하단 - 우선도 높음): dice:성공 -> 패널색 #334455(충돌 시 하단 우선!), 주사위 글자색 #00FF88
  // 글씨체와 인장 모양은 지정하지 않았으므로 카드 1의 결과가 유지되어야 함
  const card2 = createStyleCard({
    id: 's-dice',
    name: '성공 판정 강조',
    filters: ['dice:성공'],
    props: {
      panelBgColor: '#334455',
      diceTextColor: '#00FF88',
      diceFontWeight: 'bold',
    },
  });

  const styles = defaultProjectStyles();
  styles.global.pageBgColor = '#101520';
  styles.global.messageDefaults = { fontSize: 17 };
  styles.cards = [card1, card2];

  const proj = {
    ...baseProj,
    characters: [...(baseProj.characters ?? []), cZeta],
    blocks,
    styles,
  };

  const resolve = createStyleResolver(proj.styles, proj.characters, [], proj.blocks);

  // b1(제타 + 성공 판정): 카드 1과 카드 2가 동시에 적용됨
  // - fontSize: 전역 기본값 17 유지
  // - fontFamily, avatarShape: 카드 1 유지 ('serif', 'circle')
  // - panelBgColor: 같은 속성 충돌 -> 아래쪽인 카드 2('#334455')가 우선 적용
  // - diceTextColor: 카드 2('#00FF88') 적용
  const r1 = resolve(blocks[0]);
  assert.equal(r1.fontSize, 17);
  assert.equal(r1.fontFamily, 'serif');
  assert.equal(r1.avatarShape, 'circle');
  assert.equal(r1.panelBgColor, '#334455');
  assert.equal(r1.diceTextColor, '#00FF88');

  // b2(잡담 채널): 카드 1의 두 번째 필터('in:잡담') 합연산으로 카드 1 적용
  const r2 = resolve(blocks[1]);
  assert.equal(r2.panelBgColor, '#112233');
  assert.equal(r2.diceTextColor, undefined);

  // 드래그 순서 변경: 카드 1을 카드 2 아래로 이동하면 카드 1의 panelBgColor('#112233')가 우선함
  const movedCards = moveStyleCard(styles.cards, 0, 1, true);
  assert.deepEqual(
    movedCards.map((c) => c.id),
    ['s-dice', 's-char'],
  );
  const resolveAfterMove = createStyleResolver(
    { ...styles, cards: movedCards },
    proj.characters,
    [],
    proj.blocks,
  );
  assert.equal(resolveAfterMove(blocks[0]).panelBgColor, '#112233');

  // 스타일 카드 복제 검증
  const duplicated = duplicateStyleCard(styles, 's-char');
  assert.equal(duplicated.cards.length, 3);
  assert.notEqual(duplicated.cards[1].id, 's-char');
  assert.deepEqual(duplicated.cards[1].filters, ['from:제타', 'in:잡담']);

  // 사용처(필터·캐릭터·메시지) 조회 및 개별 해제(X 버튼)
  const usages = collectStyleCardUsages(card1, proj);
  assert.equal(usages.length, 4); // 필터 2개 + 캐릭터 1개 + 메시지 1개
  const afterUnlinkFilter = unlinkStyleUsageFromProject(proj, 's-char', usages[0]);
  assert.deepEqual(afterUnlinkFilter.styles?.cards[0].filters, ['in:잡담']);

  // 스타일 삭제 시 연결된 필터·캐릭터·메시지 참조가 모두 해제됨
  const afterDelete = removeStyleCardFromProject(proj, 's-char');
  assert.equal(afterDelete.styles?.cards.length, 1);
  assert.equal(
    afterDelete.characters?.find((c) => c.id === 'c-zeta')?.styleIds,
    undefined,
  );
  assert.equal(afterDelete.blocks.find((b) => b.id === 'b2')?.styleIds, undefined);

  // 프로젝트 JSON 왕복 및 HTML 내보내기 스타일 반영 확인
  const roundtripProj = parse(JSON.stringify(proj), 'styled.project.json');
  assert.equal(roundtripProj.styles?.cards.length, 2);
  const exportedHtml = exportLog(roundtripProj, 'html');
  assert.ok(exportedHtml.includes('background:#101520'));
  assert.ok(exportedHtml.includes('background-color:#334455'));
  assert.ok(exportedHtml.includes('color:#00FF88'));
});

test('스타일 확장: 전역 시스템 메시지 스타일, 아바타 사용 안함(avatarHidden) 및 HTML 내보내기', () => {
  const baseProj = blank();
  const cAlpha = {
    id: 'c-alpha',
    name: '알파',
    color: '#6CD4BC',
    iconUrl: 'https://example.com/alpha.png',
    faces: [],
  };
  const blocks = [
    {
      id: 'n1',
      characterId: 'c-alpha',
      speaker: '알파',
      text: '일반 대사',
      diceResult: '',
      channel: '메인',
      sourceType: 'normal',
    },
    {
      id: 'n2',
      characterId: 'c-alpha',
      speaker: '알파',
      text: '나레이션 대사',
      diceResult: '',
      channel: '나레이션',
      sourceType: 'normal',
    },
    {
      id: 's1',
      characterId: 'builtin:system',
      text: '시스템 안내',
      diceResult: '',
      channel: '메인',
      sourceType: 'system',
    },
  ];

  const styles = defaultProjectStyles();
  styles.global.messageDefaults = { textColor: '#EEEEEE', panelBgColor: '#1A1A1A' };
  styles.global.systemDefaults = {
    textColor: '#AABBCC',
    fontStyle: 'italic',
    panelBgColor: '#222630',
  };
  styles.cards = [
    createStyleCard({
      id: 'card-narration',
      name: '나레이션(아바타 숨김)',
      filters: ['in:나레이션'],
      props: { avatarHidden: true },
    }),
  ];

  const proj = {
    ...baseProj,
    characters: [...(baseProj.characters ?? []), cAlpha],
    blocks,
    styles,
  };

  const resolve = createStyleResolver(proj.styles, proj.characters, [], proj.blocks);
  // 시스템 메시지는 전역 일반 패널색(#1A1A1A)이나 일반 대사색을 덮어쓰지 않고 systemDefaults를 따름
  const sysStyle = resolve(blocks[2]);
  assert.equal(sysStyle.textColor, '#AABBCC');
  assert.equal(sysStyle.fontStyle, 'italic');
  assert.equal(sysStyle.panelBgColor, '#222630');

  // 아바타 숨김 카드 매칭 확인
  assert.equal(resolve(blocks[0]).avatarHidden, undefined);
  assert.equal(resolve(blocks[1]).avatarHidden, true);

  // HTML 내보내기에서 no-avatar 클래스 및 아바타 생략 + 시스템 스타일 확인
  const html = exportLog(proj, 'html');
  assert.ok(html.includes('<article class="message" data-channel="main"'));
  assert.ok(html.includes('<article class="message no-avatar" data-channel="나레이션"'));
  assert.ok(html.includes('color:#AABBCC'));
  assert.ok(html.includes('background-color:#222630'));

  // 저장·재열기 시 systemDefaults와 avatarHidden 보존 확인
  const roundtrip = parse(JSON.stringify(proj), 'extended-styles.project.json');
  assert.equal(roundtrip.styles?.global.systemDefaults.textColor, '#AABBCC');
  assert.equal(roundtrip.styles?.global.systemDefaults.fontStyle, 'italic');
  assert.equal(roundtrip.styles?.cards[0].props.avatarHidden, true);
});

test('스타일 확장 2: 화자 색 테두리, 점선 테두리, 아바타 배경색, 정렬, 패딩 및 메시지 간격', () => {
  const styled = buildMessageStyleObjects(
    {
      panelShape: 'rounded',
      panelBorderStyle: 'box',
      panelBorderLineStyle: 'dashed',
      panelBorderColor: 'speaker',
      panelPaddingY: 10,
      panelPaddingX: 18,
      avatarSize: 56,
      avatarBgColor: '#1D2530',
      avatarBorderLineStyle: 'dotted',
      avatarBorderColor: 'speaker',
      avatarBorderWidth: 2,
      textAlign: 'center',
      diceBorderStyle: 'left-accent',
      diceBorderLineStyle: 'dashed',
      diceBorderColor: 'speaker',
      diceAlign: 'right',
    },
    '#262626',
    '#B8342C',
  );

  assert.equal(styled.panelStyle.border, '1px dashed #B8342C');
  assert.equal(styled.panelStyle.borderRadius, '6px');
  assert.equal(styled.panelStyle.padding, '10px 18px');
  assert.equal(
    buildMessageStyleObjects({ panelShape: 'rounded', panelRadius: 12 }).panelStyle.borderRadius,
    '12px',
  );
  assert.equal(
    buildMessageStyleObjects({ panelShape: 'square' }).panelStyle.borderRadius,
    '0px',
  );
  assert.equal(styled.panelStyle.gridTemplateColumns, '56px minmax(0, 1fr)');
  assert.equal(styled.avatarStyle.width, '56px');
  assert.equal(styled.avatarStyle.height, '56px');
  assert.equal(styled.avatarStyle.backgroundColor, '#1D2530');
  assert.equal(styled.avatarStyle.border, '2px dotted #B8342C');
  assert.equal(styled.textStyle.textAlign, 'center');
  assert.equal(styled.diceStyle.borderLeft, '2px dashed #B8342C');
  assert.equal(styled.diceStyle.textAlign, 'right');
  assert.equal(styled.diceStyle.display, 'block');

  const noBorderStyled = buildMessageStyleObjects(
    {
      panelBorderColor: 'none',
      avatarBorderColor: 'none',
      diceBorderColor: 'none',
    },
    '#262626',
    '#B8342C',
  );
  assert.equal(noBorderStyled.panelStyle.border, 'none');
  assert.equal(noBorderStyled.avatarStyle.border, 'none');
  assert.equal(noBorderStyled.diceStyle.border, 'none');

  const baseProj = blank();
  const styles = defaultProjectStyles();
  styles.global.messageGap = 8;
  styles.global.messageDefaults = {
    panelPaddingY: 9,
    panelPaddingX: 12,
    avatarBgColor: '#1D2530',
    panelBorderLineStyle: 'dashed',
    panelBorderColor: 'speaker',
    textAlign: 'center',
  };
  const proj = {
    ...baseProj,
    blocks: [
      {
        id: 'b1',
        characterId: null,
        speaker: '레드',
        color: '#B8342C',
        text: '가운데 정렬 대사',
        diceResult: '',
        channel: '메인',
        sourceType: 'normal',
      },
    ],
    styles,
  };

  const html = exportLog(proj, 'html');
  assert.ok(html.includes('gap:8px'));
  assert.ok(html.includes('padding:9px 12px'));
  assert.ok(html.includes('border-bottom:1px dashed #B8342C'));
  assert.ok(html.includes('text-align:center'));

  const reloaded = parse(JSON.stringify(proj), 'gap-padding.project.json');
  assert.equal(reloaded.styles?.global.messageGap, 8);
  assert.equal(reloaded.styles?.global.messageDefaults.panelPaddingY, 9);
  assert.equal(reloaded.styles?.global.messageDefaults.avatarBgColor, '#1D2530');
  assert.equal(reloaded.styles?.global.messageDefaults.panelBorderColor, 'speaker');
});

test('공통 팔레트는 10열 4줄이고 최근 색상은 중복과 잘못된 값을 제외한 8개다', () => {
  assert.equal(palette.length, 40);
  assert.equal(new Set(palette).size, 40);
  for (const hex of palette) assert.match(hex, /^#[0-9A-F]{6}$/);
  for (const index of [9, 19, 29, 39]) assert.equal(new Set(hexToRgb(palette[index])).size, 1);
  assert.deepEqual(recentColors(null), []);
  assert.deepEqual(recentColors(['#abcdef', 1, '', 'red', '#ABCDEF', '#bad', ...palette]),
    ['#ABCDEF', ...palette.slice(0, 7)]);
});

test('HSV와 RGB는 무채색, 색상환 경계와 팔레트의 원래 HEX 값을 보존한다', () => {
  for (const hex of [...palette, '#0000FF', '#FFFF00', '#FF00FF', '#00FF00', '#00FFFF', '#010203']) {
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
    assert.equal(rgbToHex(hexToRgb(hex)), hex);
  }
  assert.equal(hexToHsv('#888888', 221).h, 221);
  assert.equal(hsvToHex({ h: 360, s: 100, v: 100 }), '#FF0000');
  assert.equal(hsvToHex({ h: 120, s: 50, v: 80 }), '#66CC66');
});

test('컬러 입력 유틸: # 자동 제거(직접 입력·붙여넣기), 저장값 변환, 대비 글자색 계산', () => {
  // # 직접 입력 및 클립보드 붙여넣기 시 #·공백 자동 제거, 대문자 변환 및 6자리 유지
  assert.equal(normalizeColorCodeInput('#123456'), '123456');
  assert.equal(normalizeColorCodeInput(' #aBcDeF '), 'ABCDEF');
  assert.equal(normalizeColorCodeInput('12#3456'), '123456');
  assert.equal(normalizeColorCodeInput('###'), '');
  assert.equal(normalizeColorCodeInput('#12345678'), '123456');
  assert.equal(normalizeColorCodeInput('abcdef'), 'ABCDEF');

  // 표시용/저장용 변환 (모두 대문자)
  assert.equal(formatColorCodeForInput('#6cd4bc'), '6CD4BC');
  assert.equal(formatColorCodeForInput(''), '');
  assert.equal(toStoredColorValue('#ff00aa'), '#FF00AA');
  assert.equal(toStoredColorValue('ff00aa'), '#FF00AA');
  assert.equal(toStoredColorValue('#'), '');

  // 피커 색상 폴백 (유효하면 대문자 반환)
  assert.equal(resolvePickerColor('#123abc'), '#123ABC');
  assert.equal(resolvePickerColor('#123'), '#888888');
  assert.equal(resolvePickerColor(''), '#888888');

  // 배경색 명도에 따른 # 글자색(흰색/검은색) 결정
  assert.equal(getContrastTextColor('#000000'), '#ffffff');
  assert.equal(getContrastTextColor('#161c24'), '#ffffff');
  assert.equal(getContrastTextColor('#0000ff'), '#ffffff');
  assert.equal(getContrastTextColor('#ffffff'), '#000000');
  assert.equal(getContrastTextColor('#6cd4bc'), '#000000');
  assert.equal(getContrastTextColor('#ffff00'), '#000000');
  assert.equal(getContrastTextColor('#888888'), '#000000');
});

test('개별 메시지 스타일 요약 칩/전체 해제, 일괄 스타일 편집, style: 검색 필터', () => {
  const styles = defaultProjectStyles();
  const sEmp = createStyleCard({ id: 's-emp', name: '강조 연출', props: { panelBgColor: '#223344' } });
  const sDice = createStyleCard({
    id: 's-dice',
    name: '치명타',
    filters: ['dice:크리티컬'],
    props: { textColor: '#FFDD55' },
  });
  // 순환 참조 방지 검증용 상호 참조 필터
  const sLoopA = createStyleCard({
    id: 's-loop-a',
    name: '순환 A',
    filters: ['style:"순환 B"'],
  });
  const sLoopB = createStyleCard({
    id: 's-loop-b',
    name: '순환 B',
    filters: ['style:"순환 A"'],
  });
  styles.cards = [sEmp, sDice, sLoopA, sLoopB];

  const cAlpha = {
    id: 'c-alpha',
    name: '알파',
    color: '#6CD4BC',
    iconUrl: '',
    faces: [],
    styleIds: ['s-emp'],
  };

  const b1 = {
    id: 'b1',
    characterId: null,
    speaker: '베타',
    text: '직접 강조 1',
    diceResult: '',
    channel: '메인',
    sourceType: 'normal',
    styleIds: ['s-emp', 's-dice'],
  };
  const b2 = {
    id: 'b2',
    characterId: null,
    speaker: '베타',
    text: '직접 강조 2',
    diceResult: '',
    channel: '메인',
    sourceType: 'normal',
    styleIds: ['s-emp'],
  };
  const b3 = {
    id: 'b3',
    characterId: 'c-alpha',
    speaker: '알파',
    text: '캐릭터 스타일 메시지',
    diceResult: '1D100<=50 크리티컬',
    channel: '메인',
    sourceType: 'normal',
  };
  const b4 = {
    id: 'b4',
    characterId: null,
    speaker: '감마',
    text: '스타일 없는 메시지',
    diceResult: '',
    channel: '메인',
    sourceType: 'normal',
  };

  const proj = {
    ...blank(),
    characters: [cAlpha],
    blocks: [b1, b2, b3, b4],
    styles,
  };

  // 1) 개별 메시지 N건 단일 요약 칩 및 X 버튼 전체 해제
  const usages = collectStyleCardUsages(sEmp, proj);
  const msgSummary = usages.find((u) => u.kind === 'messages');
  assert.ok(msgSummary && msgSummary.kind === 'messages');
  assert.equal(msgSummary.count, 2);
  assert.equal(msgSummary.label, '개별 메시지 2건');

  const afterUnlinkMsgs = unlinkStyleUsageFromProject(proj, 's-emp', msgSummary);
  assert.deepEqual(afterUnlinkMsgs.blocks.find((x) => x.id === 'b1')?.styleIds, [
    's-dice',
  ]);
  assert.equal(afterUnlinkMsgs.blocks.find((x) => x.id === 'b2')?.styleIds, undefined);
  // 캐릭터 연결은 유지
  assert.deepEqual(afterUnlinkMsgs.characters?.[0].styleIds, ['s-emp']);

  // 2) 일괄 편집 3상태 체크박스 (all / mixed / none) 및 단일 커밋 적용
  const targetBlocks = [b1, b2];
  assert.equal(getBulkStyleCheckboxState('s-emp', targetBlocks), 'checked');
  assert.equal(getBulkStyleCheckboxState('s-dice', targetBlocks), 'mixed');

  // mixed -> add (전체 적용) -> remove (전체 해제) -> mixed (유지)
  let ops = toggleBulkStyleOp('s-dice', targetBlocks, undefined);
  assert.equal(getBulkStyleCheckboxState('s-dice', targetBlocks, ops), 'checked');
  ops = toggleBulkStyleOp('s-dice', targetBlocks, ops);
  assert.equal(getBulkStyleCheckboxState('s-dice', targetBlocks, ops), 'unchecked');
  ops = toggleBulkStyleOp('s-dice', targetBlocks, ops);
  assert.equal(ops, undefined);
  assert.equal(getBulkStyleCheckboxState('s-dice', targetBlocks, ops), 'mixed');

  const bulk = createBulkEditState('b1', new Set(['b1', 'b2']), b1);
  bulk.styleOps = { 's-dice': 'add', 's-emp': 'remove' };
  const afterBulk = applyBulkEditToProject(proj, bulk);
  assert.deepEqual(afterBulk.blocks.find((x) => x.id === 'b1')?.styleIds, ['s-dice']);
  assert.deepEqual(afterBulk.blocks.find((x) => x.id === 'b2')?.styleIds, ['s-dice']);

  // 3) style: / -style: / style:none 검색 필터 및 칩 포맷팅
  const parsed = parseQueryToChipsAndText('style:"강조 연출" -style:치명타');
  assert.equal(parsed.chips.length, 2);
  assert.equal(parsed.chips[0].key, 'style');
  assert.equal(formatChipDisplay(parsed.chips[0]).label, '강조 연출');
  assert.equal(formatChipDisplay(parsed.chips[1]).icon, '-🎨');

  const byEmp = compileQuery('style:"강조 연출"', [cAlpha], [], proj.blocks, styles.cards);
  assert.deepEqual(
    proj.blocks.filter(byEmp).map((x) => x.id),
    ['b1', 'b2', 'b3'],
  );

  const byDice = compileQuery('style:치명타', [cAlpha], [], proj.blocks, styles.cards);
  assert.deepEqual(
    proj.blocks.filter(byDice).map((x) => x.id),
    ['b1', 'b3'],
  );

  const exclDice = compileQuery('-style:치명타', [cAlpha], [], proj.blocks, styles.cards);
  assert.deepEqual(
    proj.blocks.filter(exclDice).map((x) => x.id),
    ['b2', 'b4'],
  );

  const noStyle = compileQuery('style:none', [cAlpha], [], proj.blocks, styles.cards);
  assert.deepEqual(
    proj.blocks.filter(noStyle).map((x) => x.id),
    ['b4'],
  );

  // 순환 스타일 참조 시 무한 재귀 없이 false 반환
  const loopPred = compileQuery('style:"순환 A"', [cAlpha], [], proj.blocks, styles.cards);
  assert.deepEqual(proj.blocks.filter(loopPred), []);
});

import { binarySearchFirst, binarySearchLast } from './useVirtualScroll.ts';
test('가상 스크롤 이진 탐색 및 가시 범위 계산', () => {
  // 5개 아이템 각각 높이 100px: [0, 100, 200, 300, 400, 500]
  const positions = new Float64Array([0, 100, 200, 300, 400, 500]);
  const count = 5;

  // 1) 스크롤 맨 위 (scrollTop=0, viewport=250): 아이템 0, 1, 2가 뷰포트 내에 포함
  assert.equal(binarySearchFirst(positions, 0, count), 0);
  assert.equal(binarySearchLast(positions, 250, count), 2);

  // 2) 스크롤 중간 (scrollTop=150, viewport=200, bottom=350): 아이템 1(100~200), 2(200~300), 3(300~400)
  assert.equal(binarySearchFirst(positions, 150, count), 1);
  assert.equal(binarySearchLast(positions, 350, count), 3);

  // 3) 스크롤 끝 (scrollTop=450, viewport=200, bottom=650): 아이템 4(400~500)
  assert.equal(binarySearchFirst(positions, 450, count), 4);
  assert.equal(binarySearchLast(positions, 650, count), 4);

  // 4) 빈 배열 (count=0)
  assert.equal(binarySearchFirst(new Float64Array([0]), 100, 0), 0);
  assert.equal(binarySearchLast(new Float64Array([0]), 100, 0), 0);
});

test('화자 글씨 크기(speakerFontSize) 정규화 및 HTML 내보내기', () => {
  const norm = normalizeMessageStyleProps({ speakerFontSize: 18.4 });
  assert.equal(norm.speakerFontSize, 18);
  assert.equal(normalizeMessageStyleProps({ speakerFontSize: 5 }).speakerFontSize, undefined);

  const built = buildMessageStyleObjects({ speakerFontSize: 20 });
  assert.equal(built.speakerFontSize, 20);

  const baseStyles = defaultProjectStyles();
  const proj = {
    format: 'log-studio' as const,
    version: 1 as const,
    title: '화자 크기 테스트',
    original: [],
    characters: [{ id: 'c1', name: '라르코', color: '#6CD4BC' }],
    blocks: [{ id: 'b1', sourceType: 'chat' as const, characterId: 'c1', speaker: '라르코', text: '안녕' }],
    display: { ...defaultDisplay },
    styles: {
      ...baseStyles,
      global: {
        ...baseStyles.global,
        messageDefaults: { ...baseStyles.global.messageDefaults, speakerFontSize: 22 },
      },
    },
  };
  const html = exportLog(proj, 'html');
  assert.ok(html.includes('font-size:22px'));
});

test('마름모(diamond) 인장: 틀 45도 회전(70.71%) 및 내부 역회전(141.42%), HTML 내보내기 및 왕복 파싱', () => {
  const diamondStyled = buildMessageStyleObjects({
    avatarShape: 'diamond',
    avatarSize: 40,
    avatarBorderWidth: 2,
    avatarBorderColor: '#FF0000',
    avatarBgColor: '#112233',
  });
  assert.equal(diamondStyled.avatarShape, 'diamond');
  assert.equal(diamondStyled.avatarFrameStyle.width, '70.7107%');
  assert.equal(diamondStyled.avatarFrameStyle.height, '70.7107%');
  assert.equal(diamondStyled.avatarFrameStyle.transform, 'rotate(45deg)');
  assert.equal(diamondStyled.avatarFrameStyle.border, '2px solid #FF0000');
  assert.equal(diamondStyled.avatarFrameStyle.backgroundColor, '#112233');
  assert.equal(diamondStyled.avatarInnerStyle.width, '141.4214%');
  assert.equal(diamondStyled.avatarInnerStyle.height, '141.4214%');
  assert.equal(diamondStyled.avatarInnerStyle.transform, 'rotate(-45deg)');

  const circleStyled = buildMessageStyleObjects({
    avatarShape: 'circle',
    avatarSize: 40,
  });
  assert.equal(circleStyled.avatarShape, 'circle');
  assert.equal(circleStyled.avatarFrameStyle.width, '100%');
  assert.equal(circleStyled.avatarFrameStyle.borderRadius, '50%');
  assert.equal(circleStyled.avatarInnerStyle.width, '100%');

  const baseStyles = defaultProjectStyles();
  const proj = {
    format: 'log-studio' as const,
    version: 1 as const,
    title: '마름모 인장 테스트',
    original: [],
    characters: [{ id: 'c1', name: '알파', color: '#6CD4BC', iconUrl: 'https://example.com/alpha.png' }],
    blocks: [{
      id: 'b1',
      sourceType: 'normal' as const,
      characterId: 'c1',
      speaker: '알파',
      text: '마름모 인장 테스트 대사',
      iconUrl: 'https://example.com/alpha.png',
    }],
    display: { ...defaultDisplay },
    styles: {
      ...baseStyles,
      global: {
        ...baseStyles.global,
        messageDefaults: {
          ...baseStyles.global.messageDefaults,
          avatarShape: 'diamond' as const,
          avatarBorderWidth: 2,
          avatarBorderColor: '#FF0000',
        },
      },
    },
  };
  const html = exportLog(proj, 'html');
  assert.ok(html.includes('class="avatar is-diamond"'));
  assert.ok(html.includes('class="avatar-frame is-diamond"'));
  assert.ok(html.includes('class="avatar-inner avatar-image-0"'));
  assert.ok(html.includes('.avatar.is-diamond'));

  const reparsed = parse(html, 'diamond.html');
  assert.equal(reparsed.blocks.length, 1);
  assert.equal(resolveImageUrl(reparsed.blocks[0]?.iconUrl, reparsed.images), 'https://example.com/alpha.png');
});

test('메시지 라인 번호(Ctrl+G) 파싱 및 유효성 검증', () => {
  const parseLineNumber = (input: string, total: number) => {
    const raw = input.trim().replace(/^[#:]/, '');
    if (!raw) return null;
    const n = parseInt(raw, 10);
    return !isNaN(n) && n >= 1 && n <= total ? n : null;
  };

  assert.equal(parseLineNumber('333', 500), 333);
  assert.equal(parseLineNumber('#333', 500), 333);
  assert.equal(parseLineNumber(':333', 500), 333);
  assert.equal(parseLineNumber(' #42 ', 500), 42);
  assert.equal(parseLineNumber('0', 500), null);
  assert.equal(parseLineNumber('501', 500), null);
  assert.equal(parseLineNumber('-5', 500), null);
  assert.equal(parseLineNumber('abc', 500), null);
  assert.equal(parseLineNumber('', 500), null);
});

test('스크롤바 오버레이 연속 인덱스 구간 병합(collapseToRanges)', () => {
  assert.deepEqual(collapseToRanges([]), []);
  assert.deepEqual(collapseToRanges([0]), [{ start: 0, end: 0 }]);
  assert.deepEqual(collapseToRanges([0, 1, 2, 5, 8, 9, 10]), [
    { start: 0, end: 2 },
    { start: 5, end: 5 },
    { start: 8, end: 10 },
  ]);
  assert.deepEqual(collapseToRanges([3, 4, 5, 6]), [{ start: 3, end: 6 }]);

  // 단일 불연속 인덱스들
  assert.deepEqual(collapseToRanges([1, 3, 5, 7]), [
    { start: 1, end: 1 },
    { start: 3, end: 3 },
    { start: 5, end: 5 },
    { start: 7, end: 7 },
  ]);

  // 시각적 겹침(픽셀 거리 기반) 병합: 5000개 메시지, 트랙 높이 500px (1개당 0.1px), 최소 마커 2px
  // 인덱스 100(10.0px) ~ 115(11.5px)은 2px 이내이므로 하나로 병합되고, 125(12.5px)는 분리됨
  assert.deepEqual(
    collapseToRanges([100, 110, 115, 125], {
      totalCount: 5000,
      trackHeightPx: 500,
      minMarkerPx: 2,
    }),
    [
      { start: 100, end: 115 },
      { start: 125, end: 125 },
    ],
  );

  // 스크롤바 썸 높이 추정 및 가동 범위 보정 테스트
  assert.equal(computeThumbHeight(500, 500, 500), 0); // 스크롤 불필요
  assert.equal(computeThumbHeight(500, 2500, 500), 100); // 500/2500 * 500 = 100px
  assert.equal(computeThumbHeight(500, 50000, 500, 30), 30); // 최소 30px 보장

  // 트랙 500px, 썸 100px일 때: offset = 50px(10%), travel = 400px(80%)
  const firstBounds = getMarkerBoundsPercent(0, 0, 100, 500, 100);
  assert.equal(firstBounds.topPercent, 10); // 50 / 500 = 10%
  const midBounds = getMarkerBoundsPercent(50, 50, 100, 500, 100);
  assert.equal(midBounds.topPercent, 50); // 50 + 0.5*400 = 250 -> 50%
  const endBounds = getMarkerBoundsPercent(99, 99, 100, 500, 100);
  // 50 + 0.99*400 = 446 -> 89.2% (썸 중심 범위 내)
  assert.ok(Math.abs(endBounds.topPercent - 89.2) < 0.01);

  // 썸 가동 범위(400px) 내 시각적 겹침 병합 테스트
  assert.deepEqual(
    collapseToRanges([0, 1, 2, 10], {
      totalCount: 1000,
      trackHeightPx: 500,
      thumbHeightPx: 100, // travel = 400px -> 1개당 0.4px
      minMarkerPx: 2,
    }),
    [
      { start: 0, end: 2 }, // 0~2는 연속이고 2의 end=1.2px, min=2px. 10의 top=4px > 2px이므로 분리
      { start: 10, end: 10 },
    ],
  );

  // 픽셀 누적 높이 기반 마커 좌표 및 뷰포트 썸 정합성 검증
  // 불균일한 높이: [50, 350, 100, 500] -> 총 아이템 1000 + 패딩 38 = 1038px
  const positions = new Float64Array([0, 50, 400, 500, 1000]);
  const contentHeight = 1038;
  const b1 = getPositionMarkerBoundsPercent(1, 1, positions, contentHeight, 14);
  assert.ok(Math.abs(b1.topPercent - (64 / 1038) * 100) < 0.001);
  assert.ok(Math.abs(b1.heightPercent - (350 / 1038) * 100) < 0.001);

  assert.deepEqual(
    collapsePositionRanges([0, 1, 3], positions, {
      contentHeightPx: 10000,
      topPaddingPx: 14,
      trackHeightPx: 100,
      minMarkerPx: 2,
    }),
    [
      { start: 0, end: 1 }, // 0 top=0.14px, bottom=max(2.14, 0.64)=2.14px; 1 top=0.64px <= 2.14px -> 병합
      { start: 3, end: 3 }, // 3 top=5.14px > 4.14px -> 분리
    ],
  );

  // 뷰포트 썸 내부에 현재 화면에 보이는 아이템 마커가 항상 포함되는지 확인
  const longContentHeight = 20000;
  const longPositions = new Float64Array([0, 5000, 10000, 10200, 15000, 20000]);
  const viewportH = 500;
  const trackH = 500;
  const scrollTop = 9950; // 인덱스 2(10000~10200)가 화면 중앙에 보임
  const thumb = computeViewportThumbLayout(scrollTop, viewportH, longContentHeight, trackH, 18);
  assert.equal(thumb.visible, true);
  assert.equal(thumb.heightPx, 18);
  const visBounds = getPositionMarkerBoundsPercent(2, 2, longPositions, longContentHeight, 0);
  const visTopPx = (visBounds.topPercent / 100) * trackH;
  const visBottomPx = visTopPx + (visBounds.heightPercent / 100) * trackH;
  assert.ok(visTopPx >= thumb.topPx);
  assert.ok(visBottomPx <= thumb.topPx + thumb.heightPx);

  // 블록 높이 초기 추정치 (긴 텍스트/이미지/구분선은 기본치보다 크게 추정)
  const shortMsgHeight = estimateBlockHeight({
    id: 'h1',
    speaker: 'A',
    text: '짧은 대사',
    diceResult: '',
  });
  const longMsgHeight = estimateBlockHeight({
    id: 'h2',
    speaker: 'A',
    text: '줄1\n줄2\n줄3\n줄4\n줄5',
    diceResult: '성공',
  });
  const tallSpacerHeight = estimateBlockHeight({
    id: 'h3',
    speaker: '',
    text: '',
    diceResult: '',
    nodeType: 'divider',
    nodeData: { dividerStyle: 'none', spacerHeight: 300, spacerUnit: 'px' },
  });
  assert.ok(longMsgHeight > shortMsgHeight);
  assert.ok(tallSpacerHeight >= 300);
});

test('설정 탭 신규 옵션: 병합 구분자, 미사용 이미지 통계·정리, 스타일 프리셋 왕복 및 원본 제외 저장', () => {
  // 1) 연속 병합 줄바꿈 형식
  assert.equal(resolveMergeSeparator('newline'), '\n');
  assert.equal(resolveMergeSeparator('doubleNewline'), '\n\n');
  assert.equal(resolveMergeSeparator('space'), ' ');

  const sampleProj = parse(
    JSON.stringify({
      messages: [
        { speaker: 'A', text: '첫 번째' },
        { speaker: 'A', text: '두 번째' },
      ],
    }),
    'merge.json',
  );
  const mergedDouble = mergeConsecutive(
    sampleProj.blocks,
    undefined,
    resolveMergeSeparator('doubleNewline'),
  );
  assert.equal(mergedDouble.length, 1);
  assert.equal(mergedDouble[0]?.text, '첫 번째\n\n두 번째');

  const mergedSpace = mergeConsecutive(
    sampleProj.blocks,
    undefined,
    resolveMergeSeparator('space'),
  );
  assert.equal(mergedSpace[0]?.text, '첫 번째 두 번째');

  // 2) internProjectImages는 미사용 이미지를 유지해 수동 정리 통계 감지 가능
  const dataUri1 = 'data:image/png;base64,AAAA1111';
  const dataUri2 = 'data:image/png;base64,BBBB2222';
  const withTwoImages = internProjectImages({
    ...sampleProj,
    blocks: [
      { ...sampleProj.blocks[0]!, iconUrl: dataUri1 },
      { ...sampleProj.blocks[1]!, iconUrl: dataUri2 },
    ],
  });
  assert.equal(getUnusedImageStats(withTwoImages).unusedCount, 0);

  // 두 번째 블록 아이콘 제거 후 internProjectImages를 돌리면 미참조 1개가 남아있음
  const afterRemoveIcon = internProjectImages({
    ...withTwoImages,
    blocks: [withTwoImages.blocks[0]!, { ...withTwoImages.blocks[1]!, iconUrl: '' }],
  });
  const stats = getUnusedImageStats(afterRemoveIcon);
  assert.equal(stats.totalCount, 2);
  assert.equal(stats.unusedCount, 1);
  assert.equal(stats.unusedBytes, dataUri2.length);

  // 수동 정리(normalizeProjectImagePool) 실행 시 미참조 이미지 제거됨
  const cleaned = normalizeProjectImagePool(afterRemoveIcon);
  assert.equal(getUnusedImageStats(cleaned).totalCount, 1);
  assert.equal(getUnusedImageStats(cleaned).unusedCount, 0);

  // 3) 스타일 카드 설정 내보내기 / 불러오기 왕복
  const baseStyles = defaultProjectStyles();
  baseStyles.global.pageBgColor = '#123456';
  const card = createStyleCard({ name: '강조 카드', filters: ['speaker:A'] }, 1);
  card.props.textColor = '#ABCDEF';
  baseStyles.cards.push(card);

  const presetJson = exportStylesConfig(baseStyles);
  const imported = parseStylesConfig(presetJson);
  assert.equal(imported.global.pageBgColor, '#123456');
  assert.equal(imported.cards.length, 1);
  assert.equal(imported.cards[0]?.name, '강조 카드');
  assert.equal(imported.cards[0]?.props.textColor, '#ABCDEF');

  assert.throws(() => parseStylesConfig('{invalid-json'), /JSON/);
  assert.throws(() => parseStylesConfig('{"foo":"bar"}'), /유효한 스타일/);

  // 4) display 신규 설정 및 원본 제외 저장 호환성
  const noOriginalProj = {
    ...sampleProj,
    original: [],
    display: {
      showChannel: true,
      showTimestamp: true,
      timestampFormat: 'original',
      mergeSeparator: 'doubleNewline' as const,
      mergeDifferentFaces: true,
      autoWrapQuotes: false,
      maxUndoSteps: 50,
      showScrollbarOverlay: false,
      preserveOriginals: false,
    },
  };
  const roundtrip = parse(JSON.stringify(noOriginalProj), 'stripped.project.json');
  assert.equal(roundtrip.original.length, 0);
  assert.equal(roundtrip.display?.mergeSeparator, 'doubleNewline');
  assert.equal(roundtrip.display?.mergeDifferentFaces, true);
  assert.equal(roundtrip.display?.autoWrapQuotes, false);
  assert.equal(roundtrip.display?.maxUndoSteps, 50);
  assert.equal(roundtrip.display?.showScrollbarOverlay, false);
  assert.equal(roundtrip.display?.preserveOriginals, false);
});

test('빠른 캐릭터 전환 슬롯: 저장·불러오기·해제 및 project.json/이미지풀 보존', () => {
  // 1) 단축키 숫자 인식
  assert.equal(getQuickSlotNumber({ key: '1', code: 'Digit1' }), 1);
  assert.equal(getQuickSlotNumber({ key: '9', code: 'Digit9' }), 9);
  assert.equal(getQuickSlotNumber({ key: '!', code: 'Digit1' }), 1);
  assert.equal(getQuickSlotNumber({ key: '0', code: 'Digit0' }), null);
  assert.equal(getQuickSlotNumber({ key: 'a', code: 'KeyA' }), null);

  // 2) 블록에서 슬롯 생성 (채널 미포함) & 슬롯 등록/해제
  const base = parse(
    JSON.stringify({
      messages: [
        { speaker: '아린', channelName: '잡담', iconUrl: 'https://example.com/a.png', text: '안녕' },
        { speaker: '사용자지정', channelName: '메인', iconUrl: 'data:image/png;base64,QQ==', color: '#112233', text: '커스텀' },
      ],
    }),
    'quick.json',
  );
  const slot1 = createSlotFromBlock(base.blocks[0]!, base.characters ?? []);
  assert.equal(slot1.speaker, '아린');
  assert.ok(slot1.characterId);
  assert.equal('channel' in slot1, false);

  let slots = setQuickCharacterSlot(undefined, 1, slot1);
  slots = setQuickCharacterSlot(slots, 2, createSlotFromBlock(base.blocks[1]!, base.characters ?? []));
  assert.equal(Object.keys(slots).length, 2);

  // 캐릭터 이름 변경 시 연동 슬롯은 최신 이름 반영
  const renamedChars = (base.characters ?? []).map((c) =>
    c.id === slot1.characterId ? { ...c, name: '아린(개명)' } : c,
  );
  const resolved1 = resolveQuickSlotForComposer(slots['1']!, renamedChars);
  assert.equal(resolved1.speaker, '아린(개명)');

  // 슬롯 해제
  const afterRemove = removeQuickCharacterSlot(slots, 1);
  assert.equal(afterRemove?.['1'], undefined);
  assert.ok(afterRemove?.['2']);

  const empty = removeQuickCharacterSlot(afterRemove, 2);
  assert.equal(empty, undefined);

  // 3) project.json 왕복 및 quickSlots 내 base64 이미지 참조 보존
  const withSlots = {
    ...base,
    quickSlots: slots,
  };
  const roundtrip = parse(JSON.stringify(withSlots), 'slots.project.json');
  assert.ok(roundtrip.quickSlots?.['1']);
  assert.ok(roundtrip.quickSlots?.['2']);
  assert.ok(isImagePoolRef(roundtrip.quickSlots?.['2']?.iconUrl));

  // 블록에서 커스텀 화자 메시지를 지워도 슬롯에 남아있으면 미참조로 정리되지 않음
  const onlySlotRef = normalizeProjectImagePool({
    ...roundtrip,
    blocks: [],
  });
  assert.equal(getUnusedImageStats(onlySlotRef).totalCount, 1);
  assert.equal(getUnusedImageStats(onlySlotRef).unusedCount, 0);
});

test('외부 URL 이미지 Base64 변환 및 내부 이미지 풀 저장', async () => {
  // 1) blobToDataUrl 유틸 검증
  const dummyBlob = new Blob(['hello image'], { type: 'image/png' });
  const dataUrl = await blobToDataUrl(dummyBlob);
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));

  // 2) collectExternalImageUrls: 외부 URL만 정확히 수집
  const sampleProj = parse(
    JSON.stringify({
      messages: [
        { speaker: 'A', text: '메시지 1', iconUrl: 'https://example.com/icon1.png' },
        { speaker: 'B', text: '메시지 2', iconUrl: 'https://example.com/icon2.png' },
        { speaker: 'C', text: '메시지 3', iconUrl: 'https://example.com/icon1.png' }, // 중복 URL
        { speaker: 'D', text: '메시지 4', iconUrl: 'data:image/png;base64,QUJD' }, // data URI는 제외
      ],
    }),
    'sample.json',
  );

  // 캐릭터 추가
  sampleProj.characters = [
    {
      id: 'char-1',
      name: '캐릭터 1',
      iconUrl: 'https://example.com/char.png',
      faces: [{ name: '기본', iconUrl: 'https://example.com/face.png' }],
    },
  ];

  // 퀵 슬롯 추가
  sampleProj.quickSlots = {
    '1': {
      speaker: '슬롯 화자',
      iconUrl: 'https://example.com/slot.png',
    },
  };

  const collected = collectExternalImageUrls(sampleProj);
  assert.equal(collected.size, 5);
  assert.ok(collected.has('https://example.com/icon1.png'));
  assert.ok(collected.has('https://example.com/icon2.png'));
  assert.ok(collected.has('https://example.com/char.png'));
  assert.ok(collected.has('https://example.com/face.png'));
  assert.ok(collected.has('https://example.com/slot.png'));
  assert.ok(!collected.has('data:image/png;base64,QUJD'));

  // 3) embedExternalImagesInProject: 매핑된 URL들을 Base64 풀로 변환하고 참조를 img:key로 교체
  const b64Map: Record<string, string> = {
    'https://example.com/icon1.png': 'data:image/png;base64,SU1BR0Ux',
    'https://example.com/char.png': 'data:image/png;base64,SU1BR0VDSEFS',
  };

  const embedded = embedExternalImagesInProject(sampleProj, b64Map);

  // icon1.png를 참조하던 블록 0과 2는 img:<hash>로 교체됨
  assert.ok(isImagePoolRef(embedded.blocks[0].iconUrl));
  assert.ok(isImagePoolRef(embedded.blocks[2].iconUrl));
  assert.equal(embedded.blocks[0].iconUrl, embedded.blocks[2].iconUrl);
  assert.equal(resolveImageUrl(embedded.blocks[0].iconUrl, embedded.images), 'data:image/png;base64,SU1BR0Ux');

  // 매핑되지 않은 icon2.png는 원본 그대로 유지
  assert.equal(embedded.blocks[1].iconUrl, 'https://example.com/icon2.png');

  // 캐릭터의 char.png도 img:<hash>로 교체됨
  assert.ok(isImagePoolRef(embedded.characters?.[0]?.iconUrl));
  assert.equal(resolveImageUrl(embedded.characters?.[0]?.iconUrl, embedded.images), 'data:image/png;base64,SU1BR0VDSEFS');

  // 풀에 등록된 이미지 수 확인
  assert.equal(Object.keys(embedded.images ?? {}).length, 3); // data URI(QUJD) 1개 + 새로 등록된 2개
});

test('상단 채널별 보기 필터링(filterBlocksByChannel) 및 번호 재정렬 설정 저장', () => {
  const sampleProj = parse(
    JSON.stringify({
      messages: [
        { speaker: 'A', text: '1', channelName: '메인' },
        { speaker: 'B', text: '2', channelName: '잡담' },
        { speaker: 'C', text: '3', channelName: '' },
        { speaker: 'A', text: '4', channelName: '메인' },
        { speaker: 'D', text: '5', channelName: '비밀' },
      ],
    }),
    'channels.json',
  );

  // 전체 채널
  assert.equal(filterBlocksByChannel(sampleProj.blocks, CHANNEL_FILTER_ALL).length, 5);
  // 메인 채널
  const mainOnly = filterBlocksByChannel(sampleProj.blocks, '메인');
  assert.equal(mainOnly.length, 2);
  assert.deepEqual(
    mainOnly.map((b) => b.text),
    ['1', '4'],
  );
  // 빈 채널
  const noneOnly = filterBlocksByChannel(sampleProj.blocks, CHANNEL_FILTER_NONE);
  assert.equal(noneOnly.length, 1);
  assert.equal(noneOnly[0]?.text, '3');

  // channelRelativeLineNumbers 설정 왕복 저장 보존
  const withOpt = {
    ...sampleProj,
    display: {
      showChannel: true,
      showTimestamp: true,
      timestampFormat: 'original',
      channelRelativeLineNumbers: true,
    },
  };
  const roundtrip = parse(JSON.stringify(withOpt), 'channel-opt.project.json');
  assert.equal(roundtrip.display?.channelRelativeLineNumbers, true);
});

test('연속 병합 시 중간의 다른 채널 메시지 무시 옵션 (첫 번째 메시지 기준)', () => {
  const sampleProj = parse(
    JSON.stringify({
      messages: [
        { speaker: 'A', text: '대사1', channelName: '메인', timestamp: 't1' },
        { speaker: 'B', text: '잡담1', channelName: '잡담', timestamp: 't2' },
        { speaker: 'A', text: '대사2', channelName: '메인', timestamp: 't3' },
        { speaker: 'C', text: '다른화자', channelName: '메인', timestamp: 't4' },
        { speaker: 'A', text: '대사3', channelName: '메인', timestamp: 't5' },
      ],
    }),
    'merge-ignore-ch.json',
  );

  // 1) 옵션 꺼짐 (기본값): 중간에 잡담이 있으므로 대사1과 대사2가 합쳐지지 않음
  const normalMerged = mergeConsecutive(sampleProj.blocks, undefined, '\n', false, false);
  assert.equal(normalMerged.length, 5);

  // 2) 옵션 켜짐: 잡담1을 무시하고 대사1 위치에 대사2를 병합 (단, 같은 채널에 C가 끼어있으므로 대사3은 합쳐지지 않음)
  const crossMerged = mergeConsecutive(sampleProj.blocks, undefined, '\n', false, true);
  assert.equal(crossMerged.length, 4);
  assert.equal(crossMerged[0].text, '대사1\n대사2');
  assert.equal(crossMerged[0].timestamp, 't1'); // 첫 번째 메시지 기준 시각 유지
  assert.equal(crossMerged[1].text, '잡담1'); // 중간 다른 채널 메시지는 원래 위치 보존
  assert.equal(crossMerged[2].text, '다른화자');
  assert.equal(crossMerged[3].text, '대사3');

  // 3) 선택된 메시지만 병합: 대사1과 대사2만 선택 시
  const selectedIds = new Set([sampleProj.blocks[0].id, sampleProj.blocks[2].id]);
  const selectedMerged = mergeConsecutive(sampleProj.blocks, selectedIds, '\n', false, true);
  assert.equal(selectedMerged.length, 4);
  assert.equal(selectedMerged[0].text, '대사1\n대사2');

  // 4) project.json 왕복 저장 시 mergeIgnoreOtherChannels 보존
  const withSetting = {
    ...sampleProj,
    display: {
      showChannel: true,
      showTimestamp: true,
      timestampFormat: 'original',
      mergeIgnoreOtherChannels: true,
    },
  };
  const roundtrip = parse(JSON.stringify(withSetting), 'merge-ignore.project.json');
  assert.equal(roundtrip.display?.mergeIgnoreOtherChannels, true);
});

test('저장 식별자 log-director 전환 및 구버전 log-studio 하위 호환', async () => {
  // 1) blank() 및 신규 파싱 결과는 모두 log-director 식별자를 사용
  const emptyProj = blank();
  assert.equal(emptyProj.format, 'log-director');

  const fromJson = parse(
    JSON.stringify({ messages: [{ speaker: 'PC1', text: '안녕' }] }),
    'raw.json',
  );
  assert.equal(fromJson.format, 'log-director');

  const fromTxt = parse('Title\n=====\n\nPC1 :\n안녕', 'raw.txt');
  assert.equal(fromTxt.format, 'log-director');

  // 2) 구버전(log-studio) project.json 불러오기 허용 및 log-director로 정규화
  const legacyProjectJson = JSON.stringify({
    format: 'log-studio',
    version: 1,
    title: '구버전 프로젝트',
    original: [{ name: 'old.json', raw: '{}' }],
    blocks: [{ id: 'b1', speaker: 'PC1', text: '이전 데이터', diceResult: '' }],
  });
  const loadedLegacy = parse(legacyProjectJson, 'legacy.project.json');
  assert.equal(loadedLegacy.format, 'log-director');
  assert.equal(loadedLegacy.title, '구버전 프로젝트');
  assert.equal(loadedLegacy.blocks[0].text, '이전 데이터');

  // 3) 알 수 없는 식별자는 거부
  assert.throws(() =>
    parse(
      JSON.stringify({
        format: 'unknown-app',
        version: 1,
        title: '잘못된 프로젝트',
        original: [],
        blocks: [],
      }),
      'bad.project.json',
    ),
  );

  // 4) 자동저장: 신규 저장은 log-director 키로, 구버전 log-studio 자동저장도 복원 호환
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };
  (globalThis as any).indexedDB = createMockIndexedDB();

  store.set(
    'log-studio:autosave',
    JSON.stringify({
      version: 1,
      savedAt: 1700000000000,
      project: JSON.parse(legacyProjectJson),
    }),
  );
  const restoredLegacy = await loadAutosave();
  assert.ok(restoredLegacy);
  assert.equal(restoredLegacy.project.format, 'log-director');
  assert.equal(restoredLegacy.project.title, '구버전 프로젝트');

  assert.equal(await saveAutosave(fromJson, 1700000001000), true);
  const restoredNew = await loadAutosave();
  assert.ok(restoredNew);
  assert.equal(restoredNew.project.format, 'log-director');
  await clearAutosave();
});

test('분할 기준별 빈 메시지 방지와 커서 위치 보존', () => {
  const b = { id: 'a', text: '가\r\n나\r\n\r\n다', diceResult: '' };
  assert.deepEqual(splitBlock(b, 'newline').map(x => x.text), ['가', '나', '다']);
  assert.deepEqual(splitBlock(b, 'doubleNewline').map(x => x.text), ['가\r\n나', '다']);
  assert.deepEqual(splitBlock(b, 1).map(x => x.text), ['가', '\r\n나\r\n\r\n다']);
  for (const i of [0, b.text.length]) assert.equal(splitBlock(b, i)[0], b);
  assert.equal(splitBlock({ ...b, text: '\n가\n' }, 'newline').length, 1);
});

test('따옴표 분할 시 중첩, 이스케이프, 축약형 및 열린 대사 처리', () => {
  const text = '「“안녕”이라고」 "I\'m here" 『다음』 "미완성';
  const b = { id: 'a', text, diceResult: '' };
  assert.deepEqual(splitBlock(b, 'quote').map(x => x.text), ['「“안녕”이라고」', '"I\'m here"', '『다음』', '"미완성']);
  assert.deepEqual(splitBlock({ ...b, text: '"a\\"b" "c"' }, 'quote').map(x => x.text), ['"a\\"b"', '"c"']);
});

test('분할은 첫 메시지에만 원본 위치와 판정을 유지하고 시스템 화자를 만들지 않는다', () => {
  const b = { id: 'scene-start', characterId: 'builtin:system', sourceType: 'system', sourceIndex: 2, sourceFileIndex: 1, text: '가\n나', diceResult: '성공', styleIds: ['style'] };
  const [first, second] = splitBlock(b, 'newline');
  assert.deepEqual(first, { ...b, text: '가' });
  assert.notEqual(second.id, b.id);
  assert.equal(second.characterId, b.characterId);
  assert.deepEqual(second.styleIds, b.styleIds);
  assert.equal(second.diceResult, '');
  for (const key of ['speaker', 'sourceIndex', 'sourceFileIndex']) assert.ok(!(key in second));
  assert.equal(b.text, '가\n나');
});

test('HTML 내보내기 장면 목차(includeSceneToc) 및 마커별 이전/다음 장면 이동 버튼', () => {
  const proj = parse(
    JSON.stringify({
      title: '장면 목차 테스트',
      messages: [
        { type: 'normal', speaker: 'A', channelName: '메인', text: '1장 시작' },
        { type: 'normal', speaker: 'B', channelName: '잡담', text: '1장 잡담' },
        { type: 'normal', speaker: 'A', channelName: '잡담', text: '2장 시작(잡담)' },
        { type: 'normal', speaker: 'B', channelName: '메인', text: '2장 본론' },
        { type: 'normal', speaker: 'A', channelName: '잡담', text: '3장 잡담만' },
      ],
    }),
    'toc.json',
  );
  const s1 = addSceneForMessage([], proj.blocks, proj.blocks[0].id, '1장 도입');
  const s2 = addSceneForMessage(s1.scenes, proj.blocks, proj.blocks[2].id, '2장 전개');
  const s3 = addSceneForMessage(s2.scenes, proj.blocks, proj.blocks[4].id, '3장 여담');
  const withScenes = { ...proj, scenes: s3.scenes };

  // 1) 옵션 꺼짐 (기본값): 목차/마커 없음
  const plainHtml = exportLog(withScenes, 'html');
  assert.ok(!plainHtml.includes('scene-toc'));
  assert.ok(!plainHtml.includes('scene-marker'));

  // 2) 옵션 켜짐: 상단 목차 + 각 장면 마커별 이전/목차/다음 버튼 생성
  const tocHtml = exportLog(withScenes, 'html', { includeSceneToc: true });
  assert.ok(tocHtml.includes('<nav id="scene-toc" class="scene-toc"'));
  assert.ok(tocHtml.includes('href="#scene-1"'));
  assert.ok(tocHtml.includes('href="#scene-2"'));
  assert.ok(tocHtml.includes('href="#scene-3"'));
  assert.ok(tocHtml.includes('1장 도입'));
  assert.ok(tocHtml.includes('2장 전개'));
  assert.ok(tocHtml.includes('3장 여담'));

  const m1Start = tocHtml.indexOf('<div id="scene-1"');
  const m2Start = tocHtml.indexOf('<div id="scene-2"');
  const m3Start = tocHtml.indexOf('<div id="scene-3"');
  assert.ok(m1Start > 0 && m2Start > m1Start && m3Start > m2Start);

  const marker1 = tocHtml.slice(m1Start, m2Start);
  assert.ok(marker1.includes('is-disabled')); // 첫 장면 이전 버튼 비활성
  assert.ok(marker1.includes('href="#scene-2"')); // 다음 장면 이동

  const marker2 = tocHtml.slice(m2Start, m3Start);
  assert.ok(marker2.includes('href="#scene-1"')); // 이전 장면 이동
  assert.ok(marker2.includes('href="#scene-3"')); // 다음 장면 이동

  const marker3 = tocHtml.slice(m3Start);
  assert.ok(marker3.includes('href="#scene-2"')); // 이전 장면 이동
  assert.ok(marker3.includes('is-disabled')); // 마지막 장면 다음 버튼 비활성

  // 3) 목차가 포함된 HTML도 다시 불러오기(parse) 시 메시지 5개 그대로 복원
  const reimported = parse(tocHtml, 'toc.html');
  assert.equal(reimported.blocks.length, 5);
  assert.equal(reimported.blocks[3].text, '2장 본론');

  // 4) 필터링 내보내기(in:메인): 2장 시작(잡담)은 빠졌어도 2장 본론(메인) 앞에 2장 마커 부착, 3장은 제외
  const filteredHtml = exportLog(withScenes, 'html', {
    query: 'in:메인',
    includeSceneToc: true,
  });
  assert.ok(filteredHtml.includes('2개 장면'));
  assert.ok(filteredHtml.includes('href="#scene-1"'));
  assert.ok(filteredHtml.includes('href="#scene-2"'));
  assert.ok(!filteredHtml.includes('href="#scene-3"'));
  assert.ok(filteredHtml.includes('2장 본론'));
  assert.ok(!filteredHtml.includes('3장 여담'));
});

test('특수 노드(이미지·구분선 통합): 없음/여백 vh(%)/위치/전역 색상, 풀 연동, 병합 방지, 검색, 왕복', () => {
  const dataUri =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const extImgUrl = 'https://example.com/scene-handout.png';

  const base = parse(
    JSON.stringify({
      title: '특수 노드 테스트',
      messages: [
        { type: 'normal', speaker: 'A', channelName: '메인', text: '앞 대사' },
        { type: 'normal', speaker: 'A', channelName: '메인', text: '뒷 대사' },
      ],
    }),
    'nodes.json',
  );

  const imgNode = createNodeBlock('image', {
    channel: '메인',
    text: '저택 지도',
    nodeData: { imageUrl: dataUri, imageSize: 'large' },
  });
  const extImgNode = createNodeBlock('image', {
    channel: '메인',
    text: '외부 사진',
    nodeData: { imageUrl: extImgUrl, imageSize: 'small' },
  });
  const divNode = createNodeBlock('divider', {
    channel: '메인',
    text: '2일차 밤',
    nodeData: {
      dividerStyle: 'ornament',
      dividerColor: '#AABBCC',
      dividerPosition: 'top',
      spacerHeight: 25,
      spacerUnit: 'vh',
    },
  });
  // 구분선 없음 + 문구만 + 전역 색상 따름 + 하단 배치 + vh 상한(100) 클램프
  const noneTextDivider = createNodeBlock('divider', {
    channel: '메인',
    text: '잠시 후\n둘째 줄',
    nodeData: {
      dividerStyle: 'none',
      dividerPosition: 'bottom',
      spacerHeight: 150,
      spacerUnit: 'vh',
    },
  });
  // 구분선 없음 + 문구 없음 (순수 여백)
  const pureSpacerDivider = createNodeBlock('divider', {
    channel: '메인',
    text: '',
    nodeData: {
      dividerStyle: 'none',
      dividerPosition: 'middle',
      spacerHeight: 999, // px 상한 400 클램프
      spacerUnit: 'px',
    },
  });
  // 전역 구분선 노드 색상/위치 기본값 따르는 실선 구분선
  const globalColorDivider = createNodeBlock('divider', {
    channel: '메인',
    text: '',
    nodeData: { dividerStyle: 'solid', spacerHeight: 40, spacerUnit: 'px' },
  });
  const quoteDivider = createNodeBlock('divider', {
    channel: '메인',
    text: '인용 첫 줄\n둘째 줄',
    nodeData: { dividerStyle: 'quote' },
  });
  const bracketDivider = createNodeBlock('divider', {
    channel: '메인',
    text: '괄호 첫 줄\n둘째 줄',
    nodeData: { dividerStyle: 'bracket' },
  });

  assert.equal(isSpecialNode(imgNode), true);
  assert.equal(isSpecialNode(base.blocks[0]), false);
  assert.equal(globalColorDivider.nodeData?.dividerPosition, undefined); // 미지정 시 전역 따름
  assert.equal(noneTextDivider.nodeData?.spacerHeight, 100);
  assert.equal(pureSpacerDivider.nodeData?.spacerHeight, 400);
  assert.equal(getNodeSummaryLabel(imgNode), '[이미지] 저택 지도');
  assert.equal(getNodeSummaryLabel(divNode), '[구분선] 2일차 밤 (여백 25%)');
  assert.equal(getNodeSummaryLabel(pureSpacerDivider), '[구분선 · 여백 400px]');

  const customStyles = defaultProjectStyles();
  customStyles.global.dividerColor = '#222222';
  customStyles.global.dividerNodeColor = '#55AAFF';
  customStyles.global.dividerNodePosition = 'bottom';

  // 1) 이미지 풀 인터닝 및 미사용 정리 시 image 노드 이미지 보존
  const withNodes = normalizeProjectImagePool({
    ...base,
    styles: customStyles,
    blocks: [
      base.blocks[0],
      imgNode,
      divNode,
      noneTextDivider,
      pureSpacerDivider,
      globalColorDivider,
      quoteDivider,
      bracketDivider,
      extImgNode,
      base.blocks[1],
    ],
  });
  const internedImgBlock = withNodes.blocks[1];
  assert.ok(internedImgBlock.nodeData?.imageUrl?.startsWith('img:'));
  assert.equal(getUnusedImageStats(withNodes).unusedCount, 0);

  // 외부 URL 이미지 노드를 Base64로 내부 풀에 임베드
  const urls = collectExternalImageUrls(withNodes);
  assert.equal(urls.has(extImgUrl), true);
  const embedded = embedExternalImagesInProject(withNodes, { [extImgUrl]: dataUri });
  assert.ok(embedded.blocks[8].nodeData?.imageUrl?.startsWith('img:'));

  // 2) 연속 병합(mergeConsecutive)은 특수 노드끼리 또는 대사-특수노드 간 병합하지 않음
  const merged = mergeConsecutive(withNodes.blocks);
  assert.equal(merged.length, 10);

  // 3) 검색 필터(is:node, is:image, is:divider, is:spacer, is:normal, from:)
  const predNode = compileQuery('is:node', withNodes.characters, [], withNodes.blocks);
  assert.equal(withNodes.blocks.filter(predNode).length, 8);
  const predImg = compileQuery('is:image', withNodes.characters, [], withNodes.blocks);
  assert.equal(withNodes.blocks.filter(predImg).length, 2);
  const predDiv = compileQuery('is:divider', withNodes.characters, [], withNodes.blocks);
  assert.equal(withNodes.blocks.filter(predDiv).length, 6);
  const predSpacer = compileQuery('is:spacer', withNodes.characters, [], withNodes.blocks);
  assert.equal(withNodes.blocks.filter(predSpacer).length, 2);
  const predNormal = compileQuery('is:normal', withNodes.characters, [], withNodes.blocks);
  assert.equal(withNodes.blocks.filter(predNormal).length, 2);
  const predFromA = compileQuery('from:A', withNodes.characters, [], withNodes.blocks);
  assert.equal(withNodes.blocks.filter(predFromA).length, 2);

  // 4) project.json 왕복 저장 보존 (전역 dividerNodeColor + dividerNodePosition 포함)
  const roundtripProj = parse(JSON.stringify(withNodes), 'nodes.project.json');
  assert.equal(roundtripProj.styles?.global.dividerNodeColor, '#55AAFF');
  assert.equal(roundtripProj.styles?.global.dividerNodePosition, 'bottom');
  assert.equal(roundtripProj.blocks.length, 10);
  assert.equal(roundtripProj.blocks[2].nodeType, 'divider');
  assert.equal(roundtripProj.blocks[2].nodeData?.dividerStyle, 'ornament');
  assert.equal(roundtripProj.blocks[2].nodeData?.dividerColor, '#AABBCC');
  assert.equal(roundtripProj.blocks[2].nodeData?.dividerPosition, 'top');
  assert.equal(roundtripProj.blocks[2].nodeData?.spacerHeight, 25);
  assert.equal(roundtripProj.blocks[2].nodeData?.spacerUnit, 'vh');
  assert.equal(roundtripProj.blocks[3].nodeData?.dividerStyle, 'none');
  assert.equal(roundtripProj.blocks[3].nodeData?.dividerPosition, 'bottom');
  assert.equal(roundtripProj.blocks[5].nodeData?.dividerPosition, undefined);
  assert.equal(roundtripProj.blocks[6].nodeData?.dividerStyle, 'quote');
  assert.equal(roundtripProj.blocks[7].nodeData?.dividerStyle, 'bracket');

  // 구버전 nodeType:'spacer' 프로젝트도 divider(style:'none')로 자동 마이그레이션
  const legacySpacerProj = parse(
    JSON.stringify({
      ...base,
      blocks: [
        {
          id: 'legacy-sp',
          speaker: '',
          text: '',
          diceResult: '',
          nodeType: 'spacer',
          nodeData: { spacerHeight: 64 },
        },
      ],
    }),
    'legacy-spacer.project.json',
  );
  assert.equal(legacySpacerProj.blocks[0].nodeType, 'divider');
  assert.equal(legacySpacerProj.blocks[0].nodeData?.dividerStyle, 'none');
  assert.equal(legacySpacerProj.blocks[0].nodeData?.spacerHeight, 64);
  assert.equal(legacySpacerProj.blocks[0].nodeData?.spacerUnit, 'px');

  // 5) HTML / JSON 내보내기 및 재불러오기 왕복
  const htmlOut = exportLog(withNodes, 'html');
  assert.ok(htmlOut.includes('data-node-type="image"'));
  assert.ok(htmlOut.includes('data-node-type="divider"'));
  // 장식(ornament) ✦ 심볼이 라벨 바깥 중앙 정렬 요소로 분리됨
  assert.ok(htmlOut.includes('class="node-divider-ornament"'));
  assert.ok(htmlOut.includes('min-height:25vh;justify-content:flex-start'));
  assert.ok(htmlOut.includes('min-height:100vh;justify-content:flex-end'));
  assert.ok(htmlOut.includes('min-height:400px;justify-content:center'));
  // 위치 미지정 구분선 노드는 전역 dividerNodePosition('bottom')을 따라 flex-end 사용
  assert.ok(htmlOut.includes('min-height:40px;justify-content:flex-end'));
  // dividerStyle: 'none' 블록은 선(<span class="node-divider-line">)을 만들지 않음
  assert.ok(htmlOut.includes('<div class="node-divider-inner style-none"><span class="node-divider-label">잠시 후\n둘째 줄</span></div>'));
  // quote / bracket 스타일 확인
  assert.ok(htmlOut.includes('<div class="node-divider-inner style-quote">'));
  assert.ok(htmlOut.includes('<div class="node-divider-inner style-bracket">'));
  // 개별 색상 미지정 구분선은 전역 dividerNodeColor(#55AAFF) 사용
  assert.ok(htmlOut.includes('border-top:1px solid #55AAFF'));

  const reparsedHtml = parse(htmlOut, 'nodes.html');
  assert.equal(reparsedHtml.blocks.length, 10);
  assert.equal(reparsedHtml.blocks[1].nodeType, 'image');
  assert.equal(reparsedHtml.blocks[2].nodeType, 'divider');
  assert.equal(reparsedHtml.blocks[2].text, '2일차 밤');
  assert.equal(reparsedHtml.blocks[2].nodeData?.dividerStyle, 'ornament');
  assert.equal(reparsedHtml.blocks[2].nodeData?.dividerPosition, 'top');
  assert.equal(reparsedHtml.blocks[2].nodeData?.spacerHeight, 25);
  assert.equal(reparsedHtml.blocks[2].nodeData?.spacerUnit, 'vh');
  assert.equal(reparsedHtml.blocks[3].nodeData?.dividerStyle, 'none');
  assert.equal(reparsedHtml.blocks[3].text, '잠시 후\n둘째 줄');
  assert.equal(reparsedHtml.blocks[3].nodeData?.dividerPosition, 'bottom');
  assert.equal(reparsedHtml.blocks[4].nodeData?.dividerStyle, 'none');
  assert.equal(reparsedHtml.blocks[4].nodeData?.spacerHeight, 400);
  assert.equal(reparsedHtml.blocks[5].nodeData?.dividerPosition, undefined);
  assert.equal(reparsedHtml.blocks[6].nodeData?.dividerStyle, 'quote');
  assert.equal(reparsedHtml.blocks[6].text, '인용 첫 줄\n둘째 줄');
  assert.equal(reparsedHtml.blocks[7].nodeData?.dividerStyle, 'bracket');
  assert.equal(reparsedHtml.blocks[7].text, '괄호 첫 줄\n둘째 줄');

  const jsonOut = exportLog(withNodes, 'json');
  const reparsedJson = parse(jsonOut, 'nodes-export.json');
  assert.equal(reparsedJson.blocks.length, 10);
  assert.equal(reparsedJson.blocks[2].nodeType, 'divider');
  assert.equal(reparsedJson.blocks[2].nodeData?.dividerPosition, 'top');
  assert.equal(reparsedJson.blocks[2].nodeData?.spacerUnit, 'vh');
  assert.equal(reparsedJson.blocks[4].nodeType, 'divider');
  assert.equal(reparsedJson.blocks[4].nodeData?.dividerStyle, 'none');
  assert.equal(reparsedJson.blocks[6].nodeData?.dividerStyle, 'quote');
  assert.equal(reparsedJson.blocks[7].nodeData?.dividerStyle, 'bracket');

  const mdOut = exportLog(withNodes, 'md');
  assert.ok(!mdOut.includes('저택 지도'));
  assert.ok(!mdOut.includes('외부 사진'));
  assert.ok(!mdOut.includes('data:image/'));
  assert.ok(!mdOut.includes(extImgUrl));
  assert.ok(mdOut.includes('*2일차 밤*'));
  assert.ok(mdOut.includes('*잠시 후\n둘째 줄*'));
  assert.ok(mdOut.includes('> 인용 첫 줄\n> 둘째 줄'));
  assert.ok(mdOut.includes('[ 괄호 첫 줄\n둘째 줄 ]'));

  const txtOut = exportLog(withNodes, 'txt');
  assert.ok(!txtOut.includes('저택 지도'));
  assert.ok(!txtOut.includes('외부 사진'));
  assert.ok(!txtOut.includes('data:image/'));
  assert.ok(!txtOut.includes(extImgUrl));
  assert.ok(txtOut.includes('──────── 2일차 밤 ────────'));
  assert.ok(txtOut.includes('잠시 후'));
  assert.ok(txtOut.includes('“인용 첫 줄\n둘째 줄”'));
  assert.ok(txtOut.includes('[ 괄호 첫 줄\n둘째 줄 ]'));

  // 6) 구분선 사용자 지정(예외) 전환 및 기본값 복귀
  assert.equal(hasDividerCustomOverride(globalColorDivider.nodeData), false);
  assert.equal(hasDividerCustomOverride(divNode.nodeData), true);

  const customized = enableDividerCustomOverride(globalColorDivider.nodeData, {
    color: '#55AAFF',
    position: 'bottom',
  });
  assert.equal(hasDividerCustomOverride(customized), true);
  assert.equal(customized.dividerColor, '#55AAFF');
  assert.equal(customized.dividerPosition, 'bottom');
  assert.equal(customized.spacerHeight, 40);

  const reverted = clearDividerCustomOverride(customized);
  assert.equal(hasDividerCustomOverride(reverted), false);
  assert.equal(reverted.dividerColor, undefined);
  assert.equal(reverted.dividerPosition, undefined);
  assert.equal(reverted.spacerHeight, 40);
});

test('섹션(서브장면): 생성 규칙, 숨겨진 다른 채널 포함, 수축, 장면 충돌, project.json 왕복 및 HTML 목차/details 내보내기', () => {
  const proj = parse(
    JSON.stringify({
      title: '섹션 테스트',
      messages: [
        { type: 'normal', speaker: 'A', channelName: '메인', text: '장면 전' },
        { type: 'normal', speaker: 'A', channelName: '메인', text: '1장 시작' },
        { type: 'normal', speaker: 'B', channelName: '메인', text: '조사 시작' },
        { type: 'normal', speaker: 'GM', channelName: '잡담', text: '중간 잡담' },
        { type: 'normal', speaker: 'A', channelName: '메인', text: '조사 끝' },
        { type: 'normal', speaker: 'A', channelName: '메인', text: '1장 일반 대사' },
        { type: 'normal', speaker: 'GM', channelName: '메인', text: '2장 시작' },
        { type: 'normal', speaker: 'B', channelName: '메인', text: '2장 끝' },
      ],
    }),
    'sections.json',
  );
  const blocks = proj.blocks;

  // 1) 장면이 없으면 섹션 생성 불가
  const noSceneRes = addSectionFromSelection([], [], blocks, blocks, new Set([blocks[2].id]));
  assert.equal(noSceneRes.added, null);

  // 장면 등록: #2(1장), #7(2장)
  const s1 = addSceneForMessage([], blocks, blocks[1].id, '1장 탐색');
  const s2 = addSceneForMessage(s1.scenes, blocks, blocks[6].id, '2장 결전');
  const scenes = s2.scenes;

  // 2) 첫 장면 이전 구간, 서로 다른 장면 걸침, 비연속 선택 차단
  assert.equal(
    addSectionFromSelection([], scenes, blocks, blocks, new Set([blocks[0].id])).added,
    null,
  );
  assert.equal(
    addSectionFromSelection(
      [],
      scenes,
      blocks,
      blocks,
      new Set([blocks[5].id, blocks[6].id]),
    ).added,
    null,
  );
  assert.equal(
    addSectionFromSelection(
      [],
      scenes,
      blocks,
      blocks,
      new Set([blocks[2].id, blocks[4].id]),
    ).added,
    null,
  );

  // 3) 채널 필터로 중간 '잡담'(#4)이 숨겨져 있어도 연속 선택 시 같은 구간으로 묶임
  const mainOnlyVisible = blocks.filter((b) => b.channel === '메인');
  const sec1Res = addSectionFromSelection(
    [],
    scenes,
    blocks,
    mainOnlyVisible,
    new Set([blocks[2].id, blocks[4].id]),
    '서재 조사',
  );
  assert.ok(sec1Res.added);
  assert.equal(sec1Res.added.startMessageId, blocks[2].id);
  assert.equal(sec1Res.added.endMessageId, blocks[4].id);

  // 겹침 차단
  const overlapRes = addSectionFromSelection(
    sec1Res.sections,
    scenes,
    blocks,
    blocks,
    new Set([blocks[4].id, blocks[5].id]),
  );
  assert.equal(overlapRes.added, null);

  // 2장에도 섹션 추가 (#7~#8)
  const sec2Res = addSectionFromSelection(
    sec1Res.sections,
    scenes,
    blocks,
    blocks,
    new Set([blocks[6].id, blocks[7].id]),
    '보스전',
  );
  assert.ok(sec2Res.added);
  let sections = sec2Res.sections;
  assert.equal(sections.length, 2);

  // 이름 수정 및 구간 확인 (서재 조사는 숨겨진 잡담 포함 3개)
  sections = updateSectionName(sections, scenes, blocks, sec1Res.added.id, '서재 수색');
  const secRanges = computeSectionRanges(sections, scenes, blocks);
  assert.equal(secRanges[0].section.name, '서재 수색');
  assert.equal(secRanges[0].count, 3);
  assert.equal(secRanges[0].scene.id, scenes[0].id);

  // 4) 새 장면 생성 충돌: 섹션 시작(#3, blocks[2])은 충돌 없이 이동, 내부(#4, blocks[3])는 삭제 경고 대상
  assert.equal(findSectionSplitByNewScene(sections, scenes, blocks, blocks[2].id), null);
  assert.equal(
    findSectionSplitByNewScene(sections, scenes, blocks, blocks[3].id)?.id,
    sec1Res.added.id,
  );
  assert.equal(
    findSectionSplitByNewScene(sections, scenes, blocks, blocks[4].id)?.id,
    sec1Res.added.id,
  );

  // 5) 양 끝 메시지 삭제 시 수축 / 모두 삭제 시 제거 / 장면 모두 삭제 시 섹션도 제거
  const afterDeleteEnds = blocks.filter(
    (b) => b.id !== blocks[2].id && b.id !== blocks[4].id,
  );
  const shrunk = reconcileSections(sections, scenes, blocks, afterDeleteEnds);
  assert.equal(shrunk.length, 2);
  assert.equal(shrunk[0].startMessageId, blocks[3].id);
  assert.equal(shrunk[0].endMessageId, blocks[3].id);

  const afterRemoveAllScenes = normalizeSections(sections, [], blocks);
  assert.equal(afterRemoveAllScenes.length, 0);

  // 6) project.json 저장·재열기 왕복 보존
  const withSectionsProject = {
    ...proj,
    scenes,
    sections,
  };
  const reparsedProj = parse(JSON.stringify(withSectionsProject), 'test.project.json');
  assert.equal(reparsedProj.sections?.length, 2);
  assert.equal(reparsedProj.sections?.[0].name, '서재 수색');

  // 7) 내보내기: HTML 목차 OFF / TXT / MD / JSON에는 섹션 미포함
  const htmlPlain = exportLog(withSectionsProject, 'html', { includeSceneToc: false });
  assert.ok(!htmlPlain.includes('<details'));
  assert.ok(!htmlPlain.includes('scene-section'));
  assert.ok(!exportLog(withSectionsProject, 'txt').includes('서재 수색'));
  assert.ok(!exportLog(withSectionsProject, 'md').includes('서재 수색'));
  assert.ok(!exportLog(withSectionsProject, 'json').includes('서재 수색'));

  // 8) HTML 목차 ON: 헤더 목차 하위항목 + 기본 펼침(<details open>) + <summary>
  const htmlWithToc = exportLog(withSectionsProject, 'html', { includeSceneToc: true });
  assert.ok(htmlWithToc.includes('scene-toc-sublist'));
  assert.ok(htmlWithToc.includes('href="#section-1-1"'));
  assert.ok(htmlWithToc.includes('href="#section-2-1"'));
  assert.ok(htmlWithToc.includes('<details id="section-1-1" class="scene-section" open>'));
  assert.ok(htmlWithToc.includes('<summary class="scene-section-summary">'));
  assert.ok(htmlWithToc.includes('서재 수색'));
  assert.ok(htmlWithToc.includes('보스전'));

  // HTML 재불러오기 시 원본 8개 블록 그대로 복원
  const reimportedHtml = parse(htmlWithToc, 'sections.html');
  assert.equal(reimportedHtml.blocks.length, 8);

  // 9) 필터링 내보내기 수축: in:잡담 필터 시 서재 수색은 1개(잡담)만 남고 보스전은 제외
  const filteredHtml = exportLog(withSectionsProject, 'html', {
    query: 'in:잡담',
    includeSceneToc: true,
  });
  assert.ok(filteredHtml.includes('<details id="section-1-1" class="scene-section" open>'));
  assert.ok(filteredHtml.includes('서재 수색'));
  assert.ok(!filteredHtml.includes('보스전'));

  // 섹션 수동 삭제
  const afterManualRemove = removeSection(sections, scenes, blocks, sec1Res.added.id);
  assert.equal(afterManualRemove.length, 1);
  assert.equal(afterManualRemove[0].id, sec2Res.added.id);
});

test('섹션 고도화: 핸들 드래그 범위 조절·오류 차단, 접힘 상태 저장, 키보드 건너뛰기, 검색 자동 펼침 및 그룹 선택', () => {
  const proj = parse(
    JSON.stringify({
      title: '섹션 고도화 테스트',
      messages: [
        { type: 'normal', speaker: 'A', channelName: '메인', text: '1장-1' },
        { type: 'normal', speaker: 'B', channelName: '메인', text: '1장-2' },
        { type: 'normal', speaker: 'A', channelName: '메인', text: '1장-3' },
        { type: 'normal', speaker: 'B', channelName: '메인', text: '1장-4' },
        { type: 'normal', speaker: 'A', channelName: '메인', text: '1장-5' },
        { type: 'normal', speaker: 'GM', channelName: '메인', text: '2장-1' },
        { type: 'normal', speaker: 'B', channelName: '메인', text: '2장-2' },
      ],
    }),
    'adv-sections.json',
  );
  const blocks = proj.blocks;
  const s1 = addSceneForMessage([], blocks, blocks[0].id, '1장');
  const s2 = addSceneForMessage(s1.scenes, blocks, blocks[5].id, '2장');
  const scenes = s2.scenes;

  // 1장에 두 개 섹션 등록: secA = [1..2], secB = [4..4]
  const rA = addSectionFromSelection(
    [],
    scenes,
    blocks,
    blocks,
    new Set([blocks[1].id, blocks[2].id]),
    'A 섹션',
  );
  const rB = addSectionFromSelection(
    rA.sections,
    scenes,
    blocks,
    blocks,
    new Set([blocks[4].id]),
    'B 섹션',
  );
  assert.ok(rA.added && rB.added);
  let sections = rB.sections;

  // 1) 핸들 드래그 범위 조절: 정상 확장(secA 끝을 blocks[3]으로 이동)
  const validMove = moveSectionBoundary(
    sections,
    scenes,
    blocks,
    rA.added.id,
    'end',
    blocks[3].id,
  );
  assert.equal(validMove.error, null);
  assert.equal(validMove.updated?.endMessageId, blocks[3].id);
  sections = validMove.sections;

  // 2) 핸들 드래그 오류 차단: 다른 섹션(secB)과 겹침, 시작>끝 역전, 소속 장면(1장) 이탈
  const overlapMove = moveSectionBoundary(
    sections,
    scenes,
    blocks,
    rA.added.id,
    'end',
    blocks[4].id,
  );
  assert.ok(overlapMove.error?.includes('겹칩니다'));
  assert.equal(overlapMove.updated, null);

  const invertMove = moveSectionBoundary(
    sections,
    scenes,
    blocks,
    rB.added.id,
    'end',
    blocks[3].id,
  );
  assert.ok(invertMove.error);
  assert.equal(invertMove.updated, null);

  const crossSceneMove = moveSectionBoundary(
    sections,
    scenes,
    blocks,
    rB.added.id,
    'end',
    blocks[5].id,
  );
  assert.ok(crossSceneMove.error?.includes('장면을 벗어날 수 없습니다'));
  assert.equal(crossSceneMove.updated, null);

  // 3) 접힘 상태 토글 및 project.json 영속화
  sections = toggleSectionCollapsed(sections, scenes, blocks, rA.added.id);
  assert.equal(sections[0].collapsed, true);
  const savedProject = parse(
    JSON.stringify({ ...proj, scenes, sections }),
    'collapsed.project.json',
  );
  assert.equal(savedProject.sections?.[0].collapsed, true);
  assert.equal(savedProject.sections?.[1].collapsed, undefined);

  // 4) 접힌 섹션 타임라인 가시 목록 + 키보드 위/아래 건너뛰기 + 검색 시 자동 펼침
  const ranges = computeSectionRanges(sections, scenes, blocks);
  const timeline = buildVisibleTimelineWithCollapsedSections(blocks, ranges, false);
  // blocks[1..3]이 접혀 blocks[1] 요약 카드만 남고 blocks[2], blocks[3]은 숨겨짐
  assert.deepEqual(
    timeline.visibleBlocks.map((b) => b.id),
    [blocks[0].id, blocks[1].id, blocks[4].id, blocks[5].id, blocks[6].id],
  );
  assert.equal(timeline.collapsedSummaryByBlockId.get(blocks[1].id)?.totalCount, 3);
  // 펼쳐진 B 섹션(1개짜리)은 시작 핸들과 끝 핸들이 모두 표시됨
  assert.deepEqual(
    {
      start: timeline.sectionHandleByBlockId.get(blocks[4].id)?.showStartHandle,
      end: timeline.sectionHandleByBlockId.get(blocks[4].id)?.showEndHandle,
    },
    { start: true, end: true },
  );

  // 키보드 ↓ 탐색: blocks[0] -> blocks[1](접힌 섹션) -> blocks[4]로 내부 건너뜀
  const order = timeline.visibleBlocks.map((b) => b.id);
  const step1 = navigateMessages(order, blocks[0].id, new Set([blocks[0].id]), 'ArrowDown', false)!;
  assert.equal(step1.id, blocks[1].id);
  const step2 = navigateMessages(order, step1.id, step1.selected, 'ArrowDown', false)!;
  assert.equal(step2.id, blocks[4].id);
  const stepBack = navigateMessages(order, step2.id, step2.selected, 'ArrowUp', false)!;
  assert.equal(stepBack.id, blocks[1].id);

  // 접힌 요약 카드 선택 시 내부 메시지(blocks[1..3]) 전체가 선택 동기화되고, 해제 시 전체 해제됨
  const syncedSel = syncSelectionWithCollapsedSections(
    step1.selected,
    new Set(),
    timeline.collapsedSummaryByBlockId,
  );
  assert.deepEqual([...syncedSel], [blocks[1].id, blocks[2].id, blocks[3].id]);
  const syncedClear = syncSelectionWithCollapsedSections(
    step2.selected,
    syncedSel,
    timeline.collapsedSummaryByBlockId,
  );
  assert.deepEqual([...syncedClear], [blocks[4].id]);

  // 검색 중(forceExpandAll=true)에는 접힌 섹션도 모두 자동으로 펼쳐짐
  const searchTimeline = buildVisibleTimelineWithCollapsedSections(blocks, ranges, true);
  assert.equal(searchTimeline.visibleBlocks.length, blocks.length);
  assert.equal(searchTimeline.collapsedSummaryByBlockId.size, 0);

  // 펼치기 복원 시 collapsed 필드 제거
  const uncollapsed = setSectionCollapsed(sections, scenes, blocks, rA.added.id, false);
  assert.equal(uncollapsed[0].collapsed, undefined);

  // 5) 장면/섹션 카드 Ctrl+클릭(토글 추가/제외) 및 Shift+클릭(선택 갱신)
  const baseSel = new Set([blocks[0].id]);
  const ctrlAdd = applyGroupCardSelection(
    baseSel,
    [blocks[1].id, blocks[2].id],
    'toggle',
  );
  assert.equal(ctrlAdd.action, 'added');
  assert.deepEqual([...ctrlAdd.selected], [blocks[0].id, blocks[1].id, blocks[2].id]);

  const ctrlRemove = applyGroupCardSelection(
    ctrlAdd.selected,
    [blocks[1].id, blocks[2].id],
    'toggle',
  );
  assert.equal(ctrlRemove.action, 'removed');
  assert.deepEqual([...ctrlRemove.selected], [blocks[0].id]);

  const shiftReplace = applyGroupCardSelection(
    ctrlAdd.selected,
    [blocks[5].id, blocks[6].id],
    'replace',
  );
  assert.equal(shiftReplace.action, 'replaced');
  assert.deepEqual([...shiftReplace.selected], [blocks[5].id, blocks[6].id]);

  // 6) 세로 계층형 HTML 목차 출력 확인
  const tocHtml = exportLog({ ...proj, scenes, sections }, 'html', {
    includeSceneToc: true,
  });
  assert.ok(tocHtml.includes('2개 장면 · 2개 섹션'));
  assert.ok(tocHtml.includes('.scene-toc-list{list-style:none;margin:0;padding:6px 8px;display:flex;flex-direction:column;'));
});

import {
  computeLoupeDisplaySize,
  isLoupeKeyEvent,
  isTextEditingElement,
  resolveLoupeImageFromElements,
} from './imageLoupe.ts';

test('이미지 확대 보기(Q 홀드): 키 판별, 입력창 차단, 커서 아래 이미지/컨테이너 추출 및 크기 계산', () => {
  // 1) 물리 키(KeyQ, 한글 IME 상태 포함) 및 대소문자 Q 판별
  assert.equal(isLoupeKeyEvent({ code: 'KeyQ', key: 'ㅂ' }), true);
  assert.equal(isLoupeKeyEvent({ code: 'KeyQ', key: 'Q' }), true);
  assert.equal(isLoupeKeyEvent({ code: 'KeyE', key: 'e' }), false);

  // 2) 텍스트 입력창 포커스/대상 차단
  const fakeInput = {
    closest: (sel: string) => (sel.includes('input') ? fakeInput : null),
  } as unknown as Element;
  const fakeDiv = {
    closest: () => null,
  } as unknown as Element;
  assert.equal(isTextEditingElement(fakeInput), true);
  assert.equal(isTextEditingElement(fakeDiv), false);

  // 3) 직접 img 및 초상화 버튼 컨테이너에서 대상 추출
  const fakeImg = {
    tagName: 'IMG',
    currentSrc: 'https://example.com/face.png',
    naturalWidth: 128,
    naturalHeight: 128,
    classList: { contains: () => false },
    getAttribute: (name: string) => (name === 'data-loupe-label' ? '제타 · 웃음' : null),
  } as unknown as Element;
  const fakeOverlayImg = {
    tagName: 'IMG',
    currentSrc: 'https://example.com/overlay.png',
    classList: { contains: (c: string) => c === 'image-loupe-img' },
    getAttribute: () => null,
  } as unknown as Element;
  const hitDirect = resolveLoupeImageFromElements([fakeOverlayImg, fakeImg]);
  assert.deepEqual(hitDirect, {
    src: 'https://example.com/face.png',
    label: '제타 · 웃음',
    naturalWidth: 128,
    naturalHeight: 128,
  });

  const fakeFaceBtn = {
    tagName: 'BUTTON',
    matches: (sel: string) => sel.includes('.face-options button'),
    querySelector: () => fakeImg,
    getAttribute: () => null,
  } as unknown as Element;
  const hitNested = resolveLoupeImageFromElements([fakeFaceBtn]);
  assert.equal(hitNested?.src, 'https://example.com/face.png');
  assert.equal(hitNested?.label, '제타 · 웃음');

  // 4) 작은 초상화는 크게(320px), 큰 이미지는 뷰포트 내로 축소
  assert.deepEqual(computeLoupeDisplaySize(128, 128, 1280, 800), {
    width: 320,
    height: 320,
  });
  const largeFit = computeLoupeDisplaySize(2000, 1000, 1280, 800);
  assert.ok((largeFit.width ?? 0) <= 760);
  assert.ok((largeFit.height ?? 0) <= 592);
});

import {
  compileUserRegex,
  hasReplaceMatch,
  inlineHtml,
  transformBody, captureInfo, replacementTokens,
  validFormats,
  type Body,
} from './inline.ts';
test('형광펜은 배경색 대비를 적용하며 명시적으로 선택한 글자색은 안쪽에 유지한다', () => {
  const mark = { type: 'highlight' as const, start: 0, end: 2, value: '#112233' };
  assert.match(inlineHtml({ text: '성공', inlineFormats: [mark] }), /background-color:#112233;color:#ffffff/);
  const html = inlineHtml({
    text: '성공', inlineFormats: [{ ...mark, value: '#FFFFEE' },
    { type: 'color', start: 1, end: 2, value: '#AA4455' }]
  });
  assert.match(html, /background-color:#FFFFEE;color:#000000">성<span class="ld-color" style="color:#AA4455">공/);
  const decoHtml = inlineHtml({
    text: '중요',
    inlineFormats: [
      { type: 'underline', start: 0, end: 2 },
      { type: 'strike', start: 0, end: 2 },
      { type: 'color', start: 0, end: 2, value: '#FF5555' },
    ],
  });
  assert.equal(
    decoHtml,
    '<span class="ld-color" style="color:#FF5555"><u class="ld-underline"><s class="ld-strike">중요</s></u></span>',
  );
  const hlDecoHtml = inlineHtml({
    text: '강조',
    inlineFormats: [
      { type: 'underline', start: 0, end: 2 },
      { type: 'highlight', start: 0, end: 2, value: '#FFFFEE' },
    ],
  });
  assert.equal(
    hlDecoHtml,
    '<span class="ld-highlight" style="background-color:#FFFFEE;color:#000000"><u class="ld-underline">강조</u></span>',
  );
});
import { fromDoc, toDoc, selectionFormats, addSelectionFormats, schema } from './richDocument.ts';
import { EditorState, TextSelection } from 'prosemirror-state';
import { history, undo } from 'prosemirror-history';

test('겹친 서식을 한 번에 반복하고 기존 밑줄을 보존하며 한 번에 되돌린다', () => {
  const doc = toDoc({ text: '원문대상', inlineFormats: [
    { type: 'bold', start: 0, end: 1 },
    { type: 'shake', start: 0, end: 2 },
    { type: 'color', start: 0, end: 2, value: '#FF3333' },
    { type: 'underline', start: 2, end: 4 },
    { type: 'wave', start: 2, end: 4 },
  ] });
  const marks = selectionFormats(doc, 0, 2);
  assert.equal(marks.length, 3);
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 4), plugins: [history()] });
  state = state.apply(addSelectionFormats(state.tr, marks));
  const applied = selectionFormats(state.doc, 2, 4);
  assert.deepEqual(applied.map(m => m.type.name).sort(), ['bold', 'color', 'shake', 'underline']);
  assert.equal(schema.marks.color.isInSet(applied)?.attrs.value, '#FF3333');
  assert.ok(addSelectionFormats(state.tr, marks).doc.eq(state.doc));
  assert.ok(undo(state, tr => { state = state.apply(tr); }));
  assert.ok(state.doc.eq(doc));
});

test('서식 복사에서 충돌하는 색과 모션은 제외하고 방점 적용 시 겹친 루비 전체를 제거한다', () => {
  const doc = toDoc({ text: '가나다라', inlineFormats: [
    { type: 'color', start: 0, end: 1, value: '#FF3333' },
    { type: 'color', start: 1, end: 2, value: '#000000' },
    { type: 'wave', start: 0, end: 1 },
    { type: 'shake', start: 1, end: 2 },
    { type: 'emphasis', start: 0, end: 2 },
    { type: 'ruby', start: 2, end: 4, value: '읽기' },
  ] });
  const marks = selectionFormats(doc, 0, 2);
  assert.deepEqual(marks.map(m => m.type.name), ['emphasis']);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 3) });
  const result = addSelectionFormats(state.tr, marks).doc;
  assert.deepEqual(selectionFormats(result, 2, 3), marks);
  assert.deepEqual(selectionFormats(result, 3, 4), []);
});

test('모든 팔레트 색상은 본문 편집을 마쳐도 색상 서식으로 유지된다', () => {
  for (const value of new Set([...palette, ...quickPalette])) {
    for (const type of ['color', 'highlight', 'outline'] as const) {
      const body = { text: '글', inlineFormats: [{ start: 0, end: 1, type, value }] };
      assert.deepEqual(fromDoc(toDoc(body)), body);
    }
  }
});

test('루비와 겹친 기존 방점은 양끝만 남고 새 반복 효과는 정적 출력에서 해제된다', () => {
  const body: Body = {
    text: '가나다라', inlineFormats: [
      { type: 'emphasis', start: 0, end: 4 }, { type: 'ruby', start: 1, end: 3, value: '읽기' }
    ]
  };
  assert.deepEqual(validFormats(body).map(f => [f.type, f.start, f.end]), [
    ['emphasis', 0, 1], ['ruby', 1, 3], ['emphasis', 3, 4]
  ]);
});

test('제거한 효과는 무시하고 원문과 함께 적용한 일반 서식은 보존한다', () => {
  const bold = { type: 'bold', start: 0, end: 2 };
  for (const type of ['sob', 'echo', 'pulse', 'hesitate', 'press', 'offset', 'twitch', 'abyss', 'heartbeat', 'crimson', 'shiver', 'float', 'breath', 'twist', 'flame', 'reverb', 'sink', 'pressure', 'frost', 'nostalgia', 'whisper', 'teary', 'warm', 'timid', 'ghost', 'firm']) {
    const body = { text: '안녕', inlineFormats: [bold, { type, start: 0, end: 2 }] } as Body;
    assert.equal(inlineHtml(body), '<strong class="ld-bold">안녕</strong>');
  }
});

test('테마 전환은 전역 사용자 설정과 카드를 유지하고 HTML 헤더만 테마에 맞춘다', () => {
  const p = parse(JSON.stringify({
    messages: [
      { speaker: '아델', text: '열어볼게요', channel: '메인' },
      { type: 'system', text: '성공' },
    ]
  }), 'theme.json');
  const classic = exportLog(p, 'html');
  assert.match(classic, /class="avatar-spacer"/);
  assert.doesNotMatch(classic, /class="system-tag"/);
  const styles = defaultProjectStyles();
  styles.cards.push(createStyleCard({ name: '지문' }));
  styles.global.titleColor = '#123456';
  styles.global = switchBaseTheme(styles.global, 'log-director');
  assert.equal(styles.global.pageBgColor, '#0F141A');
  assert.equal(styles.global.titleColor, '#123456');
  assert.deepEqual(parseStylesConfig(exportStylesConfig(styles)), styles);
  const saved = parse(JSON.stringify({ ...p, styles }), 'theme.project.json');
  const html = exportLog(saved, 'html');
  assert.match(html, /class="avatar avatar-placeholder"[^>]*>아<\/span>/);
  assert.match(html, /class="system-tag">SYSTEM/);
  assert.match(html, /font-size:14.5px;line-height:1.55/);
  const restored = switchBaseTheme(styles.global, 'ccfolia');
  assert.equal(restored.pageBgColor, '#121212');
  assert.equal(restored.titleColor, '#123456');
});

test('판정의 마지막 색상 해제 후 저장하고 다시 열어도 이전 색상이 되살아나지 않는다', () => {
  const color = { type: 'color', start: 0, end: 2, value: '#FF0000' };
  const p = parse(JSON.stringify({
    messages: [
      { speaker: 'GM', text: '판정', inlineFormats: [color], diceResult: '성공', diceFormats: [color] },
      { type: 'system', text: '안내', diceResult: '성공', diceFormats: [color] },
    ]
  }), 'roll.json');
  const [original, other] = p.blocks;
  const draft = { ...original };
  delete draft.diceFormats;
  const edited = saveEditedBlock(p, draft);
  assert.equal(edited.blocks[1], other);
  assert.deepEqual(original.diceFormats, [color]);
  const saved = parse(JSON.stringify(edited), 'roll.project.json');
  assert.equal(saved.blocks[0].diceFormats, undefined);
  assert.deepEqual(saved.blocks[0].inlineFormats, [color]);
  assert.match(exportLog(saved, 'html'), /class="roll-result">성공<\/span>/);
  const json = JSON.parse(exportLog(saved, 'json', { includeFormats: true }));
  assert.equal('diceFormats' in json.messages[0], false);
  assert.deepEqual(json.messages[1].diceFormats, [color]);
});

test('판정 서식은 병합, 분할, 일괄 편집, 프로젝트와 내보내기에서 본문과 독립적이다', () => {
  const diceFormats = [
    { type: 'bold' as const, start: 0, end: 2 },
    { type: 'wave' as const, start: 0, end: 2 },
  ];
  const raw = JSON.stringify({
    messages: [
      { speaker: 'GM', text: '첫째' },
      { speaker: 'GM', text: '둘째', diceResult: '성공 <42>', diceFormats },
    ]
  });
  const p = parse(raw, 'roll.json');
  const [merged] = mergeConsecutive(p.blocks);
  assert.deepEqual(merged.diceFormats, diceFormats);
  const [first, second] = splitBlock(merged, 'newline');
  assert.deepEqual(first.diceFormats, diceFormats);
  assert.equal(second.diceFormats, undefined);
  const bulk = createBulkEditState(p.blocks[1].id, new Set(p.blocks.map(b => b.id)), p.blocks[1]);
  const next = applyBulkEditToProject(p, { ...bulk, diceMode: 'set' });
  const saved = parse(JSON.stringify(next), 'dice.project.json');
  assert.deepEqual(saved.blocks[0].diceFormats, diceFormats);
  assert.equal(saved.original[0].raw, raw);
  assert.match(exportLog(saved, 'html'), /class="ld-wave"/);
  const plain = exportLog(saved, 'html', { inlineMotion: false });
  assert.doesNotMatch(plain, /ld-wave/);
  assert.match(plain, /<strong class="ld-bold">성공<\/strong> &lt;42&gt;/);
  assert.equal(parse(exportLog(saved, 'html'), 'roll.html').blocks[0].diceResult, '성공 <42>');
  assert.match(exportLog(saved, 'md'), /\*\*성공\*\*/);
  assert.equal(JSON.parse(exportLog(saved, 'json')).messages[1].diceFormats, undefined);
  assert.deepEqual(JSON.parse(exportLog(saved, 'json', { includeFormats: true })).messages[0].diceFormats, diceFormats);
  assert.equal(applyBulkEditToProject(next, { ...bulk, diceMode: 'remove' }).blocks[1].diceFormats, undefined);
});

test('반복 효과의 편집 왕복과 정적 HTML 출력', () => {
  for (const type of ['shake', 'glitch', 'wave', 'chill', 'leap', 'wet', 'flicker'] as const) {
    const effect: Body = { text: '안녕', inlineFormats: [{ type, start: 0, end: 2 }] };
    assert.deepEqual(fromDoc(toDoc(effect)), effect);
    assert.ok(inlineHtml(effect).includes('ld-' + type));
    if (['shake', 'glitch', 'flicker'].includes(type)) {
      assert.equal(inlineHtml(effect), '<span class="ld-' + type + '">안녕</span>');
    } else {
      const delays = inlineHtml(effect).match(/animation-delay:-\d+ms/g);
      assert.equal(new Set(delays).size, 2);
    }
    assert.equal(inlineHtml(effect, false), '안녕');
  }
});

test('서식 문서와 UTF-16 범위 왕복, 중첩된 루비와 이모지 보존', () => {
  const body: Body = {
    text: '비밀🌙\n꿈',
    inlineFormats: [
      { type: 'ruby', start: 0, end: 2, value: '시크릿' },
      { type: 'bold', start: 0, end: 4 },
      { type: 'italic', start: 1, end: 6 },
      { type: 'color', start: 2, end: 4, value: '#dd00aa' },
    ],
  };
  assert.deepEqual(fromDoc(toDoc(body)), body);
  assert.equal(inlineHtml(body).match(/<rt>/g)?.length, 1);
  assert.ok(inlineHtml(body).includes('<rt>시크릿</rt>'));
  assert.equal(fromDoc(toDoc({ text: '' })).text, '');
});

test('반복 치환, 부분 겹침, 삭제, 앞뒤 추가에서 서식 범위 이동', () => {
  const body: Body = {
    text: 'aa aa aa',
    inlineFormats: [
      { type: 'bold', start: 3, end: 5 },
      { type: 'italic', start: 1, end: 7 },
      { type: 'ruby', start: 0, end: 1, value: 'A' },
    ],
  };
  const changed = transformBody(body, 'aa', '나무들', '[', ']');
  assert.equal(changed.text, '[나무들 나무들 나무들]');
  assert.deepEqual(changed.inlineFormats, [
    { type: 'italic', start: 4, end: 5 },
    { type: 'italic', start: 8, end: 9 },
  ]);
  assert.deepEqual(transformBody(body, 'aa', '').inlineFormats, [
    { type: 'italic', start: 0, end: 1 },
    { type: 'italic', start: 1, end: 2 },
  ]);
});

test('병합 구분자와 공백을 반영해 분할하며 루비 중간 절단 시 주석만 제외', () => {
  const a = {
    id: 'a',
    text: '가',
    diceResult: '',
    inlineFormats: [{ type: 'italic' as const, start: 0, end: 1 }],
  };
  const b = {
    id: 'b',
    text: '비밀',
    diceResult: '',
    inlineFormats: [
      { type: 'ruby' as const, start: 0, end: 2, value: '읽기' },
      { type: 'bold' as const, start: 0, end: 2 },
    ],
  };
  const [both] = mergeConsecutive([a, b], undefined, '\n\n');
  assert.equal(both.inlineFormats?.[1].start, 3);
  assert.deepEqual(splitBlock(both, 'doubleNewline')[1].inlineFormats, b.inlineFormats);
  for (const part of splitBlock(b, 1))
    assert.deepEqual(part.inlineFormats, [{ type: 'bold', start: 0, end: 1 }]);
  const quoted = {
    ...a,
    text: '"가"  "가"',
    inlineFormats: [{ type: 'glow' as const, start: 6, end: 7 }],
  };
  assert.equal(splitBlock(quoted, 'quote')[1].inlineFormats?.[0].start, 1);
});

test('일괄 편집과 치환, 프로젝트 저장 및 네 출력 형식의 서식 정책', () => {
  const raw = JSON.stringify({ messages: [{ type: 'system', text: '비밀' }] });
  const project = parse(raw, 'demo.json');
  const b = project.blocks[0];
  b.inlineFormats = [
    { type: 'bold', start: 0, end: 2 },
    { type: 'glitch', start: 0, end: 2 },
  ];
  const ids = new Set([b.id]);
  const replaced = replaceBlocks(project, ids, '비밀', '알림문');
  assert.deepEqual(replaced.blocks[0].inlineFormats, []);
  const bulk = createBulkEditState(b.id, ids, b);
  const next = applyBulkEditToProject(project, {
    ...bulk,
    textPrefix: '(',
    textSuffix: ')',
    replaceFind: '비밀',
    replaceTo: '알림문',
    replaceFormats: [{type: 'bold', start: 0, end: 3}, {type: 'glitch', start: 0, end: 3}],
  });
  assert.equal(next.blocks[0].text, '(알림문)');
  assert.deepEqual(next.blocks[0].inlineFormats?.[0], { type: 'bold', start: 1, end: 4 });
  const reopened = parse(JSON.stringify(next), 'x.project.json');
  assert.deepEqual(reopened.blocks[0].inlineFormats, next.blocks[0].inlineFormats);
  assert.equal(reopened.original[0].raw, raw);
  const html = exportLog(reopened, 'html');
  assert.match(html, /class="ld-glitch"/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(exportLog(reopened, 'html', { inlineMotion: false }), /ld-glitch/);
  assert.match(exportLog(reopened, 'txt'), /\(알림문\)/);
  assert.match(exportLog(reopened, 'md'), /\*\*알림문\*\*/);
  assert.ok(!('inlineFormats' in JSON.parse(exportLog(reopened, 'json')).messages[0]));
  const json = exportLog(reopened, 'json', { includeFormats: true });
  assert.deepEqual(
    parse(json, 'demo.json').blocks[0].inlineFormats,
    next.blocks[0].inlineFormats,
  );
  assert.ok(!('speaker' in JSON.parse(json).messages[0]));
});

test('손상된 범위 및 잘못된 색상 제거, 본문과 루비 HTML 이스케이프', () => {
  const body: Body = {
    text: '<img>',
    inlineFormats: [
      { type: 'color', start: 0, end: 2, value: 'red;display:none' },
      { type: 'bold', start: -1, end: 4 },
      { type: 'italic', start: 1, end: 30 },
      { type: 'ruby', start: 0, end: 5, value: '</rt><script>' },
    ],
  };
  assert.equal(validFormats(body).length, 1);
  assert.doesNotMatch(inlineHtml(body), /<img|<script|display:none/);
  assert.match(inlineHtml(body), /&lt;img&gt;/);
});

test('젖음 효과는 결합 이모지를 한 글자로 출력하고 애니메이션 해제 시 원문만 유지한다', () => {
  const text = '🌙👨‍👩‍👧‍👦별';
  const body: Body = {
    text,
    inlineFormats: [{ type: 'wet', start: 0, end: text.length }],
  };
  assert.equal(inlineHtml(body).match(/animation-delay/g)?.length, 3);
  assert.equal(inlineHtml(body, false), text);
});

test('크기와 정적 서식은 프로젝트, 편집 문서, 애니메이션 없는 HTML에서 유지된다', () => {
  const p = parse(JSON.stringify({ messages: [{ text: '한밤', type: 'system' }] }), 'x.json');
  const types = ['large', 'emphasis', 'outline'] as const;
  const formats = types.map((type) => ({ type, start: 0, end: 2 }));
  p.blocks[0].inlineFormats = formats;
  const project = parse(JSON.stringify(p), 'x.project.json');
  assert.deepEqual(fromDoc(toDoc(project.blocks[0])).inlineFormats, formats);
  const html = exportLog(project, 'html', { inlineMotion: false });
  for (const type of types) assert.ok(html.includes(`class="ld-${type}"`));
  assert.match(inlineHtml({ text: '색', inlineFormats: [{ type: 'outline', start: 0, end: 1, value: '#fa1010' }] }), /--ld-outline:#fa1010/);
  const shake: Body = { text: '쾅', inlineFormats: [{ type: 'shake', start: 0, end: 1 }] };
  assert.match(inlineHtml(shake), /ld-shake/);
  assert.equal(inlineHtml(shake, false), '쾅');
  const small = { type: 'small' as const, start: 0, end: 2 };
  assert.deepEqual(validFormats({ text: '한밤', inlineFormats: [small, ...formats] }),
    [small, ...formats.slice(1)]);
});

test('신규 정적 톤 효과와 감정 모션 효과의 편집 왕복 및 HTML 출력', () => {
  const staticEffects = ['fadeout', 'haze', 'spaced'] as const;
  for (const type of staticEffects) {
    const body: Body = { text: '여운', inlineFormats: [{ type, start: 0, end: 2 }] };
    assert.deepEqual(fromDoc(toDoc(body)), body);
    assert.equal(inlineHtml(body, false), `<span class="ld-${type}">여운</span>`);
  }
  const innerBody: Body = { text: '여운 속', inlineFormats: [{ type: 'inner', start: 0, end: 4 }] };
  assert.deepEqual(fromDoc(toDoc(innerBody)), innerBody);
  assert.equal(
    inlineHtml(innerBody, false),
    '<span class="ld-inner"><span class="ld-glyph">여</span><span class="ld-glyph">운</span> <span class="ld-glyph">속</span></span>',
  );

  const glyphMotions = ['wave', 'chill', 'wet', 'leap'] as const;
  const phraseMotions = ['shake', 'flicker'] as const;
  for (const type of [...glyphMotions, ...phraseMotions]) {
    const body: Body = { text: '감정', inlineFormats: [{ type, start: 0, end: 2 }] };
    assert.deepEqual(fromDoc(toDoc(body)), body);
    const html = inlineHtml(body, true);
    assert.ok(html.includes(`ld-${type}`));
    if ((glyphMotions as readonly string[]).includes(type)) {
      const delays = html.match(/animation-delay:-\d+ms/g);
      assert.equal(new Set(delays).size, 2);
    } else {
      assert.equal(html, `<span class="ld-${type}">감정</span>`);
    }
    assert.equal(inlineHtml(body, false), '감정');
  }
});

test('정규식 검색(regex:, -regex:): 따옴표·백슬래시·플래그·칩 왕복 및 실시간 입력 보정', () => {
  const noPunctQuote: Block = {
    id: 'm1',
    characterId: null,
    speaker: '제타',
    text: '"안녕"',
    diceResult: '',
    channel: '메인',
    sourceType: 'normal',
  };
  const withPunctQuote: Block = {
    id: 'm2',
    characterId: null,
    speaker: '제타',
    text: '"안녕."',
    diceResult: '',
    channel: '메인',
    sourceType: 'normal',
  };
  const diceAndSlash: Block = {
    id: 'm3',
    characterId: null,
    speaker: 'GM',
    text: '경로 C:\\logs\\session_01',
    diceResult: '1D100<=45 크리티컬',
    channel: '메인',
    sourceType: 'normal',
  };

  // 1) 큰따옴표로 끝나고 문장부호가 없는 대사: 이스케이프 없는 따옴표 패턴과 칩 직렬화 왕복
  const predUnquoted = compileQuery('regex:[^.!?…"]"$');
  assert.equal(predUnquoted(noPunctQuote), true);
  assert.equal(predUnquoted(withPunctQuote), false);
  assert.equal(predUnquoted(diceAndSlash), false);

  const chipParsed = parseQueryToChipsAndText('from:제타 regex:[^.!?…"]"$');
  assert.equal(chipParsed.chips.length, 2);
  assert.deepEqual(formatChipDisplay(chipParsed.chips[1]), {
    icon: '.*',
    label: '[^.!?…"]"$',
  });
  const serialized = chipParsed.chips.map(formatChipToken).join(' ');
  const predRoundTrip = compileQuery(sanitizeLiveQuery(serialized));
  assert.equal(predRoundTrip(noPunctQuote), true);
  assert.equal(predRoundTrip(withPunctQuote), false);

  // 2) 백슬래시(\d+, \\) 및 제외(-regex:), /패턴/플래그(i, m) 문법 검증
  assert.equal(compileQuery('regex:\\d+')(diceAndSlash), true);
  assert.equal(compileQuery('regex:\\d+')(noPunctQuote), false);
  assert.equal(compileQuery('-regex:\\d+')(noPunctQuote), true);
  assert.equal(compileQuery('regex:\\\\')(diceAndSlash), true);
  assert.equal(compileQuery('regex:\\\\')(noPunctQuote), false);

  const slashChip = formatChipToken({ key: 'regex', value: '\\\\', negative: false });
  assert.equal(compileQuery(sanitizeLiveQuery(slashChip))(diceAndSlash), true);
  assert.equal(compileQuery(sanitizeLiveQuery(slashChip))(noPunctQuote), false);

  assert.equal(compileQuery('regex:/1d100/i')(diceAndSlash), true);
  assert.equal(compileQuery('regex:1d100')(diceAndSlash), false);

  // 3) 미완성 정규식은 sanitizeLiveQuery에서 건너뛰고, compileQuery 직접 호출 시에는 오류 발생
  assert.equal(sanitizeLiveQuery('from:제타 regex:['), 'from:제타');
  assert.throws(() => compileQuery('regex:['), /잘못된 정규식/);
  assert.throws(() => compileUserRegex('(unclosed'), /잘못된 정규식/);
});

test('정규식 치환: 캡처 그룹($1, $<name>), 줄바꿈(\\n), 0길이 매칭 및 인라인 서식 범위 보존', () => {
  const raw = JSON.stringify({
    messages: [
      { speaker: 'A', text: '"안녕"', channel: '메인' },
      { speaker: 'B', text: '"반가워!"', channel: '메인' },
      { speaker: 'C', text: 'HP 12 / MP 345', channel: '메인' },
    ],
  });
  const project = parse(raw, 'regex-replace.json');
  project.blocks[0].inlineFormats = [{ type: 'bold', start: 1, end: 3 }];
  project.blocks[2].inlineFormats = [
    { type: 'bold', start: 3, end: 5 },
    { type: 'italic', start: 8, end: 14 },
  ];
  const allIds = new Set(project.blocks.map((b) => b.id));

  // 1) 문장부호 없이 큰따옴표로 끝나는 대사에만 마침표 추가 + 서식 보존
  assert.equal(hasReplaceMatch(project.blocks[0].text, '([^.!?…"])$', false), false);
  assert.equal(hasReplaceMatch(project.blocks[0].text, '([^.!?…"])"$', true), true);
  assert.equal(hasReplaceMatch(project.blocks[1].text, '([^.!?…"])"$', true), false);

  const punctuated = replaceBlocks(project, allIds, '([^.!?…"])"$', '$1."', true);
  assert.equal(punctuated.blocks[0].text, '"안녕."');
  assert.equal(punctuated.blocks[1].text, '"반가워!"');
  // '녕"' 부분(index 2..4)이 치환되었으므로 [1, 3)('안녕') 중 완전히 덮이지 않은 끝 경계는 [1, 2)('안')만 유지
  assert.deepEqual(punctuated.blocks[0].inlineFormats, [
    { type: 'bold', start: 1, end: 2 },
  ]);

  // 2) 가변 길이 숫자 캡처 치환 + 일치 범위의 서식 초기화
  const numbered = replaceBlocks(
    project,
    new Set([project.blocks[2].id]),
    '(?<num>\\d+)',
    '[$<num>]',
    true,
  );
  assert.equal(numbered.blocks[2].text, 'HP [12] / MP [345]');
  assert.deepEqual(numbered.blocks[2].inlineFormats, [
    { type: 'italic', start: 10, end: 13 },
  ]);

  // 3) 0길이 매칭(^, $)과 \n 줄바꿈 이스케이프 및 일괄 편집 정규식 치환
  const zeroStart = transformBody(
    { text: '대사', inlineFormats: [{ type: 'bold', start: 0, end: 2 }] },
    '^',
    '> ',
    '',
    '',
    true,
  );
  assert.equal(zeroStart.text, '> 대사');
  assert.deepEqual(zeroStart.inlineFormats, [{ type: 'bold', start: 2, end: 4 }]);

  const zeroEnd = transformBody(
    { text: '대사', inlineFormats: [{ type: 'bold', start: 0, end: 2 }] },
    '$',
    '!',
    '',
    '',
    true,
  );
  assert.equal(zeroEnd.text, '대사!');
  assert.deepEqual(zeroEnd.inlineFormats, [{ type: 'bold', start: 0, end: 2 }]);

  const bulk = createBulkEditState(project.blocks[2].id, new Set([project.blocks[2].id]), project.blocks[2]);
  const bulkReplaced = applyBulkEditToProject(project, {
    ...bulk,
    textPrefix: '(',
    textSuffix: ')',
    replaceFind: '\\s*/\\s*',
    replaceTo: '\\n',
    replaceRegex: true,
  });
  assert.equal(bulkReplaced.blocks[2].text, '(HP 12\nMP 345)');
});

import {
  isProjectJsonText,
  openFileWithFileSystem,
  saveProjectWithFileSystem,
  serializeProjectForSave,
  suggestProjectFilename,
  type FileSystemFileHandleLike,
} from './fileSystemAccess.ts';

test('파일 시스템 직접 연결(Ctrl+S 덮어쓰기 · Ctrl+Shift+S 다른 이름으로 저장 · 원본 입력 파일 보호 · 폴백)', async () => {
  // 1) 프로젝트 JSON만 덮어쓰기 연결을 허용하고 원본/내보내기 JSON·HTML·TXT는 거부
  assert.equal(
    isProjectJsonText('\uFEFF{"format":"log-director","version":1,"title":"A","original":[],"blocks":[]}'),
    true,
  );
  assert.equal(
    isProjectJsonText('{"format":"log-studio","version":1,"title":"A","original":[],"blocks":[]}'),
    true,
  );
  assert.equal(
    isProjectJsonText('{"messages":[{"speaker":"GM","text":"시작"}]}'),
    false,
  );
  assert.equal(
    isProjectJsonText('{"title":"완성본","messageCount":1,"messages":[]}'),
    false,
  );
  assert.equal(isProjectJsonText('<html><body>로그</body></html>'), false);

  // 2) Windows 파일명 금지 문자 치환 및 직렬화 식별자 검증
  assert.equal(suggestProjectFilename('1부: 안개/비밀?'), '1부_ 안개_비밀_.project.json');
  assert.equal(suggestProjectFilename(''), 'log.project.json');
  assert.equal(suggestProjectFilename('session.project.json'), 'session.project.json');

  const demoProj = parse(
    JSON.stringify({ messages: [{ speaker: 'A', text: '안녕' }] }),
    'raw.json',
  );
  const savedText = serializeProjectForSave(demoProj);
  assert.equal(JSON.parse(savedText).format, 'log-director');
  assert.equal(JSON.parse(savedText).original.length, 1);
  const strippedText = serializeProjectForSave({
    ...demoProj,
    display: { ...defaultDisplay, preserveOriginals: false },
  });
  assert.deepEqual(JSON.parse(strippedText).original, []);

  // 3) 가상 핸들 생성 도우미
  const makeMockHandle = (
    name: string,
    initialText = '',
    perm: PermissionState = 'granted',
  ): FileSystemFileHandleLike & { written: string[]; requestCalls: number } => {
    let current = initialText;
    let state: PermissionState = perm;
    const handle = {
      name,
      written: [] as string[],
      requestCalls: 0,
      async getFile() {
        return {
          name,
          async text() {
            return current;
          },
        };
      },
      async queryPermission() {
        return state;
      },
      async requestPermission() {
        handle.requestCalls += 1;
        state = 'granted';
        return state;
      },
      async createWritable() {
        let buf = '';
        return {
          async write(data: string | Blob | BufferSource) {
            buf += String(data);
          },
          async close() {
            current = buf;
            handle.written.push(buf);
          },
        };
      },
    };
    return handle;
  };

  // 4) 열기: 프로젝트 파일은 핸들 연결, 원본 코코포리아 JSON은 핸들 null(원본 보호)
  const projHandle = makeMockHandle('ep1.project.json', savedText);
  const openedProj = await openFileWithFileSystem({
    showOpenFilePicker: async () => [projHandle],
  });
  assert.equal(openedProj.status, 'opened');
  if (openedProj.status === 'opened') {
    assert.equal(openedProj.isProjectFile, true);
    assert.equal(openedProj.handle, projHandle);
  }

  const rawHandle = makeMockHandle(
    'ccfolia_raw.json',
    '{"messages":[{"speaker":"GM","text":"원본"}]}',
  );
  const openedRaw = await openFileWithFileSystem({
    showOpenFilePicker: async () => [rawHandle],
  });
  assert.equal(openedRaw.status, 'opened');
  if (openedRaw.status === 'opened') {
    assert.equal(openedRaw.isProjectFile, false);
    assert.equal(openedRaw.handle, null);
  }

  // 5) 저장 흐름: 최초 저장(picker) -> Ctrl+S 덮어쓰기(overwrite, picker 호출 없음) -> Ctrl+Shift+S(새 핸들 전환)
  let pickerCount = 0;
  const firstTarget = makeMockHandle('first.project.json', '', 'prompt');
  const secondTarget = makeMockHandle('second.project.json', '');
  const downloads: Array<{ name: string; content: string }> = [];
  const fallback = (content: string, fileName: string) => {
    downloads.push({ name: fileName, content });
  };
  const pickerEnv = {
    showSaveFilePicker: async () => {
      pickerCount += 1;
      return pickerCount === 1 ? firstTarget : secondTarget;
    },
  };

  // 최초 Ctrl+S (핸들 없음 -> 탐색기 선택 후 연결)
  const r1 = await saveProjectWithFileSystem({
    content: '{"v":1}',
    suggestedName: 'first.project.json',
    handle: null,
    saveAs: false,
    env: pickerEnv,
    fallbackDownload: fallback,
  });
  assert.equal(r1.status, 'saved');
  if (r1.status !== 'saved') throw new Error('expected saved');
  assert.equal(r1.method, 'picker');
  assert.equal(r1.handle, firstTarget);
  assert.equal(pickerCount, 1);
  assert.equal(firstTarget.requestCalls, 1);
  assert.deepEqual(firstTarget.written, ['{"v":1}']);

  // 두 번째 Ctrl+S (연결된 핸들에 즉시 덮어쓰기 — picker 재호출 없음)
  const r2 = await saveProjectWithFileSystem({
    content: '{"v":2}',
    suggestedName: 'first.project.json',
    handle: r1.handle,
    saveAs: false,
    env: pickerEnv,
    fallbackDownload: fallback,
  });
  assert.equal(r2.status, 'saved');
  if (r2.status !== 'saved') throw new Error('expected saved');
  assert.equal(r2.method, 'overwrite');
  assert.equal(r2.handle, firstTarget);
  assert.equal(pickerCount, 1);
  assert.deepEqual(firstTarget.written, ['{"v":1}', '{"v":2}']);

  // Ctrl+Shift+S (다른 이름으로 저장 — 새 핸들로 전환)
  const r3 = await saveProjectWithFileSystem({
    content: '{"v":3}',
    suggestedName: 'second.project.json',
    handle: r2.handle,
    saveAs: true,
    env: pickerEnv,
    fallbackDownload: fallback,
  });
  assert.equal(r3.status, 'saved');
  if (r3.status !== 'saved') throw new Error('expected saved');
  assert.equal(r3.method, 'picker');
  assert.equal(r3.handle, secondTarget);
  assert.equal(pickerCount, 2);
  assert.deepEqual(secondTarget.written, ['{"v":3}']);
  assert.equal(downloads.length, 0);

  // 6) 사용자 취소(AbortError) 및 미지원 환경 다운로드 폴백
  const cancelRes = await saveProjectWithFileSystem({
    content: '{"v":4}',
    suggestedName: 'x.project.json',
    handle: null,
    saveAs: false,
    env: {
      showSaveFilePicker: async () => {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        throw err;
      },
    },
    fallbackDownload: fallback,
  });
  assert.equal(cancelRes.status, 'cancelled');
  assert.equal(downloads.length, 0);

  const fallbackRes = await saveProjectWithFileSystem({
    content: '{"v":5}',
    suggestedName: 'fallback.project.json',
    handle: null,
    saveAs: false,
    env: {},
    fallbackDownload: fallback,
  });
  assert.equal(fallbackRes.status, 'saved');
  if (fallbackRes.status === 'saved') {
    assert.equal(fallbackRes.method, 'download');
    assert.equal(fallbackRes.handle, null);
  }
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].name, 'fallback.project.json');
});

test('내보내기 다중 OR 필터(compileQueryUnion 및 exportLog filters 옵션)', () => {
  const proj = parse(
    JSON.stringify({
      messages: [
        { speaker: '제타', text: '전투 개시', channelName: '메인' },
        { speaker: '알파', text: '잡담 중', channelName: '잡담' },
        { speaker: 'GM', text: '판정 성공', diceResult: '1D100<=50', channelName: '메인' },
        { type: 'system', text: '시스템 알림', channelName: '시스템' },
      ],
    }),
    'or-export.json',
  );

  // 1) 빈 목록/유효하지 않은 필터만 있으면 null 반환
  assert.equal(compileQueryUnion([], proj.characters, proj.scenes, proj.blocks), null);
  assert.equal(
    compileQueryUnion(['   ', 'invalid:field'], proj.characters, proj.scenes, proj.blocks),
    null,
  );

  // 2) 여러 필터를 OR(합집합)로 결합해 원래 순서를 유지하며 중복 없이 추출
  const jsonOut = JSON.parse(
    exportLog(proj, 'json', {
      filters: ['from:제타', 'is:dice'],
    }),
  );
  assert.deepEqual(
    jsonOut.messages.map((m: { text: string }) => m.text),
    ['전투 개시', '판정 성공'],
  );

  // 3) filters + query 함께 전달 시 합집합(OR)으로 결합, 겹치는 항목 중복 제거
  const combinedOut = JSON.parse(
    exportLog(proj, 'json', {
      filters: ['from:제타', 'in:메인'],
      query: 'is:system',
    }),
  );
  assert.deepEqual(
    combinedOut.messages.map((m: { text: string }) => m.text),
    ['전투 개시', '판정 성공', '시스템 알림'],
  );

  // 4) 유효한 필터인데 일치 결과가 0건이면 전체를 반환하지 않고 0건으로 출력
  const emptyOut = JSON.parse(
    exportLog(proj, 'json', {
      filters: ['from:존재하지않는화자'],
    }),
  );
  assert.equal(emptyOut.messageCount, 0);
  assert.deepEqual(emptyOut.messages, []);

  // 5) TXT/HTML 포맷에도 동일하게 적용
  const txtOut = exportLog(proj, 'txt', { filters: ['from:알파', 'is:system'] });
  assert.ok(txtOut.includes('잡담 중'));
  assert.ok(txtOut.includes('시스템 알림'));
  assert.ok(!txtOut.includes('전투 개시'));
});

test('메시지 복제(cloneBlockForPaste · insertClonedBlocks): 새 ID, 원본 위치 제거, 시스템 speaker 미생성, 깊은 복사 및 반복 붙여넣기', () => {
  const normal: Block = {
    id: 'orig-1',
    characterId: 'char-a',
    speaker: '아델',
    sourceType: 'normal',
    sourceIndex: 3,
    sourceFileIndex: 1,
    text: '반갑습니다',
    diceResult: '1D100<=50',
    inlineFormats: [{ type: 'bold', start: 0, end: 2 }],
    diceFormats: [{ type: 'italic', start: 0, end: 5 }],
    styleIds: ['style-1'],
    nodeType: 'message',
  };
  const system: Block = {
    id: 'orig-sys',
    characterId: SYSTEM_CHARACTER_ID,
    sourceType: 'system',
    sourceIndex: 4,
    text: '성공',
    diceResult: '',
  };
  const divider: Block = {
    id: 'orig-div',
    text: '구분',
    diceResult: '',
    nodeType: 'divider',
    nodeData: { dividerStyle: 'solid', spacerHeight: 24, spacerUnit: 'px' },
  };

  let seq = 0;
  const nextId = () => `copy-${++seq}`;
  const base = [normal, system, divider];

  // 1) 단독 복제 검증
  const clonedNormal = cloneBlockForPaste(normal, 'single-copy');
  assert.equal(clonedNormal.id, 'single-copy');
  assert.equal(clonedNormal.characterId, 'char-a');
  assert.equal('sourceIndex' in clonedNormal, false);
  assert.equal('sourceFileIndex' in clonedNormal, false);
  clonedNormal.inlineFormats![0].end = 4;
  clonedNormal.styleIds!.push('style-2');
  assert.equal(normal.inlineFormats![0].end, 2);
  assert.deepEqual(normal.styleIds, ['style-1']);

  const clonedSys = cloneBlockForPaste(system, 'sys-copy');
  assert.equal(clonedSys.sourceType, 'system');
  assert.equal('speaker' in clonedSys, false);
  assert.equal('sourceIndex' in clonedSys, false);

  // 2) 첫 번째 붙여넣기 (divider 뒤)
  const snapshots = [normal, system];
  const r1 = insertClonedBlocks(base, snapshots, 'orig-div', true, nextId);
  assert.deepEqual(r1.insertedIds, ['copy-1', 'copy-2']);
  assert.deepEqual(
    r1.blocks.map((b) => b.id),
    ['orig-1', 'orig-sys', 'orig-div', 'copy-1', 'copy-2'],
  );
  // 원본 배열 불변
  assert.equal(base.length, 3);

  // 3) 같은 스냅샷으로 두 번째 반복 붙여넣기 (orig-1 앞)
  const r2 = insertClonedBlocks(r1.blocks, snapshots, 'orig-1', false, nextId);
  assert.deepEqual(r2.insertedIds, ['copy-3', 'copy-4']);
  assert.deepEqual(
    r2.blocks.map((b) => b.id),
    ['copy-3', 'copy-4', 'orig-1', 'orig-sys', 'orig-div', 'copy-1', 'copy-2'],
  );
  assert.equal('speaker' in r2.blocks[1], false);
  assert.equal(r2.blocks[0].characterId, 'char-a');
});

test('치환 칩은 비캡처 괄호와 이스케이프를 구별하고 두 자리 참조를 해석한다', () => {
  assert.deepEqual(captureInfo('(?:a)(?<word>b)(?=c)(c)'), { count: 2, names: ['word'] });
  const text = String.raw`$$1 \$1 $10 $<word> $&`;
  const refs = (count: number) => replacementTokens(text, count, true).filter(t => t.reference).map(t => t.key);
  assert.deepEqual(refs(1), ['1', '<word>', '&']);
  assert.deepEqual(refs(10), ['10', '<word>', '&']);
});

test('일반 치환과 다중 편집에서 같은 역참조를 서로 다른 효과로 반복하고 외부 서식만 유지한다', () => {
  const p = parse(JSON.stringify({ messages: [{ type: 'system', text: '앞가나다뒤' }] }), 'test.json');
  const b = p.blocks[0];
  b.inlineFormats = [{ type: 'italic', start: 0, end: 5 }];
  const ids = new Set([b.id]);
  const find = '(가나다)', to = '$1/$1';
  const formats: Body['inlineFormats'] = [
    { type: 'bold', start: 0, end: 2 },
    { type: 'color', start: 2, end: 3, value: '#FF3333' },
    { type: 'shake', start: 3, end: 5 },
  ];
  const changed = replaceBlocks(p, ids, find, to, true, formats).blocks[0];
  assert.equal(changed.text, '앞가나다/가나다뒤');
  assert.deepEqual(changed.inlineFormats, [
    { type: 'italic', start: 0, end: 1 },
    { type: 'bold', start: 1, end: 4 },
    { type: 'color', start: 4, end: 5, value: '#FF3333' },
    { type: 'shake', start: 5, end: 8 },
    { type: 'italic', start: 8, end: 9 },
  ]);
  assert.deepEqual(applyBulkEditToProject(p, {
    ...createBulkEditState(b.id, ids, b), replaceFind: find, replaceTo: to,
    replaceRegex: true, replaceFormats: formats,
  }).blocks[0], changed);
  assert.deepEqual(transformBody(b, b.text, b.text).inlineFormats, []);
  assert.deepEqual(transformBody({text:'가'}, '(?<a>가)(나)?', '$2$<a>\\n$&', '', '', true,
    [{type:'bold', start:2, end:6}]), { text:'가\n가', inlineFormats:[{type:'bold', start:0,end:1}] });
});

test('검색 칩 제자리 편집(formatChipForEdit · applyChipEditCommit): 위치 보존, 정규식·제외 전환, 빈 값 삭제 및 오류 검증', () => {
  const initial = parseQueryToChipsAndText('from:제타 -in:잡담 regex:[^.!?…"]"$ is:node -실패 공격');
  assert.equal(initial.chips.length, 5);
  assert.equal(initial.text, '공격');

  // 1) 편집용 텍스트 복원 및 값 선택 시작점(valueStart) 계산
  assert.deepEqual(formatChipForEdit(initial.chips[0]), {
    text: 'from:제타',
    valueStart: 5,
  });
  assert.deepEqual(formatChipForEdit(initial.chips[1]), {
    text: '-in:잡담',
    valueStart: 4,
  });
  assert.deepEqual(formatChipForEdit(initial.chips[2]), {
    text: 'regex:[^.!?…"]"$',
    valueStart: 6,
  });
  assert.deepEqual(formatChipForEdit(initial.chips[4]), {
    text: '-실패',
    valueStart: 1,
  });
  // 공백이 포함된 regex는 따옴표로 안전하게 복원
  assert.deepEqual(
    formatChipForEdit({ key: 'regex', value: '\\d+ 개', negative: false }),
    { text: 'regex:"\\\\d+ 개"', valueStart: 6 },
  );

  // 2) 첫 번째 칩을 다른 값·제외 조건으로 수정 시 원래 인덱스(0번)와 ID 유지
  const origId = initial.chips[0].id;
  const edited0 = applyChipEditCommit(
    initial.chips,
    0,
    '-from:"홍 길동"',
    initial.text,
  );
  assert.equal(edited0.ok, true);
  if (edited0.ok) {
    assert.equal(edited0.chips.length, 5);
    assert.equal(edited0.chips[0].id, origId);
    assert.equal(edited0.chips[0].key, 'from');
    assert.equal(edited0.chips[0].value, '홍 길동');
    assert.equal(edited0.chips[0].negative, true);
    assert.equal(edited0.chips[1].key, 'in');
    assert.equal(edited0.text, '공격');
  }

  // 3) 빈 문자열로 비우고 확정하면 해당 칩만 삭제
  const cleared = applyChipEditCommit(initial.chips, 1, '   ', initial.text);
  assert.equal(cleared.ok, true);
  if (cleared.ok) {
    assert.equal(cleared.chips.length, 4);
    assert.deepEqual(
      cleared.chips.map((c) => c.key),
      ['from', 'regex', 'is', 'text'],
    );
  }

  // 4) 제외 텍스트 칩(-실패)에서 '-'를 지워 일반 텍스트로 바꾸면 trailing text로 합류
  const toPlain = applyChipEditCommit(initial.chips, 4, '크리티컬', initial.text);
  assert.equal(toPlain.ok, true);
  if (toPlain.ok) {
    assert.equal(toPlain.chips.length, 4);
    assert.equal(toPlain.text, '공격 크리티컬');
  }

  // 5) 하나의 칩 편집에서 여러 필터 토큰을 입력하면 해당 위치에 순서대로 펼쳐짐
  const expanded = applyChipEditCommit(
    initial.chips,
    1,
    'in:메인 is:dice',
    initial.text,
    () => 'new-chip',
  );
  assert.equal(expanded.ok, true);
  if (expanded.ok) {
    assert.equal(expanded.chips.length, 6);
    assert.equal(expanded.chips[1].value, '메인');
    assert.equal(expanded.chips[2].id, 'new-chip');
    assert.equal(expanded.chips[2].key, 'is');
    assert.equal(expanded.chips[2].value, 'dice');
  }

  // 6) 닫히지 않은 따옴표, 잘못된 정규식, 알 수 없는 필드는 ok: false로 거부
  const badQuote = applyChipEditCommit(initial.chips, 0, 'from:"미완성', '');
  assert.equal(badQuote.ok, false);

  const badRegex = applyChipEditCommit(initial.chips, 2, 'regex:[unclosed', '');
  assert.equal(badRegex.ok, false);

  const badField = applyChipEditCommit(initial.chips, 0, 'unknown:값', '');
  assert.equal(badField.ok, false);
});
