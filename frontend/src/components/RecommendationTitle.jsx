import { useLayoutEffect, useRef, useState } from 'react';

const pixelsPerSecond = 30;
const startPauseMs = 500;
const endPauseMs = 1000;

export default function RecommendationTitle({ title, onClick }) {
  const viewport = useRef(null);
  const text = useRef(null);
  const [overflow, setOverflow] = useState(0);

  useLayoutEffect(() => {
    const viewportElement = viewport.current;
    const textElement = text.current;
    const measure = () => {
      const width = viewportElement.getBoundingClientRect().width;
      const textWidth = textElement.getBoundingClientRect().width;
      setOverflow(Math.max(0, Math.ceil(textWidth - width)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewportElement);
    observer.observe(textElement);
    return () => observer.disconnect();
  }, [title]);

  const moveMs = overflow / pixelsPerSecond * 1000;
  const motion = overflow > 0 ? {
    '--title-travel': `-${overflow}px`,
    '--title-move-ms': moveMs,
    '--title-start-pause-ms': startPauseMs,
    '--title-end-pause-ms': endPauseMs,
  } : undefined;

  return <button type="button" className="title-link" onClick={onClick}>
    <span ref={viewport} className="recommendation-title-viewport" data-overflow={overflow > 0 || undefined} style={motion}>
      <span ref={text} className="recommendation-title-text">{title}</span>
    </span>
  </button>;
}
