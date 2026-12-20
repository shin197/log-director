import { useMemo } from 'react';
import { RichEditor } from './RichEditor';
import { captureInfo, type Body } from './inline';

type Props = {
  label: string;
  value: Body;
  onChange: (body: Body) => void;
  regex: boolean;
  find: string;
  onSave?: () => void;
};

export function ReplacementEditor({
  label,
  value,
  onChange,
  regex,
  find,
  onSave,
}: Props) {
  const info = useMemo(() => (regex ? captureInfo(find) : undefined), [regex, find]);
  return (
    <div className="replacement-editor">
      <RichEditor
        value={value}
        onChange={onChange}
        label={label}
        wrap={false}
        placeholder="바꿀 내용 · 선택하여 서식 지정"
        captures={info}
        submit={onSave ?? (() => {})}
      />
    </div>
  );
}
