import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Shelf from './pages/Shelf.jsx';

afterEach(cleanup);
const book = (id, title) => ({ bookId: id, title, author: '작가', publisher: '출판사', isbn13: `978000000000${id}`, cover: '', inShelf: false });

function setup(unlike = vi.fn().mockResolvedValue(null)) {
  const api = { shelf: vi.fn().mockResolvedValue([]), add: vi.fn(), unlike,
    likes: vi.fn().mockResolvedValue([book(1, '첫째 책'), book(2, '둘째 책'), book(3, '셋째 책')]) };
  const props = { api, cache: { tab: 'liked' }, refresh: vi.fn(), notify: vi.fn(), openBook: vi.fn() };
  render(<Shelf {...props} />);
  return { ...props, actor: userEvent.setup() };
}

it('selects books one by one or all at once and removes only the selected ones after confirmation', async () => {
  const { api, actor, notify, refresh, openBook } = setup();
  await actor.click(await screen.findByRole('button', { name: '편집' }));
  await actor.click(screen.getByRole('checkbox', { name: '둘째 책 선택' }));
  expect(openBook).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '선택 빼기 (1)' })).toBeTruthy();
  expect(screen.queryByText(/개 선택됨/)).toBeNull();
  const all = screen.getByRole('checkbox', { name: '전체 선택' });
  expect(all.indeterminate).toBe(true);

  await actor.click(all);
  expect(screen.getByRole('button', { name: '선택 빼기 (3)' })).toBeTruthy();
  await actor.click(all);
  expect(screen.getByText('전체 선택')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /선택 빼기/ })).toBeNull();

  await actor.click(screen.getByRole('checkbox', { name: '첫째 책 선택' }));
  await actor.click(screen.getByRole('checkbox', { name: '셋째 책 선택' }));
  await actor.click(screen.getByRole('button', { name: '선택 빼기 (2)' }));
  expect(api.unlike).not.toHaveBeenCalled();
  await actor.click(screen.getByRole('button', { name: '빼기' }));
  expect(api.unlike.mock.calls).toEqual([[1], [3]]);
  expect(notify).toHaveBeenCalledWith('2개를 읽고 싶은 책에서 뺐어요.');
  expect(refresh).toHaveBeenCalled();
});

it('reports partial failures', async () => {
  const unlike = vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('서버 오류'));
  const { actor, notify } = setup(unlike);
  await actor.click(await screen.findByRole('button', { name: '편집' }));
  await actor.click(screen.getByRole('checkbox', { name: '첫째 책 선택' }));
  await actor.click(screen.getByRole('checkbox', { name: '둘째 책 선택' }));
  await actor.click(screen.getByRole('button', { name: '선택 빼기 (2)' }));
  await actor.click(screen.getByRole('button', { name: '빼기' }));
  expect(notify).toHaveBeenCalledWith('1개 처리, 1개 실패했어요. 서버 오류', true);
});
