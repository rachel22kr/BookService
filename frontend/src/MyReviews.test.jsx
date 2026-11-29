import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MyReviews from './pages/MyReviews.jsx';

afterEach(cleanup);

it('shows one month at a time and counts each book by its ID across all months', async () => {
  const records = [
    { id: 1, bookId: 10, bookTitle: '같은 제목', page: 12, content: '첫 감상', createdAt: '2026-10-15T12:00:00+09:00' },
    { id: 2, bookId: 20, bookTitle: '같은 제목', page: 25, content: '다른 책 감상', createdAt: '2026-10-10T12:00:00+09:00' },
    { id: 3, bookId: 10, bookTitle: '같은 제목', page: 5, content: '지난달 감상', createdAt: '2026-09-15T12:00:00+09:00' },
  ];
  render(<MyReviews api={{ mine: vi.fn().mockResolvedValue(records) }} revision={0} />);
  await screen.findByRole('heading', { name: '2026년 10월' });
  const october = screen.getByRole('heading', { name: '2026년 10월' }).closest('section');
  expect(within(october).getAllByRole('article')).toHaveLength(2);
  const actor = userEvent.setup();
  expect(screen.getByRole('button', { name: '다음 달' }).disabled).toBe(true);
  expect(screen.queryByText('지난달 감상')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await actor.click(screen.getByRole('button', { name: '편집' }));
  const all = screen.getByRole('checkbox', { name: '전체 선택' });
  const toolbar = all.closest('.history-toolbar');
  expect(toolbar.lastElementChild).toBe(screen.getByRole('button', { name: '편집 완료' }));
  await actor.click(all);
  expect(toolbar.firstElementChild.nextElementSibling).toBe(screen.getByRole('button', { name: '선택 삭제 (2)' }));
  expect(screen.queryByText(/개 선택됨/)).toBeNull();
  await actor.click(screen.getByRole('button', { name: '이전 달' }));
  expect(all.checked).toBe(false);
  await actor.click(screen.getByRole('button', { name: '편집 완료' }));
  expect(screen.queryByRole('checkbox')).toBeNull();
  const september = screen.getByRole('heading', { name: '2026년 9월' }).closest('section');
  expect(within(september).getAllByRole('article')).toHaveLength(1);
  expect(within(september).getByText('지난달 감상')).toBeTruthy();
  expect(screen.getByRole('button', { name: '이전 달' }).disabled).toBe(true);
  const summary = screen.getByLabelText('감상 기록 요약');
  expect(within(summary).getByText('전체 (3)')).toBeTruthy();
  expect(within(summary).getByText('같은 제목 (2)')).toBeTruthy();
  expect(within(summary).getByText('같은 제목 (1)')).toBeTruthy();
});

const record = (id, createdAt) => ({ id, bookId: 10, bookTitle: '기록 도서', page: id, content: `감상 ${id}`, cover: '', createdAt });
const monthNames = () => screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent);

it('sorts instants newest first and groups by Seoul month/year across UTC boundaries without mutating the response', async () => {
  const records = Object.freeze([
    Object.freeze(record(1, '2025-12-31T14:59:59Z')),
    Object.freeze(record(2, '2026-10-31T15:00:00Z')),
    Object.freeze(record(3, '2025-12-31T15:00:00Z')),
    Object.freeze(record(4, '2026-11-01T00:01:00+09:00')),
    Object.freeze(record(5, '2026-10-31T14:59:59Z')),
    Object.freeze(record(6, '2026-12-31T15:00:00Z')),
  ]);
  render(<MyReviews api={{ mine: vi.fn().mockResolvedValue(records) }} revision={0} />);
  await screen.findByRole('heading', { name: '2027년 1월' });
  expect(monthNames()).toEqual(['2027년 1월']);
  expect(screen.getAllByRole('article').map(article => within(article).getByText(/^감상 /).textContent))
    .toEqual(['감상 6']);
  const actor = userEvent.setup();
  await actor.click(screen.getByRole('button', { name: '이전 달' }));
  expect(monthNames()).toEqual(['2026년 12월']);
  expect(screen.getByText('이달에 작성한 감상평이 없어요.')).toBeTruthy();
  await actor.click(screen.getByRole('button', { name: '다음 달' }));
  expect(monthNames()).toEqual(['2027년 1월']);
  await actor.click(screen.getByRole('button', { name: '이전 달' }));
  await actor.click(screen.getByRole('button', { name: '이전 달' }));
  const november = screen.getByRole('heading', { name: '2026년 11월' }).closest('section');
  expect(within(november).getAllByRole('article').map(article => within(article).getByText(/^감상 /).textContent))
    .toEqual(['감상 4', '감상 2']);
  expect(within(november).getByText('2026. 11/1 00:00').getAttribute('datetime')).toBe('2026-10-31T15:00:00.000Z');
  expect(records.map(item => item.id)).toEqual([1, 2, 3, 4, 5, 6]);
});

