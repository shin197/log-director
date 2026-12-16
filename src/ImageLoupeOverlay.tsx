import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  computeLoupeDisplaySize,
  isLoupeKeyEvent,
  isTextEditingElement,
  resolveLoupeImageFromElements,
  type LoupeTarget,
} from './imageLoupe';

export function ImageLoupeOverlay() {
  const [target, setTarget] = useState<LoupeTarget | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const holdingKeyRef = useRef(false);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateFromPoint = (x: number, y: number): LoupeTarget | null => {
      if (typeof document.elementsFromPoint !== 'function') return null;
      const elements = document.elementsFromPoint(x, y);
      return resolveLoupeImageFromElements(elements);
    };

    const closeLoupe = () => {
      holdingKeyRef.current = false;
      setTarget(null);
    };

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current = { x: e.clientX, y: e.clientY };
      if (holdingKeyRef.current) {
        const next = updateFromPoint(e.clientX, e.clientY);
        if (next) {
          setTarget((prev) =>
            prev && prev.src === next.src && prev.label === next.label ? prev : next,
          );
        }
      }
    };

    const onPointerLeave = () => {
      pointerRef.current = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isLoupeKeyEvent(e)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isTextEditingElement(document.activeElement)) return;
      if (isTextEditingElement(e.target as Element | null)) return;
      if (e.repeat && holdingKeyRef.current) return;

      const pos = pointerRef.current;
      if (!pos) return;
      const found = updateFromPoint(pos.x, pos.y);
      if (!found) return;

      e.preventDefault();
      holdingKeyRef.current = true;
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      setTarget(found);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!holdingKeyRef.current) return;
      if (isLoupeKeyEvent(e)) {
        closeLoupe();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden && holdingKeyRef.current) {
        closeLoupe();
      }
    };

    const onResize = () => {
      if (holdingKeyRef.current) {
        setViewport({ width: window.innerWidth, height: window.innerHeight });
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', closeLoupe);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', closeLoupe);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useLayoutEffect(() => {
    const el = overlayRef.current as
      | (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void })
      | null;
    if (!el || !target) return;
    if (typeof el.showPopover === 'function') {
      try {
        el.showPopover();
      } catch {
        // Ignore browsers without manual popover support or already-shown state
      }
    }
    return () => {
      if (typeof el.hidePopover === 'function') {
        try {
          el.hidePopover();
        } catch {
          // Ignore
        }
      }
    };
  }, [target]);

  if (!target) return null;

  const size =
    target.naturalWidth && target.naturalHeight
      ? computeLoupeDisplaySize(
          target.naturalWidth,
          target.naturalHeight,
          viewport.width,
          viewport.height,
        )
      : {};

  return (
    <div
      ref={overlayRef}
      popover="manual"
      className="image-loupe-overlay"
      role="status"
      aria-label="이미지 확대 보기"
    >
      <div className="image-loupe-card">
        <div className="image-loupe-stage">
          <img
            className="image-loupe-img"
            src={target.src}
            alt={target.label || '확대 이미지'}
            style={
              size.width && size.height
                ? { width: `${size.width}px`, height: `${size.height}px` }
                : undefined
            }
            onLoad={(e) => {
              const nw = e.currentTarget.naturalWidth;
              const nh = e.currentTarget.naturalHeight;
              if (nw > 0 && nh > 0 && (!target.naturalWidth || !target.naturalHeight)) {
                setTarget((prev) =>
                  prev && prev.src === target.src
                    ? { ...prev, naturalWidth: nw, naturalHeight: nh }
                    : prev,
                );
              }
            }}
          />
        </div>
        <div className="image-loupe-meta">
          <span className="image-loupe-label">{target.label || '이미지 미리보기'}</span>
          <span className="image-loupe-info">
            {target.naturalWidth && target.naturalHeight
              ? `${target.naturalWidth} × ${target.naturalHeight} · `
              : ''}
            Q 떼면 닫기
          </span>
        </div>
      </div>
    </div>
  );
}
