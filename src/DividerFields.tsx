import type { ReactNode, RefObject } from 'react';
import type { DividerNodeStyle, DividerPosition, SpacerUnit } from './core';
import { ColorInput } from './ColorInput';
import {
  clampSpacerHeight,
  DIVIDER_POSITION_OPTIONS,
  DIVIDER_STYLE_OPTIONS,
  getMaxSpacerHeight,
  MIN_SPACER_HEIGHT,
  normalizeDividerPosition,
} from './nodes';

export type DividerFieldValues = {
  dividerStyle: DividerNodeStyle;
  dividerColor: string;
  dividerPosition?: DividerPosition;
  spacerHeight: number;
  spacerUnit: SpacerUnit;
  text: string;
};

export function DividerFields({
  values,
  disabled = false,
  allowOverrides = false,
  labelInputRef,
  onChange,
  onSubmit,
  trailingRow1,
  trailingRow2,
}: {
  values: DividerFieldValues;
  disabled?: boolean;
  allowOverrides?: boolean;
  labelInputRef?: RefObject<HTMLTextAreaElement | null>;
  onChange: (next: DividerFieldValues) => void;
  onSubmit?: () => void;
  trailingRow1?: ReactNode;
  trailingRow2?: ReactNode;
}) {
  const maxHeight = getMaxSpacerHeight(values.spacerUnit);
  const labelRows = Math.max(2, Math.min(5, (values.text || '').split('\n').length));

  return (
    <div className="composer-node-form">
      <div className="composer-node-row">
        <select
          className="composer-node-select"
          aria-label="구분선 종류"
          disabled={disabled}
          value={values.dividerStyle}
          onChange={(e) =>
            onChange({
              ...values,
              dividerStyle: e.target.value as DividerNodeStyle,
            })
          }
        >
          {DIVIDER_STYLE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <div className="composer-spacer-controls">
          <label className="composer-spacer-custom" title="여백 높이 (0이면 기본 간격)">
            <span className="composer-node-field-label">여백</span>
            <input
              type="number"
              min={MIN_SPACER_HEIGHT}
              max={maxHeight}
              step={values.spacerUnit === 'vh' ? 5 : 4}
              aria-label="여백 높이"
              disabled={disabled}
              value={values.spacerHeight}
              onChange={(e) =>
                onChange({
                  ...values,
                  spacerHeight: clampSpacerHeight(e.target.value, values.spacerUnit),
                })
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && onSubmit) {
                  e.preventDefault();
                  onSubmit();
                }
              }}
            />
          </label>
          <div className="composer-unit-group" role="group" aria-label="여백 단위">
            {(['px', 'vh'] as const).map((u) => (
              <button
                key={u}
                type="button"
                className={`compact-btn${values.spacerUnit === u ? ' is-selected' : ''}`}
                title={u === 'vh' ? '화면 높이(vh) 기준 비율(%)' : '고정 픽셀(px)'}
                disabled={disabled}
                onClick={() =>
                  onChange({
                    ...values,
                    spacerUnit: u,
                    spacerHeight: clampSpacerHeight(values.spacerHeight, u),
                  })
                }
              >
                {u === 'vh' ? '%' : 'px'}
              </button>
            ))}
          </div>
        </div>

        {trailingRow1}
      </div>

      <div className="composer-node-row composer-node-bottom">
        <textarea
          ref={labelInputRef}
          className="composer-node-caption-input"
          aria-label="구분선 문구"
          disabled={disabled}
          rows={labelRows}
          placeholder="문구 (선택 · Enter 삽입 · Shift+Enter 줄바꿈)"
          value={values.text}
          onChange={(e) => onChange({ ...values, text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && onSubmit) {
              e.preventDefault();
              onSubmit();
            }
          }}
        />
        {trailingRow2}
      </div>

      {allowOverrides && (
        <div className="composer-node-row node-divider-override-row">
          <span className="composer-node-field-label">사용자 지정</span>
          <div className="composer-divider-color-wrap">
            <ColorInput
              className="editor-color-group"
              title="사용자 지정 색상 (#RRGGBB)"
              resetLabel="전역 구분선 색상 따르기"
              value={values.dividerColor}
              onChange={(dividerColor) => onChange({ ...values, dividerColor })}
            />
          </div>
          <div className="composer-pos-group" role="group" aria-label="사용자 지정 배치 위치">
            {DIVIDER_POSITION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`compact-btn${normalizeDividerPosition(values.dividerPosition) === opt.value ? ' is-selected' : ''}`}
                title={`여백 기준 ${opt.label}에 배치`}
                disabled={disabled}
                onClick={() => onChange({ ...values, dividerPosition: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
