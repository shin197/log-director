import { PROJECT_FORMAT, validateLogStudioProject, type Project } from './core.ts';
import type { FileSystemFileHandleLike } from './fileSystemAccess.ts';
import { SYSTEM_CHARACTER_ID } from './systemCharacter.ts';

export const AUTOSAVE_DB_NAME = 'log-director';
export const AUTOSAVE_DB_VERSION = 1;
export const AUTOSAVE_STORE_NAME = 'autosave';
export const AUTOSAVE_KEY = 'log-director:autosave';
export const AUTOSAVE_HANDLE_KEY = 'log-director:autosave-handle';
export const LEGACY_AUTOSAVE_DB_NAME = 'log-studio';
export const LEGACY_AUTOSAVE_KEY = 'log-studio:autosave';

export type AutosavePayload = {
  version: 1;
  savedAt: number;
  project: Project;
};

export function isMeaningfulProject(p: Project): boolean {
  if (p.blocks.length > 0) return true;
  if (p.original.length > 0) return true;
  if (p.title.trim() && p.title.trim() !== '새 로그') return true;
  if (p.characters?.some(c => c.id === SYSTEM_CHARACTER_ID && c.systemBadge)) return true;
  return false;
}

export function formatRelativeTime(savedAt: number, now = Date.now()): string {
  const diffMs = Math.max(0, now - savedAt);
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffMin < 1) return '방금 전';
  if (diffMin < 60) return `${diffMin}분 전`;
  if (diffHour < 24) return `${diffHour}시간 전`;
  if (diffDay < 7) return `${diffDay}일 전`;

  const d = new Date(savedAt);
  const month = d.getMonth() + 1;
  const date = d.getDate();
  return `${month}월 ${date}일`;
}

function openAutosaveDb(dbName = AUTOSAVE_DB_NAME): Promise<IDBDatabase | null> {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!idb) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    const req = idb.open(dbName, AUTOSAVE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(AUTOSAVE_STORE_NAME)) {
        db.createObjectStore(AUTOSAVE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 열기 실패'));
  });
}

async function idbGet(key: string, dbName = AUTOSAVE_DB_NAME): Promise<unknown> {
  const db = await openAutosaveDb(dbName);
  if (!db) return undefined;
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(AUTOSAVE_STORE_NAME, 'readonly');
      const store = tx.objectStore(AUTOSAVE_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB 읽기 실패'));
    });
  } finally {
    db.close();
  }
}

async function idbPut(key: string, value: unknown): Promise<boolean> {
  const db = await openAutosaveDb(AUTOSAVE_DB_NAME);
  if (!db) return false;
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUTOSAVE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AUTOSAVE_STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 쓰기 실패'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 쓰기 중단'));
    });
    return true;
  } finally {
    db.close();
  }
}

async function idbDelete(key: string, dbName = AUTOSAVE_DB_NAME): Promise<void> {
  const db = await openAutosaveDb(dbName);
  if (!db) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUTOSAVE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AUTOSAVE_STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 삭제 실패'));
    });
  } finally {
    db.close();
  }
}

export async function saveAutosave(p: Project, now = Date.now()): Promise<boolean> {
  if (!isMeaningfulProject(p)) return false;
  try {
    const payload: AutosavePayload = {
      version: 1,
      savedAt: now,
      project: { ...p, format: PROJECT_FORMAT },
    };
    return await idbPut(AUTOSAVE_KEY, payload);
  } catch (err) {
    console.warn('자동저장 실패 (IndexedDB):', err);
    return false;
  }
}

function parseAutosaveRecord(parsed: unknown): AutosavePayload | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  if (!record.savedAt || typeof record.savedAt !== 'number') return null;

  const project = validateLogStudioProject(record.project);
  if (!isMeaningfulProject(project)) return null;

  return {
    version: 1,
    savedAt: record.savedAt,
    project,
  };
}

export async function loadAutosave(): Promise<AutosavePayload | null> {
  try {
    const record = await idbGet(AUTOSAVE_KEY, AUTOSAVE_DB_NAME);
    if (record !== undefined) {
      return parseAutosaveRecord(record);
    }

    // 구 식별자(log-studio) IndexedDB 호환 읽기
    const legacyIdbRecord = await idbGet(LEGACY_AUTOSAVE_KEY, LEGACY_AUTOSAVE_DB_NAME);
    if (legacyIdbRecord !== undefined) {
      return parseAutosaveRecord(legacyIdbRecord);
    }

    // 기존 localStorage 자동저장 데이터가 남아 있는 경우 1회 호환 읽기
    const legacyRaw =
      globalThis.localStorage?.getItem(AUTOSAVE_KEY) ??
      globalThis.localStorage?.getItem(LEGACY_AUTOSAVE_KEY);
    if (!legacyRaw) return null;
    return parseAutosaveRecord(JSON.parse(legacyRaw));
  } catch (err) {
    console.warn('자동저장 불러오기 실패:', err);
    return null;
  }
}

export async function clearAutosave(): Promise<void> {
  try {
    await idbDelete(AUTOSAVE_KEY, AUTOSAVE_DB_NAME);
  } catch {
    // ignore
  }
  try {
    await idbDelete(AUTOSAVE_HANDLE_KEY, AUTOSAVE_DB_NAME);
  } catch {
    // ignore
  }
  try {
    await idbDelete(LEGACY_AUTOSAVE_KEY, LEGACY_AUTOSAVE_DB_NAME);
  } catch {
    // ignore
  }
  try {
    globalThis.localStorage?.removeItem(AUTOSAVE_KEY);
    globalThis.localStorage?.removeItem(LEGACY_AUTOSAVE_KEY);
  } catch {
    // ignore
  }
}

export async function saveAutosaveFileHandle(
  handle: FileSystemFileHandleLike | null,
): Promise<void> {
  try {
    if (!handle) {
      await idbDelete(AUTOSAVE_HANDLE_KEY, AUTOSAVE_DB_NAME);
      return;
    }
    await idbPut(AUTOSAVE_HANDLE_KEY, handle);
  } catch {
    // FileSystemFileHandle 직렬화를 지원하지 않는 환경은 조용히 무시
  }
}

export async function loadAutosaveFileHandle(): Promise<FileSystemFileHandleLike | null> {
  try {
    const raw = await idbGet(AUTOSAVE_HANDLE_KEY, AUTOSAVE_DB_NAME);
    if (
      raw &&
      typeof raw === 'object' &&
      'name' in raw &&
      typeof (raw as { name?: unknown }).name === 'string' &&
      'createWritable' in raw &&
      typeof (raw as { createWritable?: unknown }).createWritable === 'function'
    ) {
      return raw as FileSystemFileHandleLike;
    }
    return null;
  } catch {
    return null;
  }
}