it('preserves missing, invalid and ambiguous dates in a final unknown-date area instead of creating dates', async () => {
  const invalid = [null, undefined, '', 'not-a-date', '2026-02-30T12:00:00Z', '2025-02-29T12:00:00Z', 0, '2026-10-01T00:00:00'];
  const records = [...invalid.map((date, index) => record(index + 1, date)), record(9, '2024-02-29T15:00:00Z')];
  render(<MyReviews api={{ mine: vi.fn().mockResolvedValue(records) }} revision={0} />);
  await screen.findByRole('heading', { name: '날짜 정보 없음' });
  expect(monthNames()).toEqual(['2024년 3월', '날짜 정보 없음']);
  const unknown = screen.getByRole('heading', { name: '날짜 정보 없음' }).closest('section');
  expect(within(unknown).getAllByRole('article')).toHaveLength(8);
  expect(unknown.querySelector('time')).toBeNull();
  expect(screen.getAllByRole('article')).toHaveLength(9);
  expect(screen.getByText('전체 (9)')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/NaN|Invalid Date|1970/);
});

it('uses the existing fallback for absent and broken covers while keeping the book, page, content and date', async () => {
  render(<MyReviews api={{ mine: vi.fn().mockResolvedValue([{ ...record(1, '2026-10-28T15:30:00Z'), cover: '/broken-cover.jpg' }, record(2, '2026-10-27T00:00:00Z')]) }} revision={0} />);
  await screen.findByRole('heading', { name: '2026년 10월' });
  const cards = screen.getAllByRole('article');
  fireEvent.error(within(cards[0]).getByRole('img'));
  expect(within(cards[0]).getByLabelText('표지 없음')).toBeTruthy();
  expect(within(cards[1]).getByLabelText('표지 없음')).toBeTruthy();
  expect(within(cards[0]).getByText('기록 도서 · 1p')).toBeTruthy();
  expect(within(cards[0]).getByText('감상 1')).toBeTruthy();
  expect(within(cards[0]).getByText('2026. 10/29 00:30')).toBeTruthy();
});

it('distinguishes loading, errors with retry and an empty personal history', async () => {
  let reject;
  const pending = new Promise((_, fail) => { reject = fail; });
  const api = { mine: vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce([]) };
  const actor = userEvent.setup();
  render(<MyReviews api={api} revision={0} />);
  expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
  await act(async () => { reject(new Error('개인 기록 조회 실패')); });
  expect(screen.getByRole('alert').textContent).toContain('개인 기록 조회 실패');
  await actor.click(screen.getByRole('button', { name: '다시 시도' }));
  await screen.findByText('아직 작성한 감상평이 없어요.');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('article')).toBeNull();
  expect(api.mine).toHaveBeenCalledTimes(2);
});

