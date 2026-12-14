import { useEffect, useRef, useState } from 'react';
import type {
  Block,
  Character,
  DividerNodeStyle,
  ImageNodeSize,
  NodeType,
  QuickCharacterSlot,
} from './core';
import { fuzzyName, inheritCharacter } from './characters';
import { FacePicker } from './FacePicker';
import { ImageUrlInput } from './ImageUrlInput';
import { ChannelPicker } from './ChannelPicker';
import type { ChannelSummary } from './channels';
import { handleWrapKeyDown } from './textEdit';
import { SYSTEM_CHARACTER_ID } from './systemCharacter';
import { CharacterCard } from './CharacterCard';
import { ColorInput } from './ColorInput';
import { resolveImageUrl } from './imagePool';
import { useImagePool } from './ImagePoolContext';
import { getQuickSlotNumber } from './quickSlots';
import { isSafeImageUrl } from './importFormats';
import {
  clampSpacerHeight,
  createNodeBlock,
  DEFAULT_SPACER_HEIGHT,
  DIVIDER_STYLE_OPTIONS,
  IMAGE_SIZE_OPTIONS,
  MAX_SPACER_HEIGHT,
  MIN_SPACER_HEIGHT,
  NODE_TYPES,
  SPACER_HEIGHT_PRESETS,
} from './nodes';

export type EyedropPayload = {
  speaker: string;
  characterId: string | null;
  iconUrl: string;
  channel?: string;
  color?: string;
  key: number;
};

