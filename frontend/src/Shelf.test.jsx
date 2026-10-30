import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Shelf from './pages/Shelf.jsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const book = { bookId: 12, title: '책장 도서', author: '작가', currentPage: 25, totalPages: 100 };
function setup(books = [book], overrides = {}) {
  const props = { api: { shelf: vi.fn().mockResolvedValue(books), remove: vi.fn().mockResolvedValue(null) },
    revision: 0, refresh: vi.fn(), notify: vi.fn(), openBook: vi.fn(), searchBooks: vi.fn(), ...overrides };
  return { props, view: render(<Shelf {...props} />), actor: userEvent.setup() };
}

describe('bookshelf progress and supported actions', () => {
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
    await screen.findByText('진행률 계산 불가 · 전체 페이지 정보 없음');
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
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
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
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const actor = userEvent.setup();
    render(<ConnectedShelf />);
    await actor.click(await screen.findByRole('button', { name: '제거' }));
    expect(notify).toHaveBeenCalledWith('삭제 실패', true);
    expect(screen.getByText(book.title)).toBeTruthy();
    expect(api.shelf).toHaveBeenCalledTimes(1);
    await actor.click(screen.getByRole('button', { name: '제거' }));
    await screen.findByText(/아직 등록한 책이 없어요/);
    expect(api.remove).toHaveBeenNthCalledWith(2, book.bookId);
    expect(api.shelf).toHaveBeenCalledTimes(2);
    expect(openBook).not.toHaveBeenCalled();
  });

  it('keeps the confirmation and blocks repeat removal while a request is pending', async () => {
    let finish;
    const api = { shelf: vi.fn().mockResolvedValue([book]), remove: vi.fn(() => new Promise(resolve => { finish = resolve; })) };
    const { actor, props } = setup([book], { api });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await actor.click(await screen.findByRole('button', { name: '제거' }));
    expect(api.remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await actor.click(screen.getByRole('button', { name: '제거' }));
    expect(screen.getByRole('button', { name: '제거' }).disabled).toBe(true);
    await actor.click(screen.getByRole('button', { name: '제거' }));
    expect(api.remove).toHaveBeenCalledTimes(1);
    finish(null);
    await waitFor(() => expect(props.refresh).toHaveBeenCalledTimes(1));
    expect(props.openBook).not.toHaveBeenCalled();
  });
});
