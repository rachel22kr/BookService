import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Search from './pages/Search.jsx';

afterEach(cleanup);
const registered = { bookId: 42, title: '직접 등록한 책', author: '저자', isbn13: '9788936434120', totalPages: 320, source: 'manual' };

function setup(overrides = {}) {
  const api = {
    shelf: vi.fn().mockResolvedValue([]), likes: vi.fn().mockResolvedValue([]), recommendations: vi.fn().mockResolvedValue([]), search: vi.fn().mockResolvedValue([]),
    add: vi.fn().mockResolvedValue({ ...registered, currentPage: 0 }), registerBook: vi.fn().mockResolvedValue(registered), ...overrides,
  };
  const props = { api, notify: vi.fn(), refresh: vi.fn() };
  render(<Search {...props} />);
  return { ...props, actor: userEvent.setup() };
}
async function openForm(actor) {
  await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '없는 책{Enter}');
  await actor.click(await screen.findByRole('button', { name: '도서 직접 등록' }));
}
async function fill(actor, values) {
  for (const [label, value] of Object.entries(values)) await actor.type(screen.getByLabelText(label), value);
}
const filled = { '제목': '직접 등록한 책', '저자': '저자', '전체 페이지 수': '320', 'ISBN13': '978-89-364-3412-0' };

describe('manual book registration', () => {
  it('is offered only after a search', async () => {
    const { actor } = setup();
    expect(screen.queryByRole('button', { name: '도서 직접 등록' })).toBeNull();
    await openForm(actor);
    expect(screen.getByRole('form', { name: '도서 직접 등록' })).toBeTruthy();
  });

  it('checks empty and non-numeric fields before calling the server', async () => {
    const { actor, api } = setup();
    await openForm(actor);
    await fill(actor, { '전체 페이지 수': '삼백' });
    await actor.click(screen.getByRole('button', { name: '등록하고 책장에 추가' }));
    expect(screen.getByText('제목을 입력해주세요.')).toBeTruthy();
    expect(screen.getByText('전체 페이지 수를 1 이상의 숫자로 입력해주세요.')).toBeTruthy();
    expect(screen.getByLabelText('제목').getAttribute('aria-invalid')).toBe('true');
    expect(api.registerBook).not.toHaveBeenCalled();
  });

  it('registers, adds to the shelf with the server ISBN, and clears the form', async () => {
    const { actor, api, notify, refresh } = setup();
    await openForm(actor);
    await fill(actor, filled);
    await actor.click(screen.getByRole('button', { name: '장르 (선택): 선택 안 함' }));
    await actor.click(within(screen.getByRole('form', { name: '도서 직접 등록' })).getByRole('button', { name: '소설' }));
    await actor.click(screen.getByRole('button', { name: '등록하고 책장에 추가' }));
    expect(await screen.findByText('새 책으로 등록했어요. 내 책장에 추가했어요.')).toBeTruthy();
    expect(api.registerBook).toHaveBeenCalledWith({ title: '직접 등록한 책', author: '저자', totalPages: 320, isbn13: '978-89-364-3412-0', publisher: null, genre: '소설' });
    expect(api.add).toHaveBeenCalledWith('9788936434120');
    expect(notify).toHaveBeenCalledWith('책장에 추가됨');
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByLabelText('제목').value).toBe('');
  });

  it('shows server field errors for rejected data and keeps the input', async () => {
    const error = Object.assign(new Error('제목에 < 또는 > 문자를 넣을 수 없습니다.'), { status: 400, errors: { title: ['제목에 < 또는 > 문자를 넣을 수 없습니다.'] } });
    const { actor, api } = setup({ registerBook: vi.fn().mockRejectedValue(error) });
    await openForm(actor);
    await fill(actor, { ...filled, '제목': '<b>책</b>' });
    await actor.click(screen.getByRole('button', { name: '등록하고 책장에 추가' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getAllByText('제목에 < 또는 > 문자를 넣을 수 없습니다.').length).toBe(2);
    expect(screen.getByLabelText('제목').value).toBe('<b>책</b>');
    expect(api.add).not.toHaveBeenCalled();
  });

  it('reports a registered book when the shelf request fails', async () => {
    const { actor } = setup({ add: vi.fn().mockRejectedValue(new Error('서버에 연결할 수 없습니다.')), registerBook: vi.fn().mockResolvedValue({ ...registered, source: 'existing' }) });
    await openForm(actor);
    await fill(actor, filled);
    await actor.click(screen.getByRole('button', { name: '등록하고 책장에 추가' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent)
      .toBe('이미 등록된 책이에요. 다만 책장에는 추가하지 못했어요: 서버에 연결할 수 없습니다.'));
  });
});
