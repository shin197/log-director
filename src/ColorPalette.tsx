import { useEffect, useState, type PointerEvent } from 'react';
import { notifyError } from './Toast';
import {
  getContrastTextColor,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  normalizeColorCodeInput,
  palette,
  quickPalette,
  recentColors,
  resolvePickerColor,
  rgbToHex,
  type HSV,
} from './color';
import './colorPalette.css';

const recentKey = 'log-director.recent-colors';
let memory: string[] = [];

function readRecent() {
  try {
    const raw = localStorage.getItem(recentKey);
    return raw ? recentColors(JSON.parse(raw)) : memory;
  } catch {
    return memory;
  }
}

export function rememberColor(color: string) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return;
  memory = recentColors([color, ...readRecent()]);
  try {
    localStorage.setItem(recentKey, JSON.stringify(memory));
  } catch {
    /* Storage may be disabled in local HTML files. */
  }
}

type Props = {
  onDismiss?: () => void;
  value: string;
  onApply: (hex: string) => void;
  onReset: () => void;
  resetLabel: string;
};

export function ColorPalette({ value, onApply, onReset, resetLabel, onDismiss }: Props) {
  const [recent] = useState(readRecent);
  const [custom, setCustom] = useState(false);
  const [full, setFull] = useState(false);
  const quick = !!onDismiss && !full;
  useEffect(() => {
    if (!onDismiss) return;
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      if (custom) setCustom(false);
      else if (full) setFull(false);
      else onDismiss?.();
    }
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [custom, full, onDismiss]);
  function choose(hex: string) {
    rememberColor(hex);
    onApply(hex);
  }
  function swatch(hex: string, key: number) {
    const selected = value.toUpperCase() === hex;
    return (
      <button
        key={key}
        type="button"
        aria-label={hex}
        aria-pressed={selected}
        style={{ backgroundColor: hex, color: getContrastTextColor(hex) }}
        onClick={() => choose(hex)}
      >
        {selected && '✓'}
      </button>
    );
  }
  if (custom) {
    return (
      <div className="color-palette">
        <CustomColor
          value={resolvePickerColor(value)}
          onApply={choose}
          onBack={() => setCustom(false)}
        />
      </div>
    );
  }
  return (
    <div className={quick ? 'color-palette color-quick' : 'color-palette'}>
      {!quick && (
        <div className="color-grid" role="group" aria-label="기본 색상">
          {palette.map(swatch)}
        </div>
      )}
      <div
        className="color-grid"
        role="group"
        aria-label={quick ? '빠른 색상 선택' : '최근 사용 색상과 도구'}
      >
        {quick
          ? quickPalette.map(swatch)
          : Array.from({ length: 8 }, (_, i) =>
              recent[i] ? (
                swatch(recent[i], i + 10)
              ) : (
                <span key={i + 10} aria-hidden="true" />
              ),
            )}
        {quick && (
          <button
            type="button"
            className="color-expand"
            aria-label="전체 팔레트"
            onClick={() => setFull(true)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 4h10M3 8h10M5 11l3 3 3-3" />
            </svg>
          </button>
        )}
        <button
          type="button"
          className="color-spectrum"
          aria-label="사용자 지정 색상"
          onClick={() => setCustom(true)}
        />
        <button
          type="button"
          className="color-reset"
          aria-label={resetLabel}
          onClick={onReset}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="8" />
            <path d="M4 16 16 4" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function CustomColor({
  value,
  onApply,
  onBack,
}: Pick<Props, 'value' | 'onApply'> & { onBack: () => void }) {
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const [code, setCode] = useState(value.slice(1));
  const [mode, setMode] = useState<'RGB' | 'HSV'>('RGB');
  const hex = hsvToHex(hsv);
  const valid = /^[0-9A-F]{6}$/.test(code);
  const [copied, setCopied] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(''), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  async function copyHex() {
    try {
      await navigator.clipboard.writeText(hex);
      setCopied(hex);
    } catch {
      notifyError('색상 코드를 복사할 수 없습니다. 클립보드 권한을 확인해 주세요.');
    }
  }
  function update(next: HSV) {
    setHsv(next);
    setCode(hsvToHex(next).slice(1));
  }
  function pickPoint(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const percent = (n: number) => Math.min(100, Math.max(0, n * 100));
    update({
      h: hsv.h,
      s: percent((e.clientX - box.left) / box.width),
      v: percent((box.bottom - e.clientY) / box.height),
    });
  }
  const components = mode === 'RGB' ? hexToRgb(hex) : [hsv.h, hsv.s, hsv.v];
  return (
    <div
      className="custom-color"
      onKeyDown={(e) => {
        if (
          e.key === 'Enter' &&
          e.target instanceof HTMLInputElement &&
          e.target.type !== 'color'
        ) {
          e.preventDefault();
          if (valid) onApply(hex);
        }
      }}
    >
      <button type="button" className="color-back" onClick={onBack}>
        ← 기본 팔레트
      </button>
      <div
        className="color-sv"
        style={{ backgroundColor: 'hsl(' + hsv.h + ' 100% 50%)' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pickPoint(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pickPoint(e);
        }}
      >
        <span style={{ left: hsv.s + '%', top: 100 - hsv.v + '%' }} />
      </div>
      <input
        className="color-hue"
        aria-label="색조"
        type="range"
        min="0"
        max="360"
        value={hsv.h}
        onChange={(e) => update({ ...hsv, h: e.target.valueAsNumber })}
      />
      <div className="color-channels">
        <button
          type="button"
          aria-label="RGB 또는 HSV 전환"
          onClick={() => setMode(mode === 'RGB' ? 'HSV' : 'RGB')}
        >
          {mode} ⇄
        </button>
        {components.map((n, i) => {
          const max = mode === 'RGB' ? 255 : i === 0 ? 360 : 100;
          return (
            <input
              key={mode[i]}
              aria-label={mode[i]}
              type="number"
              min={0}
              max={max}
              value={Math.round(n)}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                const val = Math.min(
                  max,
                  Math.max(0, Math.round(e.target.valueAsNumber || 0)),
                );
                if (mode === 'RGB') {
                  const rgb = [...components];
                  rgb[i] = val;
                  update(hexToHsv(rgbToHex(rgb), hsv.h));
                } else update({ ...hsv, [mode[i].toLowerCase()]: val });
              }}
            />
          );
        })}
      </div>
      <div className="color-confirm">
        <span
          className="color-compare"
          aria-label="이전 색상과 새 색상"
          style={{
            background: 'linear-gradient(90deg,' + value + ' 50%,' + hex + ' 50%)',
          }}
        />
        <label>
          #
          <input
            aria-label="HEX"
            spellCheck={false}
            value={code}
            aria-invalid={!valid}
            onChange={(e) => {
              const next = normalizeColorCodeInput(e.target.value);
              setCode(next);
              if (/^[0-9A-F]{6}$/.test(next)) setHsv(hexToHsv('#' + next, hsv.h));
            }}
          />
        </label>
        <button
          type="button"
          disabled={!valid}
          onClick={copyHex}
          aria-live="polite"
          aria-label="HEX 색상 복사"
        >
          {valid && copied === hex ? '✓' : '복사'}
        </button>
        <button
          className="primary"
          type="button"
          disabled={!valid}
          onClick={() => onApply(hex)}
        >
          적용
        </button>
      </div>
    </div>
  );
}
