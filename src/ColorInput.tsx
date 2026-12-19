import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ColorPalette, rememberColor } from './ColorPalette';
import {
  formatColorCodeForInput,
  getContrastTextColor,
  normalizeColorCodeInput,
  resolvePickerColor,
  toStoredColorValue,
} from './color';

export function ColorInput({
  value,
  onChange,
  className = '',
  title,
  resetValue = '',
  resetLabel = '색상 해제',
}: {
  value: string;
  onChange: (nextColor: string) => void;
  className?: string;
  title?: string;
  resetValue?: string;
  resetLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const typed = useRef(false);
  useLayoutEffect(() => {
    if (!open) return;
    const el = popup.current!;
    const button = trigger.current!;
    function position() {
      const r = button.getBoundingClientRect();
      const top =
        r.bottom + 6 + el.offsetHeight <= innerHeight - 6
          ? r.bottom + 6
          : r.top - 6 - el.offsetHeight;
      el.style.top = Math.max(6, Math.min(innerHeight - el.offsetHeight - 6, top)) + 'px';
      el.style.left =
        Math.max(6, Math.min(innerWidth - el.offsetWidth - 6, r.left)) + 'px';
    }
    function outside(e: Event) {
      if (!el.contains(e.target as Node) && !button.contains(e.target as Node))
        setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
      button.focus({ preventScroll: true });
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(el);
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    document.addEventListener('keydown', escape, true);
    el.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  function apply(hex: string) {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
    onChange(hex);
  }
  const pickerValue = resolvePickerColor(value);
  const hashColor = getContrastTextColor(pickerValue);
  const codeValue = formatColorCodeForInput(value);

  return (
    <div
      className={className ? `color-input-group ${className}` : 'color-input-group'}
      title={title}
    >
      <button
        type="button"
        ref={trigger}
        aria-label={title || '색상 선택'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="color-input-swatch"
        style={{ backgroundColor: pickerValue, color: hashColor }}
        title="색상 선택"
      >
        <span className="color-input-hash" aria-hidden="true">
          #
        </span>
      </button>
      {open &&
        createPortal(
          <div
            ref={popup}
            tabIndex={-1}
            role="dialog"
            aria-label={title || '색상 선택'}
            className="color-popup"
            onKeyDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <ColorPalette
              value={value}
              onApply={apply}
              onReset={() => apply(resetValue)}
              resetLabel={resetLabel}
            />
          </div>,
          trigger.current?.closest('dialog') ?? document.body,
        )}
      <input
        className="color-input-code"
        aria-label="색상 (RRGGBB)"
        placeholder="RRGGBB"
        spellCheck={false}
        autoComplete="off"
        value={codeValue}
        onBlur={() => {
          if (typed.current) rememberColor(value);
          typed.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && typed.current) rememberColor(value);
        }}
        onChange={(e) => {
          typed.current = true;
          const nextCode = normalizeColorCodeInput(e.target.value);
          if (e.target.value !== nextCode) {
            e.target.value = nextCode;
          }
          onChange(toStoredColorValue(nextCode));
        }}
      />
    </div>
  );
}
