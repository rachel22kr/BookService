import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Shelf from './pages/Shelf.jsx';
import { statusOf } from './readingProgress.js';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const book = { bookId: 12, title: '책장 도서', author: '작가', currentPage: 25, totalPages: 100 };
function setup(books = [book], overrides = {}) {
  const props = { api: { shelf: vi.fn().mockResolvedValue(books), remove: vi.fn().mockResolvedValue(null) },
    revision: 0, refresh: vi.fn(), notify: vi.fn(), openBook: vi.fn(), searchBooks: vi.fn(), ...overrides };
  return { props, view: render(<Shelf {...props} />), actor: userEvent.setup() };
}

describe('bookshelf progress and supported actions', () => {
  it('shows the shelf and wishlist guide beside the page title', async () => {
    const api = { shelf: vi.fn().mockResolvedValue([book]), likes: vi.fn().mockResolvedValue([]) };
    const { actor } = setup([book], { api });
    const message = /좋아요로 모은 목록이에요/;
    const help = screen.getByRole('button', { name: '내 책장 안내' });
    expect(screen.getByRole('heading', { name: '내 책장' }).nextElementSibling).toBe(help);
    expect(screen.getByText('읽고 있는 책과 다음에 읽을 책을 모아보세요.')).toBeTruthy();
    expect(screen.queryByText(message)).toBeNull();
    await actor.click(help);
    expect(help.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(message)).toBeTruthy();
    await actor.keyboard('{Escape}');
    expect(help.getAttribute('aria-expanded')).toBe('false');
    await actor.click(await screen.findByRole('tab', { name: '읽고 싶은 책 0' }));
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(screen.getByRole('region', { name: '읽고 싶은 책 목록' })).toBeTruthy();
  });

  it.each([[0, 100, '0'], [25, 100, '25'], [1, 3, '33.3'], [100, 100, '100'], [150, 100, '100']])(
    'displays %s / %s pages with a bounded %s percent bar', async (currentPage, totalPages, percent) => {
      setup([{ ...book, currentPage, totalPages }]);
      const bar = await screen.findByRole('progressbar', { name: `${book.title} 독서 진행률` });
      expect(bar.getAttribute('aria-valuenow')).toBe(percent);
      expect(bar.getAttribute('aria-valuemax')).toBe('100');
      expect(bar.firstElementChild.style.width).toBe(`${percent}%`);
      expect(screen.getByText(`${percent}%`)).toBeTruthy();
      expect(screen.getByText(`${currentPage} / ${totalPages} p`)).toBeTruthy();
    });

  it.each([0, null, undefined, -1, NaN, Infinity])('shows unavailable progress for total pages %s', async totalPages => {
    const { view } = setup([{ ...book, totalPages }]);
    await screen.findByText('전체 페이지 정보 없음');
    expect(screen.getByText('25 / ? p')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(view.container.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it.each([undefined, null, -1, NaN, Infinity])('does not invent progress for invalid current page %s', async currentPage => {
    const { view } = setup([{ ...book, currentPage }]);
    await screen.findByText('진행률 계산 불가 · 현재 페이지 정보 없음');
    expect(screen.getByText('? / 100 p')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(view.container.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it('opens the existing reader by keyboard and routes adding to search without assuming a reading status', async () => {
    const { props, actor } = setup([book, { ...book, bookId: 13, title: '다른 책', currentPage: 100 }]);
    const open = await screen.findByRole('button', { name: /책장 도서/ });
    open.focus();
    await actor.keyboard('{Enter}');
    expect(props.openBook).toHaveBeenCalledExactlyOnceWith(book);
    await actor.click(screen.getByRole('button', { name: '+ 책 추가' }));
    expect(props.searchBooks).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getAllByRole('tab')).toHaveLength(5);
    await actor.click(screen.getByRole('tab', { name: '완독 1' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('다른 책')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '제거' })).toBeNull();
    await actor.click(await screen.findByRole('button', { name: '편집' }));
    const all = screen.getByRole('checkbox', { name: '전체 선택' });
    expect(all.closest('.shelf-tab-row').contains(screen.getByRole('tablist', { name: '독서 상태' }))).toBe(true);
    const checkbox = screen.getByRole('checkbox', { name: '다른 책 선택' });
    expect(checkbox.nextElementSibling.textContent).toBe('제거');
    await actor.click(checkbox);
    const removeSelected = screen.getByRole('button', { name: '선택 제거 (1)' });
    expect(removeSelected.nextElementSibling.contains(all)).toBe(true);
    expect(screen.queryByText(/개 선택됨/)).toBeNull();
    await actor.click(screen.getByRole('button', { name: '편집 완료' }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '제거' })).toBeNull();
  });

  it('retains the book on removal failure, allows retry, and refreshes from the server after success', async () => {
    const api = { shelf: vi.fn().mockResolvedValueOnce([book]).mockResolvedValueOnce([]),
      remove: vi.fn().mockRejectedValueOnce(new Error('삭제 실패')).mockResolvedValueOnce(null) };
    const notify = vi.fn();
    const openBook = vi.fn();
    function ConnectedShelf() {
      const [revision, setRevision] = useState(0);
      return <Shelf api={api} revision={revision} refresh={() => setRevision(value => value + 1)} notify={notify} openBook={openBook} />;
    }
    const actor = userEvent.setup();
    render(<ConnectedShelf />);
    await actor.click(await screen.findByRole('button', { name: '편집' }));
    await actor.click(screen.getByRole('button', { name: '제거' }));
    await actor.click(screen.getByRole('button', { name: '책장에서 제거' }));
    expect(notify).toHaveBeenCalledWith('삭제 실패', true);
    expect(screen.getByText(book.title, { selector: '.book-title' })).toBeTruthy();
    expect(api.shelf).toHaveBeenCalledTimes(1);
    await actor.click(screen.getByRole('button', { name: '책장에서 제거' }));
    await screen.findByText(/아직 등록한 책이 없어요/);
    expect(api.remove).toHaveBeenNthCalledWith(2, book.bookId);
    expect(api.shelf).toHaveBeenCalledTimes(2);
    expect(openBook).not.toHaveBeenCalled();
  });

  it('keeps the confirmation and blocks repeat removal while a request is pending', async () => {
    let finish;
    const api = { shelf: vi.fn().mockResolvedValue([book]), remove: vi.fn(() => new Promise(resolve => { finish = resolve; })) };
    const { actor, props } = setup([book], { api });
    await actor.click(await screen.findByRole('button', { name: '편집' }));
    await actor.click(screen.getByRole('button', { name: '제거' }));
    await actor.click(screen.getByRole('button', { name: '취소' }));
    expect(api.remove).not.toHaveBeenCalled();
    await actor.click(screen.getByRole('button', { name: '제거' }));
    await actor.click(screen.getByRole('button', { name: '책장에서 제거' }));
    expect(screen.getByRole('button', { name: '제거' }).disabled).toBe(true);
    await actor.click(screen.getByRole('button', { name: '제거 중…' }));
    expect(api.remove).toHaveBeenCalledTimes(1);
    finish(null);
    await waitFor(() => expect(props.refresh).toHaveBeenCalledTimes(1));
    expect(props.openBook).not.toHaveBeenCalled();
  });

  it('cancels the modal with Escape and returns keyboard focus to removal', async () => {
    const { actor, props } = setup();
    await actor.click(await screen.findByRole('button', { name: '편집' }));
    const remove = screen.getByRole('button', { name: '제거' });
    await actor.click(remove);
    expect(screen.getByRole('dialog', { name: '책장에서 제거할까요?' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '취소' }));
    await actor.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(remove);
    expect(props.api.remove).not.toHaveBeenCalled();
  });
});

describe('reading status', () => {
  it.each([
    [0, 100, undefined, 'NotStarted'], [1, 100, undefined, 'Reading'], [99, 100, undefined, 'Reading'],
    [100, 100, undefined, 'Completed'], [150, 100, undefined, 'Completed'],
    [30, 0, undefined, 'Reading'], [0, 0, undefined, 'NotStarted'], [null, 100, undefined, null],
    [10, 100, 'Completed', 'Completed'], [10, 100, 'bogus', 'Reading'],
  ])('derives page %s / %s (api status %s) as %s', (currentPage, totalPages, status, expected) => {
    expect(statusOf({ currentPage, totalPages, status })).toBe(expected);
  });

  it('labels each book and shows status counts only in the shelf tabs', async () => {
    setup([
      { ...book, bookId: 1, title: '안 읽은 책', currentPage: 0, status: 'NotStarted' },
      { ...book, bookId: 2, title: '읽는 책', currentPage: 40, status: 'Reading' },
      { ...book, bookId: 3, title: '다 읽은 책', currentPage: 100, status: 'Completed' },
    ]);
    const cards = await screen.findAllByRole('article');
    expect(cards.map(card => card.querySelector('.status-badge').textContent)).toEqual(['읽기 전', '읽는 중', '완독']);
    expect(screen.queryByLabelText('독서 상태 요약')).toBeNull();
    for (const label of ['읽기 전 1', '읽는 중 1', '완독 1']) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    }
  });

  it('shows no badge and leaves status tab counts at zero if the current page is unknown', async () => {
    setup([{ ...book, currentPage: undefined }]);
    await screen.findByText('진행률 계산 불가 · 현재 페이지 정보 없음');
    expect(document.querySelector('.status-badge')).toBeNull();
    for (const label of ['읽기 전 0', '읽는 중 0', '완독 0']) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    }
  });
});
