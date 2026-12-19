import { isSafeImageUrl } from './importFormats';
import { resolveImageUrl } from './imagePool';
import { useImagePool } from './ImagePoolContext';

export function SystemAvatar() {
  return (
    <span className="char-avatar-fallback" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="3" />
        <path d="M6 9l3 3-3 3m6 0h5" />
      </svg>
    </span>
  );
}

export function CharacterAvatar({
  url,
  fallback,
  color,
}: {
  url: string;
  fallback?: string;
  color?: string;
}) {
  const images = useImagePool();
  const resolved = resolveImageUrl(url, images);
  return isSafeImageUrl(resolved) ? (
    <img
      className="char-avatar-img"
      src={resolved}
      alt=""
      data-loupe-label={fallback || undefined}
      width="44"
      height="44"
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    <span className="char-avatar-fallback" style={{ borderColor: color || undefined }}>
      {(fallback || '?').slice(0, 1)}
    </span>
  );
}

export function CharacterCard({
  system,
  name,
  iconUrl,
  color,
}: {
  system?: boolean;
  name: string;
  iconUrl: string;
  color?: string;
}) {
  return (
    <span className="char-nav-main">
      {system ? <SystemAvatar /> : <CharacterAvatar url={iconUrl} fallback={name} color={color} />}
      <strong style={{ color: color || undefined }}>{name}</strong>
    </span>
  );
}
