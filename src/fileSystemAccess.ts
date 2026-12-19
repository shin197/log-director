import {
  LEGACY_PROJECT_FORMAT,
  PROJECT_FORMAT,
  type Project,
} from './core.ts';

export type FilePermissionMode = 'read' | 'readwrite';

export interface WritableFileStreamLike {
  write(data: string | Blob | BufferSource): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemFileHandleLike {
  readonly name: string;
  getFile(): Promise<{ name: string; text(): Promise<string> }>;
  createWritable(): Promise<WritableFileStreamLike>;
  queryPermission?(descriptor?: { mode?: FilePermissionMode }): Promise<PermissionState>;
  requestPermission?(descriptor?: { mode?: FilePermissionMode }): Promise<PermissionState>;
}

export interface FilePickerTypeOption {
  description?: string;
  accept: Record<string, string[]>;
}

export interface SaveFilePickerOptionsLike {
  suggestedName?: string;
  types?: FilePickerTypeOption[];
}

export interface OpenFilePickerOptionsLike {
  multiple?: boolean;
  types?: FilePickerTypeOption[];
}

export interface FileSystemPickerEnv {
  showSaveFilePicker?: (
    options?: SaveFilePickerOptionsLike,
  ) => Promise<FileSystemFileHandleLike>;
  showOpenFilePicker?: (
    options?: OpenFilePickerOptionsLike,
  ) => Promise<FileSystemFileHandleLike[]>;
}

export const PROJECT_FILE_PICKER_TYPES: FilePickerTypeOption[] = [
  {
    description: 'Log Director 프로젝트 (.project.json)',
    accept: { 'application/json': ['.project.json', '.json'] },
  },
];

export const OPEN_LOG_PICKER_TYPES: FilePickerTypeOption[] = [
  {
    description: '로그 및 프로젝트 파일 (.json, .html, .md, .txt)',
    accept: {
      'application/json': ['.json'],
      'text/html': ['.html', '.htm'],
      'text/markdown': ['.md', '.markdown'],
      'text/plain': ['.txt'],
    },
  },
];

export function getDefaultPickerEnv(): FileSystemPickerEnv {
  const g = globalThis as unknown as FileSystemPickerEnv;
  return {
    showSaveFilePicker:
      typeof g.showSaveFilePicker === 'function'
        ? g.showSaveFilePicker.bind(globalThis)
        : undefined,
    showOpenFilePicker:
      typeof g.showOpenFilePicker === 'function'
        ? g.showOpenFilePicker.bind(globalThis)
        : undefined,
  };
}

/**
 * 열려는 텍스트가 Log Director(또는 구버전 Log Studio) 프로젝트 JSON인지 판별합니다.
 * 원본 코코포리아 로그나 내보내기 JSON/HTML/MD/TXT는 false를 반환하여
 * 사용자의 원본 입력 파일이 Ctrl+S로 덮어쓰이지 않도록 보호합니다.
 */
export function isProjectJsonText(raw: string): boolean {
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    return (
      parsed !== null &&
      typeof parsed === 'object' &&
      (parsed.format === PROJECT_FORMAT || parsed.format === LEGACY_PROJECT_FORMAT)
    );
  } catch {
    return false;
  }
}

/**
 * Windows/macOS 파일명 금지 문자를 안전한 문자로 치환하여 기본 프로젝트 파일명을 생성합니다.
 */
export function suggestProjectFilename(title: string): string {
  const sanitized = title
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .trim()
    .replace(/\.+$/, '');
  const base = sanitized || 'log';
  return base.toLowerCase().endsWith('.project.json') ? base : `${base}.project.json`;
}

/**
 * 프로젝트를 저장용 JSON 문자열로 직렬화합니다. 항상 최신 식별자('log-director')로 저장합니다.
 */
export function serializeProjectForSave(project: Project): string {
  const preserve = project.display?.preserveOriginals ?? true;
  const toSave: Project = {
    ...(preserve ? project : { ...project, original: [] }),
    format: PROJECT_FORMAT,
  };
  return JSON.stringify(toSave, null, 2);
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: string }).name === 'AbortError'
  );
}

