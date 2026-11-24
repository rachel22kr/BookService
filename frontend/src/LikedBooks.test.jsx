import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Shelf from './pages/Shelf.jsx';

afterEach(cleanup);
const liked = { bookId: 5, title: '읽고 싶은 도서', author: '작가', publisher: '출판사', isbn13: '9780000000005', cover: '', inShelf: false };
function setup(overrides = {}) {
  let onShelf = false;
  const book = { ...liked, currentPage: 0 };
  const api = { likes: vi.fn(async () => onShelf ? [] : [liked]),
    shelf: vi.fn(async () => onShelf ? [book] : []),
    add: vi.fn(async () => { onShelf = true; return book; }),
    unlike: vi.fn().mockResolvedValue(null), ...overrides };
  const props = { api, cache: { tab: 'liked' }, refresh: vi.fn(), notify: vi.fn(), openBook: vi.fn() };
  function ConnectedShelf() {
    const [revision, setRevision] = useState(0);
    return <Shelf {...props} revision={revision} refresh={() => {
      props.refresh();
      setRevision(value => value + 1);
    }} />;
  }
  render(<ConnectedShelf />);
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
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(openBook).toHaveBeenCalledExactlyOnceWith(liked);
    expect(screen.queryByRole('button', { name: '상세 보기' })).toBeNull();
    screen.getByRole('button', { name: liked.title }).focus();
    await actor.keyboard('{Enter}');
    expect(openBook).toHaveBeenCalledTimes(2);
    await actor.click(screen.getByRole('button', { name: '편집' }));
    expect(screen.getByRole('checkbox', { name: `${liked.title} 선택` })).toBeTruthy();
    await actor.click(screen.getByRole('button', { name: '편집 완료' }));
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('moves a liked book to the unread shelf and refreshes both tabs', async () => {
    const { actor, api, refresh, notify, openBook } = setup();
    await actor.click(await screen.findByRole('button', { name: '+ 책장에 담기' }));
    expect(api.add).toHaveBeenCalledExactlyOnceWith(liked.isbn13);
    expect(openBook).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('책장에 추가됨');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect((await screen.findByRole('tab', { name: '읽고 싶은 책 0' })).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText(liked.title)).toBeNull();
    await actor.click(await screen.findByRole('tab', { name: '읽기 전 1' }));
    expect(screen.getByText(liked.title)).toBeTruthy();
  });

  it('hides legacy likes for books already on the shelf', async () => {
    setup({ likes: vi.fn().mockResolvedValue([{ ...liked, inShelf: true }]) });
    await screen.findByRole('tab', { name: '읽고 싶은 책 0' });
    expect(screen.queryByText(liked.title)).toBeNull();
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
