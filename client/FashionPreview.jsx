import React, { useEffect, useRef, useState } from 'react';
import stageUrl from './assets/professional-runway.png';
import { createFashionRenderer } from './FashionModel.js';

export default function FashionPreview({ value, rotation, walking, closeUp, onRotate, fallback }) {
  const viewport = useRef(null);
  const canvas = useRef(null);
  const renderer = useRef(null);
  const repaint = useRef(null);
  const drag = useRef(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    const size = () => {
      const bounds = viewport.current.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 1.6);
      renderer.current?.resize(Math.max(1, Math.round(bounds.width * scale)), Math.max(1, Math.round(bounds.height * scale)));
      repaint.current?.(performance.now());
    };
    try { renderer.current = createFashionRenderer(element); }
    catch { setUnavailable(true); return undefined; }
    const observer = new ResizeObserver(size);
    observer.observe(viewport.current);
    size();
    return () => {
      observer.disconnect();
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, []);

  useEffect(() => {
    if (unavailable) return undefined;
    let frame;
    let lastFrame = -Infinity;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const draw = (time) => {
      renderer.current?.draw(value, { rotation, time, walk: walking, pose: !walking, closeUp });
    };
    repaint.current = draw;
    const animate = (time) => {
      if (time - lastFrame >= (walking ? 22 : 43)) {
        lastFrame = time;
        draw(time);
      }
      if (walking || !reduced) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => { cancelAnimationFrame(frame); repaint.current = null; };
  }, [value, rotation, walking, closeUp, unavailable]);

  return <div className={`fashion-preview ${closeUp ? 'fashion-close-up' : ''}`} ref={viewport} style={{ backgroundImage: `url(${stageUrl})` }}>
    <div className="fashion-floor-shadow" aria-hidden="true" />
    <canvas style={{ visibility: unavailable ? 'hidden' : undefined }} ref={canvas} aria-label="Aperçu du personnage en 3D"
      onPointerDown={(event) => { drag.current = event.clientX; event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={(event) => {
        if (drag.current === null) return;
        onRotate((event.clientX - drag.current) / 85);
        drag.current = event.clientX;
      }}
      onLostPointerCapture={() => { drag.current = null; }} />
    {unavailable && <div className="fashion-fallback">{fallback}<small>Aperçu simplifié · WebGL indisponible</small></div>}
  </div>;
}
