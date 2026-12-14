import { useEffect, useRef, useState } from 'react';
import type { Block } from './core';
import type { DisplaySettings, MergeSeparatorMode, SplitMode } from './presentation';

export type Operation =
  { kind: 'merge' } | { kind: 'split'; draft?: Block; cursor?: number };
type Criterion = SplitMode | 'cursor';

export function MergeField({
  value,
  change,
}: {
  value?: MergeSeparatorMode;
  change: (v: MergeSeparatorMode) => void;
}) {
  return (
    <label className="stack-field">
      <span>병합 시 이어붙이기</span>
      <select
        value={value ?? 'newline'}
        onChange={(e) => change(e.target.value as MergeSeparatorMode)}
      >
        <option value="newline">한 줄 바꿈 (\n · 기본)</option>
        <option value="doubleNewline">빈 줄 포함 (\n\n)</option>
        <option value="space">공백 한 칸</option>
      </select>
    </label>
  );
}

export function SplitField({
  value,
  change,
  cursor = false,
}: {
  value?: Criterion;
  change: (v: Criterion) => void;
  cursor?: boolean;
}) {
  return (
    <label className="stack-field">
      <span>메시지 분할 기준</span>
      <select
        value={value ?? 'newline'}
        onChange={(e) => change(e.target.value as Criterion)}
      >
        {cursor && <option value="cursor">본문 커서 위치</option>}
        <option value="newline">줄바꿈 1개 (\n · 기본)</option>
        <option value="doubleNewline">줄바꿈 2개 (\n\n)</option>
        <option value="quote">닫는 따옴표 뒤 (" ' ” ’ 」 』)</option>
      </select>
    </label>
  );
}

export function OperationDialog({
  operation,
  defaults,
  close,
  apply,
}: {
  operation: Operation;
  defaults: DisplaySettings;
  close: () => void;
  apply: (op: Operation, settings: DisplaySettings, cursor?: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [settings, set] = useState(defaults);
  const merge = operation.kind === 'merge';
  const cursor = operation.kind === 'split' ? operation.cursor : undefined;
  const [criterion, choose] = useState<Criterion>(
    cursor === undefined ? (defaults.splitMode ?? 'newline') : 'cursor',
  );
  const label = merge ? '연속 병합' : '분할';
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal-dialog"
      aria-labelledby="operation-title"
      onCancel={close}
    >
      <header className="modal-header">
        <h2 id="operation-title">{label} 옵션</h2>
      </header>
      <form
        className="modal-body"
        onSubmit={(e) => {
          e.preventDefault();
          close();
          apply(
            operation,
            criterion === 'cursor' ? settings : { ...settings, splitMode: criterion },
            criterion === 'cursor' ? cursor : undefined,
          );
        }}
      >
        {merge ? (
          <>
            <MergeField
              value={settings.mergeSeparator}
              change={(mergeSeparator) => set({ ...settings, mergeSeparator })}
            />
            <label>
              <input
                type="checkbox"
                checked={!!settings.mergeDifferentFaces}
                onChange={(e) =>
                  set({ ...settings, mergeDifferentFaces: e.target.checked })
                }
              />{' '}
              표정이 달라도 합치기
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!settings.mergeIgnoreOtherChannels}
                onChange={(e) =>
                  set({ ...settings, mergeIgnoreOtherChannels: e.target.checked })
                }
              />{' '}
              중간에 낀 다른 채널의 메시지 무시
            </label>
          </>
        ) : (
          <>
            <SplitField value={criterion} change={choose} cursor={cursor !== undefined} />
            <small>빈 조각은 만들지 않으며 판정은 첫 메시지에 남습니다.</small>
          </>
        )}
        <small style={{ color: 'var(--text-secondary)' }}>
          이번 작업에만 적용합니다.
        </small>
        <div className="modal-actions">
          <button type="button" onClick={close}>
            취소
          </button>
          <button className="primary" type="submit">
            {label}
          </button>
        </div>
      </form>
    </dialog>
  );
}
