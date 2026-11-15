import { useEffect, useRef, useState } from 'react';

// All entry points use the same ISBN-based server operation and exact duplicate response.
export async function addShelfBook(api, isbn13) {
  try { return { book: await api.add(isbn13), duplicate: false }; }
  catch (error) {
    if (error.message === '이미 위시리스트에 등록된 책입니다.') return { book: null, duplicate: true };
    throw error;
  }
}

export default function AddShelfButton({ api, book, owned, blocked = false, authenticated = true, requireLogin, refresh, notify, onAdded }) {
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const lock = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, [api]);
  async function add() {
    if (!authenticated) return requireLogin();
    if (lock.current || owned || blocked || !book.isbn13) return;
    lock.current = true; setBusy(true);
    try {
      const result = await addShelfBook(api, book.isbn13.trim());
      notify(result.duplicate ? '이미 내 책장에 있는 책이에요.' : '책장에 추가됨');
      if (active.current) onAdded?.(result.book);
      refresh();
    } catch (error) { notify(error.message, true); }
    finally { if (active.current) { lock.current = false; setBusy(false); } }
  }
  return <button className="btn-secondary btn-sm" disabled={busy || owned || blocked || !book.isbn13} onClick={add}>
    {!authenticated ? '로그인하고 담기' : busy ? '추가 중…' : owned ? '✓ 내 책장에 있음' : blocked ? '책장 확인 필요' : '+ 내 책장에 추가'}</button>;
}