export function Composer({
  characters,
  channels = [],
  send,
  disabled = false,
  eyedrop = null,
  focusRequest = 0,
  autoWrapQuotes = true,
  onSaveQuickSlot,
  externalChannel = null,
}: {
  characters: Character[];
  channels?: ChannelSummary[];
  send: (b: Block) => void;
  disabled?: boolean;
  eyedrop?: EyedropPayload | null;
  focusRequest?: number;
  autoWrapQuotes?: boolean;
  onSaveQuickSlot?: (slotNumber: number, slot: QuickCharacterSlot) => void;
  externalChannel?: { channel: string; key: number } | null;
}) {
  const [activeTab, setActiveTab] = useState<NodeType>('message');
  const [name, setName] = useState(''),
    [id, setId] = useState<string | null>(null),
    [icon, setIcon] = useState(''),
    [color, setColor] = useState(''),
    [channel, setChannel] = useState('메인'),
    [text, setText] = useState(''),
    [open, setOpen] = useState(false),
    [index, setIndex] = useState(0),
    [collapsed, setCollapsed] = useState(false),
    [urlOpen, setUrlOpen] = useState(false);

  const [imgNodeUrl, setImgNodeUrl] = useState('');
  const [imgNodeCaption, setImgNodeCaption] = useState('');
  const [imgNodeSize, setImgNodeSize] = useState<ImageNodeSize>('medium');

  const [dividerStyle, setDividerStyle] = useState<DividerNodeStyle>('solid');
  const [dividerColor, setDividerColor] = useState('');
  const [dividerLabel, setDividerLabel] = useState('');

  const [spacerHeight, setSpacerHeight] = useState<number>(DEFAULT_SPACER_HEIGHT);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const imageNodeUrlRef = useRef<HTMLInputElement>(null);
  const dividerLabelRef = useRef<HTMLInputElement>(null);
  const images = useImagePool();

  useEffect(() => {
    if (!focusRequest) return;
    setCollapsed(false);
    requestAnimationFrame(() => {
      if (activeTab === 'message') textareaRef.current?.focus();
      else if (activeTab === 'image') imageNodeUrlRef.current?.focus();
      else if (activeTab === 'divider') dividerLabelRef.current?.focus();
    });
  }, [focusRequest, activeTab]);

  useEffect(() => {
    if (!eyedrop) return;
    setActiveTab('message');
    setName(eyedrop.speaker);
    setId(eyedrop.characterId);
    setIcon(eyedrop.iconUrl);
    setColor(eyedrop.color ?? '');
    if (eyedrop.channel !== undefined) {
      setChannel(eyedrop.channel);
    }
    setOpen(false);
    setUrlOpen(false);
    setCollapsed(false);
  }, [eyedrop]);

  useEffect(() => {
    if (!externalChannel) return;
    setChannel(externalChannel.channel);
  }, [externalChannel]);

  const character = characters.find((c) => c.id === id);
  const matches = characters.filter((c) => fuzzyName(c.name, name));
  const isCustomSpeaker = !character && !matches.length;
  const selected = Math.min(index, Math.max(0, matches.length - 1));

  function pick(c: Character) {
    setId(c.id);
    setName(c.name);
    setIcon(c.iconUrl || c.faces[0]?.iconUrl || '');
    setColor(c.id === SYSTEM_CHARACTER_ID ? '' : c.color || '');
    setOpen(false);
    setUrlOpen(false);
  }

  function submit() {
    if (disabled || !text.trim()) return;
    const c = character ?? characters.find((c) => c.name === name) ?? matches[0];
    let b: Block = {
      id: crypto.randomUUID(),
      speaker: name,
      sourceType: 'normal',
      characterId: null,
      iconUrl: icon,
      text,
      diceResult: '',
      timestamp: '',
      channel,
    };
    if (c) {
      b = inheritCharacter(b, c);
      if ((c.id === id || icon) && b.sourceType !== 'system') b.iconUrl = icon;
    } else if (color) {
      b.color = color;
    }
    send(b);
    if (c && !character) pick(c);
    setText('');
  }

  function submitImageNode() {
    if (disabled || !imgNodeUrl.trim()) return;
    send(
      createNodeBlock('image', {
        channel,
        text: imgNodeCaption,
        nodeData: {
          imageUrl: imgNodeUrl.trim(),
          imageSize: imgNodeSize,
        },
      }),
    );
    setImgNodeUrl('');
    setImgNodeCaption('');
  }

  function submitDividerNode() {
    if (disabled) return;
    send(
      createNodeBlock('divider', {
        channel,
        text: dividerLabel,
        nodeData: {
          dividerStyle,
          ...(dividerColor ? { dividerColor } : {}),
        },
      }),
    );
    setDividerLabel('');
  }

  function submitSpacerNode() {
    if (disabled) return;
    send(
      createNodeBlock('spacer', {
        channel,
        nodeData: {
          spacerHeight: clampSpacerHeight(spacerHeight),
        },
      }),
    );
  }

  if (collapsed) {
    return (
      <div className="composer composer-collapsed">
        <div className="composer-inner">
          <button
            type="button"
            className="composer-expand-btn"
            onClick={() => setCollapsed(false)}
          >
            ＋ 메시지·노드 입력 열기
          </button>
        </div>
      </div>
    );
  }

  function handleComposerKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && onSaveQuickSlot) {
      const slotNum = getQuickSlotNumber(e);
      if (slotNum !== null) {
        e.preventDefault();
        e.stopPropagation();
        const c =
          character ??
          characters.find((ch) => ch.name === name) ??
          (name.trim() ? matches[0] : undefined);
        const slot: QuickCharacterSlot = c
          ? {
              speaker: c.name,
              characterId: c.id,
              iconUrl:
                c.id === SYSTEM_CHARACTER_ID
                  ? ''
                  : icon || c.iconUrl || c.faces[0]?.iconUrl || '',
              color: c.id === SYSTEM_CHARACTER_ID ? undefined : c.color || undefined,
            }
          : {
              speaker: name.trim(),
              characterId: null,
              iconUrl: icon,
              color: color || undefined,
            };
        onSaveQuickSlot(slotNum, slot);
      }
    }
  }

  const resolvedImgNodePreview = resolveImageUrl(imgNodeUrl, images).trim();
  const hasValidImgNodePreview =
    Boolean(resolvedImgNodePreview) && isSafeImageUrl(resolvedImgNodePreview);

  return (
    <div className="composer" onKeyDown={handleComposerKeyDown}>
      <div className="composer-tabs-bar">
        <div className="composer-tabs-inner">
          <div className="composer-tabs" role="tablist" aria-label="노드 종류">
            {NODE_TYPES.map((meta) => {
              const isActive = activeTab === meta.type;
              return (
                <button
                  key={meta.type}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`composer-tab${isActive ? ' is-active' : ''}`}
                  title={meta.title}
                  onClick={() => setActiveTab(meta.type)}
                >
                  <span className="composer-tab-icon" aria-hidden="true">
                    {meta.icon}
                  </span>
                  <span className="composer-tab-label">{meta.label}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="ghost icon-btn composer-collapse-btn"
            title="입력창 접기"
            aria-label="입력창 접기"
            onClick={() => setCollapsed(true)}
          >
            ×
          </button>
        </div>
      </div>
      <div className="composer-body">
        <div className="composer-inner" role="tabpanel">
          {activeTab === 'message' && (
            <>
              <div className="composer-top">
                <div className="composer-speaker-group">
                  <div className="composer-avatar">
                    <FacePicker
                      character={character}
                      value={icon}
                      onChange={(nextIcon) => {
                        setIcon(nextIcon);
                        setUrlOpen(false);
                      }}
                      onRequestCustomUrl={
                        !character
                          ? () => {
                              setUrlOpen((prev) => {
                                const next = !prev;
                                if (next) {
                                  requestAnimationFrame(() => {
                                    urlInputRef.current?.focus();
                                    urlInputRef.current?.select();
                                  });
                                }
                                return next;
                              });
                            }
                          : undefined
                      }
                      disabled={disabled}
                      imageButton
                      fallbackText={(name || '?').slice(0, 1)}
                    />
                  </div>
                  <div className="composer-speaker">
                    <input
                      aria-label="전송 화자"
                      placeholder="화자"
                      value={name}
                      onFocus={() => setOpen(true)}
                      onBlur={() => setOpen(false)}
                      onChange={(e) => {
                        if (id !== null) setUrlOpen(false);
                        setName(e.target.value);
                        setId(null);
                        setIcon('');
                        setOpen(true);
                        setIndex(0);
                      }}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                          e.preventDefault();
                          setOpen(true);
                          setIndex(
                            (selected + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) %
                              Math.max(1, matches.length),
                          );
                        }
                        if (e.key === 'Enter' && open && matches.length) {
                          e.preventDefault();
                          pick(matches[selected]);
                        }
                      }}
                    />
                    {open && (
                      <div className="composer-candidates">
                        {matches.map((c) => (
                          <button
                            type="button"
                            key={c.id}
                            aria-selected={matches[selected]?.id === c.id}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => pick(c)}
                          >
                            <CharacterCard
                              name={c.name}
                              iconUrl={c.iconUrl || c.faces[0]?.iconUrl || ''}
                              color={c.color}
                            />
                          </button>
                        ))}
                        {!matches.length && <small>사용자 지정 화자</small>}
                      </div>
                    )}
                  </div>
                  {isCustomSpeaker && (
                    <ColorInput
                      className="composer-color-group"
                      title="화자 색상"
                      value={color}
                      onChange={setColor}
                    />
                  )}
                  <ChannelPicker
                    value={channel}
                    channels={channels}
                    onChange={setChannel}
                    compact
                  />
                </div>
              </div>
              {urlOpen && !character && (
                <ImageUrlInput
                  inputRef={urlInputRef}
                  className="composer-url-input"
                  disabled={disabled}
                  value={resolveImageUrl(icon, images)}
                  onChange={setIcon}
                  onClose={() => setUrlOpen(false)}
                />
              )}
              <div className="composer-bottom">
                <textarea
                  ref={textareaRef}
                  aria-label="전송 내용"
                  disabled={disabled}
                  placeholder={
                    disabled
                      ? '편집 또는 오려붙이기 완료 후 메시지를 작성할 수 있습니다.'
                      : '메시지 작성 (Enter 전송 · Shift+Enter 줄바꿈)'
                  }
                  rows={2}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (handleWrapKeyDown(e, text, setText, autoWrapQuotes)) return;
                    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
                      e.preventDefault();
                      e.currentTarget.blur();
                      return;
                    }
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
                <button
                  type="button"
                  className="primary composer-send-btn"
                  onClick={submit}
                  disabled={disabled || !text.trim()}
                >
                  전송
                </button>
              </div>
            </>
          )}

          {activeTab === 'image' && (
            <div className="composer-node-form">
              <div className="composer-node-row">
                {hasValidImgNodePreview && (
                  <img
                    className="composer-node-thumb"
                    src={resolvedImgNodePreview}
                    alt="미리보기"
                  />
                )}
                <ImageUrlInput
                  inputRef={imageNodeUrlRef}
                  className="composer-url-input"
                  ariaLabel="이미지 노드 URL"
                  placeholder="삽입할 이미지 URL (https://…) 또는 파일 업로드"
                  disabled={disabled}
                  value={resolvedImgNodePreview || imgNodeUrl}
                  onChange={setImgNodeUrl}
                />
                <select
                  className="composer-node-select"
                  aria-label="이미지 크기"
                  disabled={disabled}
                  value={imgNodeSize}
                  onChange={(e) => setImgNodeSize(e.target.value as ImageNodeSize)}
                >
                  {IMAGE_SIZE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChannelPicker
                  value={channel}
                  channels={channels}
                  onChange={setChannel}
                  compact
                />
              </div>
              <div className="composer-node-row">
                <input
                  className="composer-node-caption-input"
                  aria-label="이미지 설명(캡션)"
                  disabled={disabled}
                  placeholder="이미지 설명/캡션 (선택 · Enter로 바로 추가)"
                  value={imgNodeCaption}
                  onChange={(e) => setImgNodeCaption(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submitImageNode();
                    }
                  }}
                />
                <button
                  type="button"
                  className="primary composer-node-submit-btn"
                  disabled={disabled || !imgNodeUrl.trim()}
                  onClick={submitImageNode}
                >
                  삽입
                </button>
              </div>
            </div>
          )}

          {activeTab === 'divider' && (
            <div className="composer-node-form">
              <div className="composer-node-row">
                <select
                  className="composer-node-select"
                  aria-label="구분선 스타일"
                  disabled={disabled}
                  value={dividerStyle}
                  onChange={(e) => setDividerStyle(e.target.value as DividerNodeStyle)}
                >
                  {DIVIDER_STYLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <div className="composer-divider-color-wrap">
                  <ColorInput
                    className="composer-color-group"
                    title="구분선 색상 (비워두면 기본 색상 사용)"
                    value={dividerColor}
                    onChange={setDividerColor}
                  />
                  {dividerColor && (
                    <button
                      type="button"
                      className="ghost compact-btn"
                      title="기본 색상으로 되돌리기"
                      onClick={() => setDividerColor('')}
                    >
                      기본
                    </button>
                  )}
                </div>
                <ChannelPicker
                  value={channel}
                  channels={channels}
                  onChange={setChannel}
                  compact
                />
              </div>
              <div className="composer-node-row">
                <input
                  ref={dividerLabelRef}
                  className="composer-node-caption-input"
                  aria-label="구분선 문구"
                  disabled={disabled}
                  placeholder="가운데 표시할 문구 (선택, 예: 2일차 밤 · 지하실)"
                  value={dividerLabel}
                  onChange={(e) => setDividerLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submitDividerNode();
                    }
                  }}
                />
                <button
                  type="button"
                  className="primary composer-node-submit-btn"
                  disabled={disabled}
                  onClick={submitDividerNode}
                >
                  삽입
                </button>
              </div>
            </div>
          )}

          {activeTab === 'spacer' && (
            <div className="composer-node-form">
              <div className="composer-node-row composer-spacer-row">
                <span className="composer-node-field-label">여백 높이</span>
                <div className="composer-spacer-presets" role="group" aria-label="여백 프리셋">
                  {SPACER_HEIGHT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`compact-btn${spacerHeight === preset ? ' is-selected' : ''}`}
                      disabled={disabled}
                      onClick={() => setSpacerHeight(preset)}
                    >
                      {preset}px
                    </button>
                  ))}
                </div>
                <label className="composer-spacer-custom">
                  <input
                    type="number"
                    min={MIN_SPACER_HEIGHT}
                    max={MAX_SPACER_HEIGHT}
                    step={4}
                    aria-label="여백 높이 (px)"
                    disabled={disabled}
                    value={spacerHeight}
                    onChange={(e) => setSpacerHeight(clampSpacerHeight(e.target.value))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        submitSpacerNode();
                      }
                    }}
                  />
                  <span>px</span>
                </label>
                <ChannelPicker
                  value={channel}
                  channels={channels}
                  onChange={setChannel}
                  compact
                />
              </div>
              <div className="composer-node-row">
                <div className="composer-spacer-preview" aria-hidden="true">
                  <span>↕ 여백 {spacerHeight}px</span>
                </div>
                <button
                  type="button"
                  className="primary composer-node-submit-btn"
                  disabled={disabled}
                  onClick={submitSpacerNode}
                >
                  삽입
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