it('ignores a previous session response when the authenticated API changes', async () => {
  let finish;
  const previous = { mine: vi.fn(() => new Promise(resolve => { finish = resolve; })) };
  const next = { mine: vi.fn().mockResolvedValue([record(2, '2026-10-01T00:00:00Z')]) };
  const view = render(<MyReviews api={previous} revision={0} />);
  // Wait for useResource to start its promise-based loader.
  await act(async () => {});
  view.rerender(<MyReviews api={next} revision={0} />);
  await screen.findByText('감상 2');
  await act(async () => { finish([record(1, '2026-10-02T00:00:00Z')]); });
  expect(previous.mine.mock.calls[0][0].aborted).toBe(true);
  expect(screen.queryByText('감상 1')).toBeNull();
  expect(screen.getAllByRole('article')).toHaveLength(1);
});

it('shows the account’s server memos by book while keeping browser-only drafts out of history', async () => {
  const book = { bookId: 10, isbn13: '9780000000019', title: '메모한 책' };
  const memoKey = `bookmarked.privateMemo.41.${book.isbn13}`;
  const keys = {
    [`${memoKey}.saved.v3`]: JSON.stringify([{ id: '1', content: '저장한 메모', page: 12 }]),
    [`${memoKey}.draft.v2`]: JSON.stringify({ content: '임시저장한 메모' }),
    'bookmarked.privateMemo.41.book-99.saved': '예전에 저장한 메모',
    'bookmarked.privateMemo.42.9780000000019.saved': '다른 계정 메모',
  };
  for (const [key, value] of Object.entries(keys)) localStorage.setItem(key, value);
  try {
    const api = { mine: vi.fn().mockResolvedValue([]), shelf: vi.fn(), memoHistory: vi.fn().mockResolvedValue([
      {bookKey:'book-10',book,memos:[{id:'1',content:'저장한 메모',page:12}]},
      {bookKey:'book-99',book:{bookId:99,title:'책장에서 뺀 책'},memos:[{id:'2',content:'예전에 저장한 메모',page:null}]},
    ]) };
    const openBook = vi.fn();
    const actor = userEvent.setup();
    render(<MyReviews api={api} userId={41} openBook={openBook} />);
    await screen.findByText('아직 작성한 감상평이 없어요.');
    expect(screen.queryByText('저장한 메모')).toBeNull();
    expect(api.shelf).not.toHaveBeenCalled();

    await actor.click(screen.getByRole('button', { name: '개인 메모' }));
    expect(await screen.findByRole('button', { name: '메모한 책 메모 1개 펼치기' })).toBeTruthy();
    expect(screen.queryByText('저장한 메모')).toBeNull();
    await actor.click(screen.getByRole('button', { name: '메모한 책 메모 1개 펼치기' }));
    await actor.click(screen.getByRole('button', { name: '책장에서 뺀 책 메모 1개 펼치기' }));
    expect(await screen.findByText('저장한 메모')).toBeTruthy();
    expect(screen.getByText('12p')).toBeTruthy();
    expect(screen.getByText('예전에 저장한 메모')).toBeTruthy();
    expect(screen.getByRole('button',{name:'책장에서 뺀 책'})).toBeTruthy();
    expect(screen.queryByText('임시저장한 메모')).toBeNull();
    expect(screen.queryByText('다른 계정 메모')).toBeNull();
    await actor.click(screen.getByRole('button', { name: '메모한 책' }));
    expect(openBook).toHaveBeenCalledWith(book);

    await actor.click(screen.getByRole('button', { name: '한줄평', exact: true }));
    expect(await screen.findByText('아직 작성한 감상평이 없어요.')).toBeTruthy();
  } finally {
    for (const key of Object.keys(keys)) localStorage.removeItem(key);
  }
});

