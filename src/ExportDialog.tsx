import { useEffect, useMemo, useRef, useState } from 'react';
import type { Block, Project } from './core';
import { exportLog, type ExportFormat } from './export';
import { collectChannels } from './channels';
import { resolveImageUrl } from './imagePool';
import { compileQuery, compileQueryUnion } from './query';
import { computeSceneRanges, computeSectionRanges } from './scenes';
import { SearchBar } from './SearchBar';
import { notifyError } from './Toast';

const formats: {
  id: ExportFormat;
  label: string;
  description: string;
  btnClass: string;
}[] = [
  {
    id: 'html',
    label: 'HTML',
    description: '초상화·색상이 포함된 웹 문서',
    btnClass: 'mb-led-btn-primary',
  },
  {
    id: 'txt',
    label: 'TXT',
    description: '캐릭터·시각·본문 일반 텍스트',
    btnClass: 'mb-led-btn-txt',
  },
  {
    id: 'json',
    label: 'JSON',
    description: '완성 로그 데이터 (프로젝트와 별개)',
    btnClass: 'mb-led-btn-json',
  },
  {
    id: 'md',
    label: 'Markdown',
    description: '제목·캐릭터·시스템 인용문',
    btnClass: 'mb-led-btn-md',
  },
];

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error());
    reader.onerror = () => reject(reader.error ?? new Error());
    reader.readAsDataURL(blob);
  });
}

