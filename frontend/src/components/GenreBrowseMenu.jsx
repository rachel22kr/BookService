import { useEffect, useRef, useState } from 'react';

// 서버 src/books/BrowseGenres.ts 의 BROWSE_GENRES 와 같은 이름·순서
const GENRES = ['소설', '시', '에세이', '인문', '가정/육아', '요리', '건강', '취미/실용/스포츠', '경제/경영', '자기계발',
  '정치/사회', '역사/문화', '종교', '예술/대중문화', '중/고등참고서', '기술/공학', '외국어', '과학', '취업/수험', '여행', '컴퓨터'];
const DOMESTIC_ONLY = new Set(['중/고등참고서']);

export const BROWSE_REGIONS = { domestic: '국내도서', foreign: '해외도서' };

export function browseGenres(region) {
  return region === 'foreign' ? GENRES.filter(genre => !DOMESTIC_ONLY.has(genre)) : GENRES;
}

// 국내도서/해외도서 목록 → 마우스를 올리면(터치·키보드는 누르면) 옆으로 장르 목록이 펼쳐짐
export default function GenreBrowseMenu({ selected, onSelect }) {
  const [open, setOpen] = useState(null);
  const root = useRef(null);
  const pointer = useRef('');
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = event => { if (!root.current?.contains(event.target)) setOpen(null); };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return <nav className="genre-browse" ref={root} aria-label="장르로 찾기" onPointerLeave={event => { if (event.pointerType === 'mouse') setOpen(null); }}
    onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        root.current.querySelector(`[data-region="${open}"]`)?.focus();
        setOpen(null);
      }
    }}>
    <span className="genre-browse-title">장르로 찾기</span>
    <ul className="genre-browse-regions">
      {Object.entries(BROWSE_REGIONS).map(([region, label]) => <li key={region} className="genre-browse-region"
        onPointerEnter={event => { if (event.pointerType === 'mouse') setOpen(region); }}>
        <button type="button" data-region={region} aria-expanded={open === region} aria-haspopup="true"
          className={selected?.region === region ? 'is-selected' : undefined}
          onPointerDown={event => { pointer.current = event.pointerType; }}
          onClick={() => {
            // 마우스는 올리는 순간 이미 열렸으므로 클릭해도 닫지 않는다. 터치·키보드는 열고 닫기
            const mouse = pointer.current === 'mouse';
            pointer.current = '';
            setOpen(value => !mouse && value === region ? null : region);
          }}>
          {label}<span className="genre-browse-arrow" aria-hidden="true" />
        </button>
        {open === region && <div className="genre-browse-flyout">
          <div className="genre-browse-panel" role="group" aria-label={`${label} 장르`}>
            {browseGenres(region).map(genre => <button type="button" key={genre}
              aria-pressed={selected?.region === region && selected?.genre === genre}
              onClick={() => { setOpen(null); onSelect({ region, genre }); }}>{genre}</button>)}
          </div>
        </div>}
      </li>)}
    </ul>
  </nav>;
}