it('edits only expanded memo selections and persists confirmed single and bulk deletion', async () => {
  const keptBook = { bookId: 101, title: '첫 번째 책' };
  const singleBook = { bookId: 102, title: '두 번째 책' };
  const firstKey = 'bookmarked.privateMemo.88.book-101.saved.v3';
  const secondKey = 'bookmarked.privateMemo.88.book-102.saved';
  const otherAccountKey = 'bookmarked.privateMemo.89.book-101.saved';
  const keys = [firstKey, secondKey, secondKey + '.v3', otherAccountKey];
  localStorage.setItem(firstKey, JSON.stringify([
    { id: 'a', content: '선택해서 삭제할 메모' },
    { id: 'b', content: '또 하나의 저장 메모' },
  ]));
  localStorage.setItem(secondKey, '개별 삭제할 예전 메모');
  localStorage.setItem(otherAccountKey, '다른 계정 메모');
  try {
    let groups=[
      {bookKey:'book-101',book:keptBook,memos:[{id:'1',content:'선택해서 삭제할 메모'},{id:'2',content:'또 하나의 저장 메모'}]},
      {bookKey:'book-102',book:singleBook,memos:[{id:'3',content:'개별 삭제할 예전 메모'}]},
    ];
    const api = { mine: vi.fn().mockResolvedValue([]), memoHistory: vi.fn(async()=>structuredClone(groups)),
      deleteMemo:vi.fn(async(bookId,id)=>{groups=groups.map(g=>g.book.bookId===bookId?{...g,memos:g.memos.filter(m=>m.id!==id)}:g);}) };
    const actor = userEvent.setup();
    render(<MyReviews api={api} userId={88} cache={{ view: 'memos' }} />);
    await actor.click(await screen.findByRole('button', { name: '첫 번째 책 메모 2개 펼치기' }));
    await actor.click(screen.getByRole('button', { name: '두 번째 책 메모 1개 펼치기' }));
    expect(screen.queryByRole('checkbox')).toBeNull();

    await actor.click(screen.getByRole('button', { name: '편집', exact: true }));
    const all = screen.getByRole('checkbox', { name: '전체 선택' });
    await actor.click(all);
    expect(screen.getByRole('button', { name: '선택 삭제 (3)' })).toBeTruthy();
    await actor.click(screen.getByRole('button', { name: '두 번째 책 메모 1개 접기' }));
    expect(screen.getByRole('button', { name: '선택 삭제 (2)' })).toBeTruthy();
    await actor.click(screen.getByRole('button', { name: '두 번째 책 메모 1개 펼치기' }));
    expect(screen.getByRole('checkbox', { name: '두 번째 책 1번째 메모 선택' }).checked).toBe(false);

    await actor.click(screen.getByRole('button', { name: '선택 삭제 (2)' }));
    const bulk = screen.getByRole('dialog', { name: '메모 2개를 삭제할까요?' });
    await actor.click(within(bulk).getByRole('button', { name: '삭제' }));
    expect(screen.queryByText('선택해서 삭제할 메모')).toBeNull();
    expect(groups[0].memos).toEqual([]);
    expect(api.deleteMemo).toHaveBeenCalledWith(101,'1');
    expect(screen.getByText('개별 삭제할 예전 메모')).toBeTruthy();

    await actor.click(screen.getByRole('button', { name: '두 번째 책 1번째 메모 삭제' }));
    await actor.click(within(screen.getByRole('dialog', { name: '메모를 삭제할까요?' })).getByRole('button', { name: '취소' }));
    expect(screen.getByText('개별 삭제할 예전 메모')).toBeTruthy();
    await actor.click(screen.getByRole('button', { name: '두 번째 책 1번째 메모 삭제' }));
    await actor.click(within(screen.getByRole('dialog', { name: '메모를 삭제할까요?' })).getByRole('button', { name: '삭제' }));
    expect(await screen.findByText(/아직 저장한 개인 메모가 없어요/)).toBeTruthy();
    expect(api.deleteMemo).toHaveBeenCalledWith(102,'3');
    expect(localStorage.getItem(secondKey)).toBe('개별 삭제할 예전 메모');
    expect(localStorage.getItem(otherAccountKey)).toBe('다른 계정 메모');
  } finally {
    for (const key of keys) localStorage.removeItem(key);
  }
});
