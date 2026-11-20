import { useEffect, useRef } from 'react';
import ScrollThumb from './ScrollThumb.jsx';

export default function OptionMenu({ label, groupLabel = label, options, value, onChange, widthLabel }) {
  const menu = useRef(null);
  const trigger = useRef(null);
  const list = useRef(null);
  const selected = options.find(([key]) => key === value)?.[1] ?? '';

  useEffect(() => {
    function closeOutside(event) {
      if (menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);

  function close() {
    menu.current.open = false;
    trigger.current.focus();
  }

  return <details className="search-sort-menu" ref={menu} onKeyDown={event => {
    if (event.key === 'Escape' && menu.current.open) {
      event.stopPropagation();
      close();
    }
  }}>
    <summary className="btn-secondary" role="button" ref={trigger} aria-label={`${label}: ${selected}`}>
      <span className="option-menu-label">
        <span>{selected}</span>
        {(widthLabel ? [widthLabel] : options.map(([, text]) => text)).map(text =>
          <span key={text} className="option-menu-measure" aria-hidden="true">{text}</span>)}
      </span>
    </summary>
    <div className="search-sort-panel" role="group" aria-label={groupLabel}>
      <div className="option-menu-list" ref={list}>
        {options.map(([key, text]) => <button type="button" key={key} aria-pressed={key === value} onClick={() => {
          close();
          onChange(key);
        }}>{text}</button>)}
      </div>
      <ScrollThumb scrollRef={list} className="option-menu-scroll-thumb" />
    </div>
  </details>;
}
