import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LikedBooks from './pages/LikedBooks.jsx';

afterEach(cleanup);
const liked = { bookId: 5, title: '읽고 싶은 도서', author: '작가', publisher: '출판사', isbn13: '9780000000005', cover: '', inShelf: false };
function setup(overrides = {}) {
  const api = { likes: vi.fn().mockResolvedValue([liked]),
    add: vi.fn().mockResolvedValue({ ...liked, currentPage: 0 }), unlike: vi.fn().mockResolvedValue(null), ...overrides };
  const props = { api, revision: 0, refresh: vi.fn(), notify: vi.fn(), openBook: vi.fn() };
  render(<LikedBooks {...props} />);
  return { ...props, actor: userEvent.setup() };
}

describe('liked books (읽고 싶은 책)', () => {
  it('shows an empty guide when nothing is liked', async () => {
    setup({ likes: vi.fn().mockResolvedValue([]) });
    expect((await screen.findByText(/♡를 눌러 읽고 싶은 책을 모아보세요/))).toBeTruthy();
  });

  it('opens details from the book row by pointer and keyboard', async () => {
    const { actor, openBook } = setup();
    await actor.click(await screen.findByText(liked.author + " | " + liked.publisher));
    expect(openBook).toHaveBeenCalledExactlyOnceWith(liked);
    expect(screen.queryByRole('button', { name: '상세 보기' })).toBeNull();
    screen.getByRole('button', { name: liked.title }).focus();
    await actor.keyboard('{Enter}');
    expect(openBook).toHaveBeenCalledTimes(2);
  });

  it('adds a liked book to the shelf and refreshes', async () => {
    const { actor, api, refresh, notify, openBook } = setup();
    await actor.click(await screen.findByRole('button', { name: '+ 책장에 담기' }));
    expect(api.add).toHaveBeenCalledExactlyOnceWith(liked.isbn13);
    expect(openBook).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('책장에 추가됨');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('marks books already on the shelf', async () => {
    setup({ likes: vi.fn().mockResolvedValue([{ ...liked, inShelf: true }]) });
    expect((await screen.findByRole('button', { name: '✓ 내 책장에 있음' })).disabled).toBe(true);
  });

  it('unlikes a book and shows server errors without refreshing', async () => {
    const { actor, api, refresh, notify, openBook } = setup({ unlike: vi.fn().mockRejectedValueOnce(new Error('취소 실패')).mockResolvedValueOnce(null) });
    const heart = await screen.findByRole('button', { name: `${liked.title} 좋아요 취소` });
    await actor.click(heart);
    expect(notify).toHaveBeenCalledWith('취소 실패', true);
    expect(refresh).not.toHaveBeenCalled();
    await actor.click(heart);
    expect(api.unlike).toHaveBeenCalledTimes(2);
    expect(openBook).not.toHaveBeenCalled();
    expect(api.unlike).toHaveBeenLastCalledWith(5);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
