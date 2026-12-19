import type { Block, Character, Project } from './core.ts';
export const SYSTEM_CHARACTER_ID = 'builtin:system';
export const SYSTEM_LABEL = '시스템 메시지';
export const DEFAULT_SYSTEM_BADGE = 'SYSTEM';

export function systemBadgeText(value?: string): string {
  return (typeof value === 'string' && value.trim()) || DEFAULT_SYSTEM_BADGE;
}

export function systemCharacter(value?: string): Character {
  const badge = systemBadgeText(value);
  return {
    id: SYSTEM_CHARACTER_ID,
    ...(badge === DEFAULT_SYSTEM_BADGE ? {} : { systemBadge: badge }),
    name: SYSTEM_LABEL,
    iconUrl: '',
    color: '#888888',
    faces: [],
  };
}
export function updateSystemBadge(p: Project, value: string): Project {
  return {
    ...p,
    characters: (p.characters ?? []).map(c => {
      if (c.id !== SYSTEM_CHARACTER_ID) return c;
      const { systemBadge: _, ...rest } = c;
      return { ...rest, ...systemCharacter(value) };
    }),
  };
}
export function asSystemMessage(block: Block): Block {
  const { speaker: _speaker, ...rest } = block;
  return {
    ...rest,
    characterId: SYSTEM_CHARACTER_ID,
    sourceType: 'system',
    iconUrl: '',
    color: '',
  };
}
export function ensureSystemCharacter(p: Project): Project {
  return {
    ...p,
    characters: [
      ...(p.characters ?? []).filter((c) => c.id !== SYSTEM_CHARACTER_ID),
      systemCharacter(p.characters?.find(c => c.id === SYSTEM_CHARACTER_ID)?.systemBadge),
    ],
    blocks: p.blocks.map((b) =>
      b.sourceType === 'system' || b.characterId === SYSTEM_CHARACTER_ID
        ? asSystemMessage(b)
        : b,
    ),
  };
}
