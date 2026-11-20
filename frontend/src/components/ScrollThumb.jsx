import { useEffect, useRef } from 'react';

export default function ScrollThumb({ scrollRef, className = '' }) {
  const trackRef = useRef(null);

  useEffect(() => {
    const track = trackRef.current;
    const scroller = scrollRef ? scrollRef.current : document.scrollingElement;
    if (!scroller) return;
    const events = scrollRef ? scroller : window;
    let frame;
    let hideTimer;

    function onScroll() {
      if (frame !== undefined) return;
      frame = window.requestAnimationFrame(() => {
        frame = undefined;
        const { clientHeight, scrollHeight, scrollTop } = scroller;
        const range = scrollHeight - clientHeight;
        const trackHeight = track.clientHeight;
        if (range <= 0 || !trackHeight) {
          track.classList.remove('scroll-thumb-visible');
          return;
        }
        const height = Math.min(trackHeight, Math.max(20, trackHeight * clientHeight / scrollHeight));
        const position = Math.min(1, Math.max(0, scrollTop / range)) * (trackHeight - height);
        track.style.setProperty('--thumb-height', `${height}px`);
        track.style.setProperty('--thumb-position', `${position}px`);
        track.classList.add('scroll-thumb-visible');
        window.clearTimeout(hideTimer);
        hideTimer = window.setTimeout(() => track.classList.remove('scroll-thumb-visible'), 720);
      });
    }

    events.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      events.removeEventListener('scroll', onScroll);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      window.clearTimeout(hideTimer);
    };
  }, [scrollRef]);

  return <div ref={trackRef} className={`scroll-thumb-track ${scrollRef ? 'scroll-thumb-local' : 'scroll-thumb-page'} ${className}`} aria-hidden="true" />;
}

export function ScrollTextarea(props) {
  const ref = useRef(null);
  return <div className="scroll-textarea-frame">
    <textarea {...props} className="reading-textarea" ref={ref} />
    <ScrollThumb scrollRef={ref} className="scroll-thumb-input" />
  </div>;
}