export function ExportDialog({
  project,
  onClose,
}: {
  project: Project;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<ExportFormat>('html');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<string[]>([]);
  const [showSystemChannel, setShowSystemChannel] = useState(true);
  const [inlineMotion,setInlineMotion]=useState(true);
  const [includeFormats,setIncludeFormats]=useState(false);
  const [encodeBase64, setEncodeBase64] = useState(false);
  const [includeSceneToc, setIncludeSceneToc] = useState(false);
  const [urlToBase64, setUrlToBase64] = useState<Record<string, string>>({});
  const [encoding, setEncoding] = useState(false);

  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const channels = useMemo(() => collectChannels(project.blocks), [project.blocks]);

  const activeFilters = useMemo(
    () => [...filters, ...(query.trim() ? [query.trim()] : [])],
    [filters, query],
  );
  const hasFilter = activeFilters.length > 0;

  const filteredBlocks = useMemo(() => {
    if (!hasFilter) return project.blocks;
    const predicate = compileQueryUnion(
      activeFilters,
      project.characters ?? [],
      project.scenes ?? [],
      project.blocks,
      project.styles?.cards,
    );
    return predicate ? project.blocks.filter(predicate) : project.blocks;
  }, [
    project.blocks,
    project.characters,
    project.scenes,
    project.styles?.cards,
    activeFilters,
    hasFilter,
  ]);

  function handleAddFilter() {
    const trimmed = query.trim();
    if (!trimmed) {
      notifyError('추가할 검색 필터 조건을 입력해주세요.');
      searchInput.current?.focus();
      return;
    }
    try {
      compileQuery(
        trimmed,
        project.characters ?? [],
        project.scenes ?? [],
        project.blocks,
        project.styles?.cards,
      );
      setFilters((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
      setQuery('');
      searchInput.current?.focus();
    } catch (err) {
      notifyError(err);
      searchInput.current?.focus();
    }
  }

  const exportedSceneCount = useMemo(() => {
    const ranges = computeSceneRanges(project.scenes ?? [], project.blocks);
    if (!ranges.length) return 0;
    const filteredIds = new Set(filteredBlocks.map((b) => b.id));
    return ranges.filter((r) => [...r.blockIds].some((id) => filteredIds.has(id))).length;
  }, [project.scenes, project.blocks, filteredBlocks]);

  const exportedSectionCount = useMemo(() => {
    const ranges = computeSectionRanges(
      project.sections ?? [],
      project.scenes ?? [],
      project.blocks,
    );
    if (!ranges.length) return 0;
    const filteredIds = new Set(filteredBlocks.map((b) => b.id));
    return ranges.filter((r) => [...r.blockIds].some((id) => filteredIds.has(id))).length;
  }, [project.sections, project.scenes, project.blocks, filteredBlocks]);

  useEffect(() => {
    if (!encodeBase64) {
      setEncoding(false);
      return;
    }
    const urls = [
      ...new Set(
        project.blocks
          .flatMap((b: Block) => [
            resolveImageUrl(b.iconUrl, project.images).trim(),
            resolveImageUrl(b.nodeData?.imageUrl, project.images).trim(),
          ])
          .filter((u) => /^https?:\/\//i.test(u) && !(u in urlToBase64)),
      ),
    ];
    if (!urls.length) {
      setEncoding(false);
      return;
    }

    let cancelled = false;
    setEncoding(true);
    Promise.all(
      urls.map(async (url) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return null;
          const blob = await res.blob();
          const dataUrl = await blobToDataUrl(blob);
          return [url, dataUrl] as const;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      if (Object.keys(next).length > 0) {
        setUrlToBase64((prev) => ({ ...prev, ...next }));
      }
      setEncoding(false);
    });

    return () => {
      cancelled = true;
    };
  }, [encodeBase64, project.blocks, urlToBase64]);

  const content = useMemo(
    () =>
      exportLog(project, format, {
        query,
        filters,
        inlineMotion, includeFormats,
        showSystemChannel,
        encodeBase64,
        urlToBase64,
        includeSceneToc: format === 'html' && includeSceneToc,
      }),
    [
      project,
      inlineMotion, includeFormats,
      format,
      query,
      filters,
      showSystemChannel,
      encodeBase64,
      urlToBase64,
      includeSceneToc,
    ],
  );

  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);

  function download() {
    const mime = {
      html: 'text/html',
      txt: 'text/plain',
      json: 'application/json',
      md: 'text/markdown',
    }[format];
    const url = URL.createObjectURL(
      new Blob([content], { type: mime + ';charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = (project.title.replace(/[<>:"/\\|?*]/g, '_') || 'log') + '.' + format;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const sizeKb = (new Blob([content]).size / 1024).toFixed(1);
  const activeFormat = formats.find((f) => f.id === format) ?? formats[0];

  return (
    <dialog ref={dialog} className="export-dialog" onCancel={onClose}>
      <div className="export-heading">
        <div className="export-heading-left">
          <h2>로그 내보내기</h2>
          <span className="count-pill">
            {hasFilter
              ? `${filteredBlocks.length.toLocaleString()} / ${project.blocks.length.toLocaleString()}개`
              : `${project.blocks.length.toLocaleString()}개`}{' '}
            · {sizeKb} KB
          </span>
        </div>
        <button
          type="button"
          className="ghost icon-btn"
          aria-label="내보내기 닫기"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="export-filter-bar">
        <div className="style-filter-adder">
          <div className="style-filter-searchbar">
            <SearchBar
              inputRef={searchInput}
              query={query}
              searchActive={hasFilter}
              blocks={project.blocks}
              characters={project.characters ?? []}
              channels={channels}
              scenes={project.scenes ?? []}
              styleCards={project.styles?.cards ?? []}
              onActivate={() => {}}
              onChangeQuery={setQuery}
            />
          </div>
          <button
            type="button"
            className="primary compact-btn export-filter-add-btn"
            onClick={handleAddFilter}
            title="현재 검색 조건을 OR 필터로 추가"
          >
            ＋ 필터 추가
          </button>
        </div>
        {filters.length > 0 && (
          <div className="export-filter-chips" aria-label="적용된 OR 필터 목록">
            {filters.map((f, idx) => (
              <div key={f} className="export-filter-chip-group">
                {idx > 0 && <span className="export-filter-or">OR</span>}
                <span className="search-chip style-usage-chip" title={`필터: ${f}`}>
                  <span className="search-chip-label">{f}</span>
                  <button
                    type="button"
                    className="search-chip-remove"
                    aria-label={`${f} 필터 삭제`}
                    onClick={() =>
                      setFilters((prev) => prev.filter((item) => item !== f))
                    }
                  >
                    ×
                  </button>
                </span>
              </div>
            ))}
            <button
              type="button"
              className="compact-btn ghost export-filter-clear-btn"
              onClick={() => {
                setFilters([]);
                setQuery('');
              }}
            >
              전체 해제
            </button>
          </div>
        )}
      </div>
      <div className="export-body">
        <section className="export-options">
          {formats.map((option) => (
            <label
              key={option.id}
              className={format === option.id ? 'format-option active' : 'format-option'}
            >
              <input
                type="radio"
                name="export-format"
                checked={format === option.id}
                onChange={() => setFormat(option.id)}
              />
              <span>
                <strong>{option.label}</strong>
                <small>{option.description}</small>
              </span>
            </label>
          ))}
          <div className="export-extra-options">
            {format==='html' && <label className="check-field"><input type="checkbox" checked={inlineMotion} onChange={e=>setInlineMotion(e.target.checked)}/>글자 애니메이션 (CSS)</label>}
            {format==='json' && <label className="check-field"><input type="checkbox" checked={includeFormats} onChange={e=>setIncludeFormats(e.target.checked)}/>인라인 서식 정보 포함</label>}
            <label className="check-field">
              <input
                type="checkbox"
                checked={showSystemChannel}
                onChange={(e) => setShowSystemChannel(e.target.checked)}
              />
              <span>시스템 메시지 채널 표시</span>
            </label>
            <label className="check-field">
              <input
                type="checkbox"
                checked={encodeBase64}
                onChange={(e) => setEncodeBase64(e.target.checked)}
              />
              <span>URL 이미지를 모두 Base64로 인코딩</span>
            </label>
            {format === 'html' && (
              <label
                className="check-field"
                title="북마크된 장면과 하위 섹션을 상단 목차로 정리하고, 장면 이동 버튼 및 섹션 접기/펼치기(<details>)를 추가합니다."
              >
                <input
                  type="checkbox"
                  checked={includeSceneToc}
                  onChange={(e) => setIncludeSceneToc(e.target.checked)}
                />
                <span>
                  목차{' '}
                  <small className="muted-note">
                    (
                    {exportedSceneCount > 0
                      ? exportedSectionCount > 0
                        ? `장면 ${exportedSceneCount}개 · 섹션 ${exportedSectionCount}개`
                        : `장면 ${exportedSceneCount}개`
                      : '장면 없음'}
                    )
                  </small>
                </span>
              </label>
            )}
            {encoding && (
              <small className="muted-note">
                외부 이미지를 Base64로 인코딩하는 중...
              </small>
            )}
          </div>
          <small className="muted-note">
            스타일 카드처럼 여러 필터를 추가하면 OR(합집합) 조건으로 메시지가
            추출됩니다.
          </small>
        </section>
        <section className="export-preview" aria-label="내보내기 미리보기">
          {format === 'html' ? (
            <iframe title="HTML 로그 미리보기" sandbox="" srcDoc={content} />
          ) : (
            <pre>{content}</pre>
          )}
        </section>
      </div>
      <footer className="export-footer">
        <span className="muted-note">{format.toUpperCase()} 미리보기</span>
        <div className="export-footer-actions">
          <button type="button" className="ghost" onClick={onClose}>
            닫기
          </button>
          <button
            type="button"
            className={activeFormat.btnClass}
            onClick={download}
            disabled={!format || encoding}
          >
            {format.toUpperCase()} 다운로드
          </button>
        </div>
      </footer>
    </dialog>
  );
}
