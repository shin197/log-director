export type LoupeTarget = {
  src: string;
  label?: string;
  naturalWidth?: number;
  naturalHeight?: number;
};

export function isLoupeKeyEvent(e: { code?: string; key?: string }): boolean {
  return e.code === 'KeyQ' || e.key?.toLowerCase() === 'q';
}

export function isTextEditingElement(el: Element | null | undefined): boolean {
  if (!el || typeof el.closest !== 'function') return false;
  return Boolean(
    el.closest('input,textarea,select,[contenteditable="true"],[contenteditable=""]'),
  );
}

export function computeLoupeDisplaySize(
  naturalWidth: number,
  naturalHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): { width?: number; height?: number } {
  if (
    naturalWidth <= 0 ||
    naturalHeight <= 0 ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return {};
  }
  const maxW = Math.max(180, Math.min(760, Math.round(viewportWidth * 0.78)));
  const maxH = Math.max(180, Math.min(680, Math.round(viewportHeight * 0.74)));
  const minLongEdge = Math.min(320, maxW, maxH);

  let scale = 1;
  const maxNaturalEdge = Math.max(naturalWidth, naturalHeight);
  if (maxNaturalEdge < minLongEdge) {
    scale = Math.min(4, minLongEdge / maxNaturalEdge);
  }
  const fitScale = Math.min(maxW / (naturalWidth * scale), maxH / (naturalHeight * scale));
  if (fitScale < 1) {
    scale *= fitScale;
  }

  return {
    width: Math.max(1, Math.round(naturalWidth * scale)),
    height: Math.max(1, Math.round(naturalHeight * scale)),
  };
}

type ElementLike = Element & {
  currentSrc?: string;
  src?: string;
  alt?: string;
  naturalWidth?: number;
  naturalHeight?: number;
};

function readImgTarget(img: ElementLike, fallbackContainer?: Element | null): LoupeTarget | null {
  if (img.classList?.contains('image-loupe-img')) return null;
  const src = (img.currentSrc || img.src || img.getAttribute?.('src') || '').trim();
  if (!src) return null;
  const rawLabel =
    img.getAttribute?.('data-loupe-label') ||
    fallbackContainer?.getAttribute?.('data-loupe-label') ||
    img.alt ||
    img.getAttribute?.('alt') ||
    '';
  const label = rawLabel.trim() || undefined;
  const nw = typeof img.naturalWidth === 'number' && img.naturalWidth > 0 ? img.naturalWidth : undefined;
  const nh = typeof img.naturalHeight === 'number' && img.naturalHeight > 0 ? img.naturalHeight : undefined;
  return {
    src,
    ...(label ? { label } : {}),
    ...(nw ? { naturalWidth: nw } : {}),
    ...(nh ? { naturalHeight: nh } : {}),
  };
}

const PORTRAIT_CONTAINER_SELECTOR =
  '.face-options button, .face-btn-avatar, .face-image-btn, .avatar, .char-avatar, .face-image-preview-box, .quick-slot-btn';

export function resolveLoupeImageFromElements(
  elements: ArrayLike<Element>,
): LoupeTarget | null {
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i] as ElementLike;
    if (!el || typeof el.tagName !== 'string') continue;
    if (el.tagName.toUpperCase() === 'IMG') {
      const hit = readImgTarget(el);
      if (hit) return hit;
    }
  }

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el || typeof el.matches !== 'function') continue;
    if (el.matches(PORTRAIT_CONTAINER_SELECTOR)) {
      const nestedImg = el.querySelector?.('img') as ElementLike | null;
      if (nestedImg) {
        const hit = readImgTarget(nestedImg, el);
        if (hit) return hit;
      }
    }
  }

  return null;
}