function isSecurityFallbackError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('name' in err)) return false;
  const name = (err as { name?: string }).name;
  return name === 'SecurityError';
}

export async function ensureFileReadWritePermission(
  handle: FileSystemFileHandleLike,
): Promise<boolean> {
  if (typeof handle.queryPermission === 'function') {
    const state = await handle.queryPermission({ mode: 'readwrite' });
    if (state === 'granted') return true;
  }
  if (typeof handle.requestPermission === 'function') {
    const nextState = await handle.requestPermission({ mode: 'readwrite' });
    return nextState === 'granted';
  }
  return true;
}

async function writeTextToHandle(
  handle: FileSystemFileHandleLike,
  content: string,
): Promise<void> {
  const granted = await ensureFileReadWritePermission(handle);
  if (!granted) {
    throw new Error(`'${handle.name}' 파일에 대한 쓰기 권한이 허용되지 않았습니다.`);
  }
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

export type SaveProjectResult =
  | {
      status: 'saved';
      handle: FileSystemFileHandleLike | null;
      fileName: string;
      method: 'overwrite' | 'picker' | 'download';
    }
  | {
      status: 'cancelled';
    };

export async function saveProjectWithFileSystem({
  content,
  suggestedName,
  handle,
  saveAs = false,
  env = getDefaultPickerEnv(),
  fallbackDownload,
}: {
  content: string;
  suggestedName: string;
  handle: FileSystemFileHandleLike | null;
  saveAs?: boolean;
  env?: FileSystemPickerEnv;
  fallbackDownload: (content: string, fileName: string) => void;
}): Promise<SaveProjectResult> {
  if (handle && !saveAs) {
    try {
      await writeTextToHandle(handle, content);
      return {
        status: 'saved',
        handle,
        fileName: handle.name,
        method: 'overwrite',
      };
    } catch (err) {
      if (isAbortError(err)) return { status: 'cancelled' };
      throw err;
    }
  }

  if (typeof env.showSaveFilePicker === 'function') {
    let picked: FileSystemFileHandleLike;
    try {
      picked = await env.showSaveFilePicker({
        suggestedName,
        types: PROJECT_FILE_PICKER_TYPES,
      });
    } catch (err) {
      if (isAbortError(err)) return { status: 'cancelled' };
      if (isSecurityFallbackError(err)) {
        fallbackDownload(content, suggestedName);
        return {
          status: 'saved',
          handle: null,
          fileName: suggestedName,
          method: 'download',
        };
      }
      throw err;
    }

    try {
      await writeTextToHandle(picked, content);
      return {
        status: 'saved',
        handle: picked,
        fileName: picked.name,
        method: 'picker',
      };
    } catch (err) {
      if (isAbortError(err)) return { status: 'cancelled' };
      throw err;
    }
  }

  fallbackDownload(content, suggestedName);
  return {
    status: 'saved',
    handle: null,
    fileName: suggestedName,
    method: 'download',
  };
}

export type OpenFileWithPickerResult =
  | {
      status: 'opened';
      name: string;
      raw: string;
      handle: FileSystemFileHandleLike | null;
      isProjectFile: boolean;
    }
  | { status: 'cancelled' }
  | { status: 'unsupported' };

export async function openFileWithFileSystem(
  env: FileSystemPickerEnv = getDefaultPickerEnv(),
): Promise<OpenFileWithPickerResult> {
  if (typeof env.showOpenFilePicker !== 'function') {
    return { status: 'unsupported' };
  }
  try {
    const handles = await env.showOpenFilePicker({
      multiple: false,
      types: OPEN_LOG_PICKER_TYPES,
    });
    const picked = handles[0];
    if (!picked) return { status: 'cancelled' };
    const file = await picked.getFile();
    const raw = await file.text();
    const isProjectFile = isProjectJsonText(raw);
    return {
      status: 'opened',
      name: file.name,
      raw,
      handle: isProjectFile ? picked : null,
      isProjectFile,
    };
  } catch (err) {
    if (isAbortError(err)) return { status: 'cancelled' };
    if (isSecurityFallbackError(err)) return { status: 'unsupported' };
    throw err;
  }
}
