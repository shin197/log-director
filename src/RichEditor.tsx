import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { EditorState, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { history, undo, redo, closeHistory } from 'prosemirror-history';
import { toggleMark } from 'prosemirror-commands';
import {
  autoClosePair,
  deletePairOnBackspace,
  getWrapPair,
  shouldSkipCloseChar,
} from './textEdit';
import { replacementTokens, labels, motions, staticTones, type Body, type Kind } from './inline';
import { schema, toDoc, fromDoc, selectionFormats, addSelectionFormats } from './richDocument';
import type { Mark } from 'prosemirror-model';
import 'prosemirror-view/style/prosemirror.css';
import { ColorPalette } from './ColorPalette';
import './richEditor.css';

export type RichHandle = { focus: () => void; cursor: () => number };
type Props = {
  ref?: Ref<RichHandle>;
  className?: string;
  captures?: { count: number; names: string[] };
  value: Body;
  onChange: (body: Body) => void;
  label: string;
  placeholder: string;
  disabled?: boolean;
  autoFocus?: boolean;
  wrap?: boolean;
  submit: () => void;
  split?: (options: boolean) => void;
};
type Panel = 'ruby' | 'repeatRuby' | 'color' | 'highlight' | 'outline' | 'more';
// Shared across editor instances, never written to the project or system clipboard.
let lastFormats: Mark[] = [];
let copiedFormats: Mark[] = [];

function capture(v: EditorView) {
  const { doc, selection: { from, to } } = v.state;
  return selectionFormats(doc, from, to);
}

function remember(v: EditorView, type: string) {
  const formats = capture(v);
  if (formats.some(mark => mark.type.name === type)) lastFormats = formats;
}

function toggleFormat(v: EditorView, type: string) {
  toggleMark(schema.marks[type], null, {
    removeWhenPresent: false,
    includeWhitespace: true,
  })(v.state, tr => v.dispatch(closeHistory(tr)));
  remember(v, type);
}
function stateFor(body: Body) {
  return EditorState.create({ doc: toDoc(body), plugins: [history()] });
}

function handlePair(view: EditorView, key: string) {
  const { from, to } = view.state.selection;
  const text = view.state.doc.textContent;
  const tr = view.state.tr;
  if (from !== to) {
    const pair = getWrapPair(key);
    if (!pair) return false;
    tr.insertText(pair[1], to, to).insertText(pair[0], from, from);
    tr.setSelection(TextSelection.create(tr.doc, from + 1, to + 1));
  } else if (key === 'Backspace' && deletePairOnBackspace(text, from)) {
    tr.delete(from - 1, from + 1);
  } else if (shouldSkipCloseChar(text, from, key)) {
    tr.setSelection(TextSelection.create(tr.doc, from + 1));
  } else {
    if (!autoClosePair(text, from, key)) return false;
    tr.insertText(getWrapPair(key)!.join(''));
    tr.setSelection(TextSelection.create(tr.doc, from + 1));
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

export function RichEditor(props: Props) {
  const latest = useRef(props);
  latest.current = props;
  const host = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const [anchor, setAnchor] = useState<{ x: number; top: number; bottom: number } | null>(
    null,
  );
  const [panel, setPanel] = useState<Panel | null>(null);
  const [reading, setReading] = useState('');
  function reuse(v: EditorView, formats: Mark[], repeat: boolean) {
    if (!formats.length || v.state.selection.empty || latest.current.disabled) return;
    if (repeat && formats.some(m => m.type === schema.marks.ruby)) {
      setReading('');
      setPanel('repeatRuby');
      return;
    }
    const tr = addSelectionFormats(v.state.tr, formats);
    if (tr.docChanged) {
      v.dispatch(closeHistory(tr));
      if (!repeat) lastFormats = capture(v);
    }
    setPanel(null);
    v.focus();
  }
  const emitted = useRef<Body>(props.value);
  useImperativeHandle(
    props.ref,
    () => ({
      focus: () => editor.current?.focus(),
      cursor: () => editor.current?.state.selection.head ?? 0,
    }),
    [],
  );

  useLayoutEffect(() => {
    let frame = 0,
      drag = false;
    function hide() {
      setAnchor(null);
      setPanel(null);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (drag || view.composing) return;
        const { selection } = view.state;
        if (
          selection.empty ||
          latest.current.disabled ||
          (!view.hasFocus() && !toolbar.current?.contains(document.activeElement))
        )
          return hide();
        const a = view.coordsAtPos(selection.from),
          b = view.coordsAtPos(selection.to);
        const box = view.dom.getBoundingClientRect();
        if (b.bottom < Math.max(0, box.top) || a.top > Math.min(innerHeight, box.bottom))
          return hide();
        setAnchor({
          x: (a.left + b.right) / 2,
          top: Math.max(a.top, box.top),
          bottom: Math.min(b.bottom, box.bottom),
        });
      });
    }
    function chips(state: EditorState) {
      const info = latest.current.captures;
      return info ? replacementTokens(state.doc.textContent, info.count, !!info.names.length)
        .filter(t => t.reference) : [];
    }
    const view = new EditorView(host.current!, {
      state: stateFor(latest.current.value),
      attributes: {
        role: 'textbox',
        'aria-label': latest.current.label,
        'aria-multiline': 'true',
      },
      editable: () => !latest.current.disabled,
      decorations(state) {
        if (!latest.current.captures) return null;
        return DecorationSet.create(state.doc, chips(state).map(({ start, end }) =>
          Decoration.inline(start, end, {
            class: 'replacement-chip', 'data-ref-start': String(start),
            title: '클릭하여 서식 지정',
          })));
      },
      handleClick(v, _, event) {
        const el = (event.target as HTMLElement).closest<HTMLElement>('[data-ref-start]');
        if (!el || event.shiftKey) return false;
        const chip = chips(v.state).find(t => t.start === Number(el.dataset.refStart));
        if (!chip) return false;
        v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, chip.start, chip.end)));
        v.focus();
        return true;
      },
      dispatchTransaction(tr) {
        const previous = view.state.selection;
        let next = view.state.apply(tr);
        if (latest.current.captures && tr.selectionSet && !tr.docChanged && !next.selection.empty) {
          const { from, to, anchor } = next.selection;
          let a = from, b = to;
          for (const t of chips(next)) {
            if (t.start < from && from < t.end) a = t.start;
            if (t.start < to && to < t.end) b = t.end;
          }
          if (a !== from || b !== to) next = next.apply(next.tr.setSelection(
            TextSelection.create(next.doc, anchor === from ? a : b, anchor === from ? b : a)));
        }
        view.updateState(next);
        if (tr.docChanged) {
          emitted.current = fromDoc(next.doc);
          latest.current.onChange(emitted.current);
        }
        if (tr.selectionSet && !previous.eq(next.selection)) setPanel(null);
        refresh();
      },
      handleDOMEvents: {
        focus: () => {
          refresh();
          return false;
        },
        blur: () => {
          refresh();
          return false;
        },
        compositionstart: () => {
          hide();
          return false;
        },
        compositionend: () => {
          refresh();
          return false;
        },
        mousedown: () => {
          drag = true;
          hide();
          return false;
        },
        drop: (_, e) => {
          e.preventDefault();
          return true;
        },
      },
      handlePaste(v, e) {
        const text = e.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n');
        if (text) v.dispatch(v.state.tr.insertText(text).scrollIntoView());
        return true;
      },
      clipboardTextSerializer: (s) => s.content.textBetween(0, s.content.size, '\n'),
      handleKeyDown(v, e) {
        if (e.isComposing || v.composing || e.keyCode === 229) return false;
        const p = latest.current;
        const mod = e.ctrlKey || e.metaKey;
        if (p.captures && !mod && !e.altKey && v.state.selection.empty &&
            ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          const left = e.key === 'Backspace' || e.key === 'ArrowLeft';
          const pos = v.state.selection.from;
          const chip = chips(v.state).find(t => left ? t.start < pos && pos <= t.end : t.start <= pos && pos < t.end);
          if (chip) {
            const dest = left ? chip.start : chip.end;
            v.dispatch(e.key.startsWith('Arrow')
              ? v.state.tr.setSelection(TextSelection.create(v.state.doc, e.shiftKey ? pos : dest, dest))
              : v.state.tr.delete(chip.start, chip.end));
            return true;
          }
        }
        const repeat = !mod && !e.altKey && !e.shiftKey && e.key === 'F4';
        const transfer = mod && e.altKey && !e.shiftKey && (e.code === 'KeyC' || e.code === 'KeyV');
        if ((repeat || transfer) && !p.disabled && !v.state.selection.empty) {
          e.stopPropagation();
          if (e.repeat) return true;
          if (repeat) reuse(v, lastFormats, true);
          else if (e.code === 'KeyC') copiedFormats = capture(v);
          else reuse(v, copiedFormats, false);
          return true;
        }
        if (e.key === 'Escape' && toolbar.current) {
          hide();
          e.stopPropagation();
          return true;
        }
        if (e.altKey && !mod && e.code === 'KeyD' && p.split) {
          e.stopPropagation();
          if (!e.repeat) p.split(e.shiftKey);
          return true;
        }
        if (mod && !e.altKey) {
          const type = (
            {
              KeyB: 'bold',
              KeyI: 'italic',
              KeyU: 'underline',
              KeyX: e.shiftKey ? 'strike' : '',
            } as Record<string, string>
          )[e.code];
          if (type) {
            toggleFormat(v, type);
            return true;
          }
          if (e.code === 'KeyZ' || e.code === 'KeyY') {
            (e.shiftKey || e.code === 'KeyY' ? redo : undo)(v.state, v.dispatch);
            return true;
          }
          if (e.code === 'Backslash') {
            const { from, to } = v.state.selection;
            v.dispatch(v.state.tr.removeMark(from, to).setStoredMarks([]));
            return true;
          }
          if (e.code === 'KeyA') {
            v.dispatch(
              v.state.tr.setSelection(
                TextSelection.create(v.state.doc, 0, v.state.doc.content.size),
              ),
            );
            return true;
          }
        }
        if (e.key === 'Enter') {
          if (e.shiftKey) v.dispatch(v.state.tr.insertText('\n').scrollIntoView());
          else p.submit();
          return true;
        }
        if (!mod && !e.altKey && e.key === 'Tab' && !p.split) {
          v.dom.blur();
          return true;
        }
        return !mod && !e.altKey && p.wrap !== false && handlePair(v, e.key);
      },
    });
    editor.current = view;
    if (latest.current.autoFocus) view.focus();
    const up = () => {
      if (drag) {
        drag = false;
        refresh();
      }
    };
    const outside = (e: PointerEvent) => {
      if (
        !toolbar.current?.contains(e.target as Node) &&
        !view.dom.contains(e.target as Node)
      )
        hide();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('mouseup', up);
    window.addEventListener('scroll', refresh, true);
    window.addEventListener('resize', refresh);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('mouseup', up);
      window.removeEventListener('scroll', refresh, true);
      window.removeEventListener('resize', refresh);
      cancelAnimationFrame(frame);
      editor.current = null;
      view.destroy();
    };
  }, []);

  useLayoutEffect(() => {
    const v = editor.current!;
    if (
      props.value.text !== emitted.current.text ||
      props.value.inlineFormats !== emitted.current.inlineFormats
    ) {
      v.updateState(stateFor(props.value));
      emitted.current = props.value;
      setAnchor(null);
      setPanel(null);
    }
  }, [props.value.text, props.value.inlineFormats]);
  useLayoutEffect(() => {
    editor.current?.setProps({ editable: () => !props.disabled });
    if (props.disabled) {
      setAnchor(null);
      setPanel(null);
    }
  }, [props.disabled, props.captures]);
  useLayoutEffect(() => {
    const el = toolbar.current;
    if (!anchor || !el) return;
    const position = () => {
      el.style.left = Math.max(6, Math.min(innerWidth - el.offsetWidth - 6, anchor.x - el.offsetWidth / 2)) + 'px';
      const above = anchor.top - el.offsetHeight - 9;
      el.style.top = Math.max(6, above >= 6 ? above : Math.min(innerHeight - el.offsetHeight - 6, anchor.bottom + 9)) + 'px';
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(el);
    return () => observer.disconnect();
  }, [anchor, panel]);

  const view = editor.current;
  function apply(type: Kind | 'clear', value?: string) {
    if (!view) return;
    const { state } = view;
    const { from, to } = state.selection;
    const tr = closeHistory(state.tr);
    if (type === 'ruby' && panel === 'repeatRuby' && value) {
      addSelectionFormats(tr, lastFormats.map(m =>
        m.type === schema.marks.ruby ? m.type.create({ value }) : m));
    } else if (type === 'clear') tr.removeMark(from, to);
    else if (type === 'ruby' || type === 'color' || type === 'highlight' || type === 'outline') {
      const mark = schema.marks[type];
      if (type === 'ruby') {
        for (const f of fromDoc(state.doc).inlineFormats ?? []) {
          if (f.type === 'ruby' && from < f.end && to > f.start)
            tr.removeMark(f.start, f.end, mark);
        }
      } else tr.removeMark(from, to, mark);
      if (value) tr.addMark(from, to, mark.create({ value }));
    } else if (type === 'emphasis') {
      // Remove the whole overlapping reading even when only part of its base is selected.
      for (const f of fromDoc(state.doc).inlineFormats ?? []) {
        if (f.type === 'ruby' && from < f.end && to > f.start)
          tr.removeMark(f.start, f.end, schema.marks.ruby);
      }
      let all = true;
      state.doc.nodesBetween(from, to, node => {
        if (!schema.marks.emphasis.isInSet(node.marks)) all = false;
      });
      if (all) tr.removeMark(from, to, schema.marks.emphasis);
      else tr.addMark(from, to, schema.marks.emphasis.create());
    } else {
      toggleFormat(view, type);
      if (panel !== 'more') setPanel(null);
      view.focus();
      return;
    }
    view.dispatch(tr);
    if (type !== 'clear') remember(view, type);
    if (panel !== 'more') setPanel(null);
    view.focus();
  }
  function tools(v: EditorView) {
    const { from, to } = v.state.selection;
    function selectedColor(type: Kind) {
      const values = new Set<string>();
      v.state.doc.nodesBetween(from, to, node => {
        values.add(schema.marks[type].isInSet(node.marks)?.attrs.value?.toUpperCase() ?? '');
      });
      return values.size > 1 ? null : [...values][0] ?? '';
    }
    const colors = {
      color: selectedColor('color'),
      highlight: selectedColor('highlight'),
      outline: selectedColor('outline'),
    };
    function selected(type: Kind): boolean | 'mixed' {
      let any = false,
        all = true;
      v.state.doc.nodesBetween(from, to, (node) => {
        if (schema.marks[type].isInSet(node.marks)) any = true;
        else all = false;
      });
      return any && !all ? 'mixed' : any;
    }
    function btn(type: Kind, title: React.ReactNode, action = () => apply(type)) {
      const color = type === 'color' || type === 'highlight' || type === 'outline'
        ? colors[type] : undefined;
      const label = labels[type] + (color === null ? ' · 혼합' : color ? ' · ' + color : '');
      return (
        <button
          key={type}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={color === undefined ? selected(type) : color === null ? 'mixed' : !!color}
          style={type === 'color' && color ? { textDecorationColor: color } : undefined}
          className={'tool-' + type}
          onClick={action}
        >
          {title}
        </button>
      );
    }
    const sizeLabel = selected('large') === true ? '크게' : selected('small') === true ? '작게' : '기본';
    const multiline = /[\r\n]/.test(v.state.doc.textBetween(from, to));
    return createPortal(
      <div
        ref={toolbar}
        className="inline-tools"
        role="toolbar"
        aria-label="글자 서식"
        onMouseDown={(e) => {
          if (!(e.target instanceof HTMLInputElement) && !(e.target as HTMLElement).closest('.custom-color label')) e.preventDefault();
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            setPanel(null);
            setAnchor(null);
            v.focus();
          }
        }}
      >
        <div className="inline-row">
          <button type="button" aria-label={'글자 크기 · ' + sizeLabel} title={'글자 크기 · ' + sizeLabel + ' (크게 → 작게 → 기본)'}
            onClick={() => apply(selected('large') === true || selected('small') === true ? 'small' : 'large')}>
            <span aria-hidden="true">{sizeLabel === '크게' ? 'A⁺' : sizeLabel === '작게' ? 'A⁻' : 'A↕'}</span>
          </button>
          {btn('bold', 'B')}
          {btn('italic', 'I')}
          {btn('underline', 'U')}
          {btn('strike', 'S')}
          <i />
          {btn('color', 'A', () => setPanel(panel === 'color' ? null : 'color'))}
          {btn(
            'highlight',
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="m3 10 8-8 9 9-8 8a2 2 0 0 1-3 0l-6-6a2 2 0 0 1 0-3ZM6 2l6 6"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d="M4 12h13l-6.5 6.5zM20 13s-2.5 3-2.5 4.6a2.5 2.5 0 0 0 5 0C22.5 16 20 13 20 13Z"
                fill={colors.highlight || 'currentColor'}
              />
            </svg>,
            () => setPanel(panel === 'highlight' ? null : 'highlight'),
          )}
          {btn('outline', <span aria-hidden="true" className="outline-icon" style={{ WebkitTextStrokeColor: colors.outline || undefined }}>A</span>, () => setPanel(panel === 'outline' ? null : 'outline'))}
          <i />
          {btn('ruby', '루비', () => {
            const current = fromDoc(v.state.doc).inlineFormats?.find(
              (f) => f.type === 'ruby' && f.start < to && f.end > from,
            );
            setReading(current?.value ?? '');
            setPanel(panel === 'ruby' ? null : 'ruby');
          })}
          <button
            type="button"
            title="더보기 · 크기와 글자 효과"
            aria-label="더보기"
            aria-expanded={panel === 'more'}
            onClick={() => setPanel(panel === 'more' ? null : 'more')}
          >
            •••
          </button>
          <i />
          <button
            type="button"
            title={'마지막 서식 반복 (F4) · ' + (lastFormats.map(m =>
              labels[m.type.name as Kind] + (m.attrs.value && m.type !== schema.marks.ruby ? ' ' + m.attrs.value : '')
            ).join(' + ') || '기록 없음')}
            aria-label="마지막 서식 반복"
            aria-keyshortcuts="F4"
            disabled={!lastFormats.length}
            onClick={() => reuse(v, lastFormats, true)}
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m16 2 4 4-4 4M20 6H8a5 5 0 0 0-5 5m5 11-4-4 4-4m-4 4h12a5 5 0 0 0 5-5" />
            </svg>
          </button>
          <button
            type="button"
            title="서식 제거"
            aria-label="서식 제거"
            onClick={() => apply('clear')}
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="m3 14 11-11 7 7-11 11H9zM8 9l7 7M10 21h11" /></svg>
          </button>
        </div>
        {panel === 'more' && (
          <div className="inline-more" role="group" aria-label="크기와 글자 효과">
            <div className="inline-row">
              {staticTones.map((k) => btn(k, labels[k]))}
            </div>
            <div className="inline-row">
              {motions.map((k) => btn(k, labels[k]))}
            </div>
          </div>
        )}
        {(panel === 'color' || panel === 'highlight' || panel === 'outline') && (
          <ColorPalette key={panel + ':' + from + ':' + to} value={colors[panel] ?? ''}
            onDismiss={() => { setPanel(null); v.focus(); }}
            resetLabel={labels[panel] + ' 해제'} onReset={() => apply(panel)}
            onApply={color => apply(panel, color)} />
        )}
        {(panel === 'ruby' || panel === 'repeatRuby') && (
          <div className="inline-row">
            {multiline ? (
              <small>한 줄 안에서 선택해 주세요.</small>
            ) : (
              <>
                <input
                  autoFocus
                  aria-label="루비 읽는 글자"
                  placeholder="읽는 글자"
                  value={reading}
                  onChange={(e) => setReading(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (reading.trim()) apply('ruby', reading.trim());
                    }
                  }}
                />
                <button
                  type="button"
                  className="primary"
                  disabled={!reading.trim()}
                  onClick={() => apply('ruby', reading.trim())}
                >
                  적용
                </button>
              </>
            )}
            <button type="button" onClick={() => {
              if (panel === 'ruby') apply('ruby');
              else { setPanel(null); v.focus(); }
            }}>
              {panel === 'ruby' ? '해제' : '취소'}
            </button>
          </div>
        )}
      </div>,
      document.body,
    );
  }
  return (
    <>
      <div
        ref={host}
        className={props.className ? 'rich-editor ' + props.className : 'rich-editor'}
        data-placeholder={props.placeholder}
        data-empty={!props.value.text}
        aria-disabled={!!props.disabled}
      />
      {anchor && view && tools(view)}
    </>
  );
}
