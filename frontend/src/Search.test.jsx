import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Search from './pages/Search.jsx';

afterEach(cleanup);
const book = { isbn13: '9780000000001', title: '검색 결과 도서', author: '저자', publisher: '출판사', cover: '/cover.jpg' };
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function setup(overrides = {}) {
  const api = { shelf: vi.fn().mockResolvedValue([]), likes: vi.fn().mockResolvedValue([]), recommendations: vi.fn().mockResolvedValue([]), search: vi.fn().mockResolvedValue([book]), add: vi.fn().mockResolvedValue({ ...book, bookId: 1, currentPage: 0, totalPages: 100 }), ...overrides };
  const props = { api, notify: vi.fn(), refresh: vi.fn() };
  const view = render(<Search {...props} />);
  return { ...props, view, actor: userEvent.setup() };
}
async function search(actor, keyword = '책') {
  const input = screen.getByRole('textbox', { name: '책 제목' });
  await actor.clear(input);
  await actor.type(input, `${keyword}{Enter}`);
}

describe('search and add books', () => {
  it('shows the signed-out recommendation message as plain text', async () => {
    const requireLogin = vi.fn();
    render(<Search api={{}} authenticated={false} requireLogin={requireLogin} />);
    const recommendations = within(screen.getByRole('region', { name: '추천 도서' }));
    const message = '로그인하면 인기 도서와 선호 장르 추천을 볼 수 있어요.';
    expect(recommendations.queryByRole('button', { name: message })).toBeNull();
    await userEvent.click(recommendations.getByText(message));
    expect(requireLogin).not.toHaveBeenCalled();
  });

  it('orders the search results by average rating with unrated books last', async () => {
    const higher = { ...book, title: '별점 높은 책', isbn13: '9780000000002' };
    const unrated = { ...book, title: '평가 없는 책', isbn13: '9780000000003' };
    const { actor, api } = setup({
      search: vi.fn().mockResolvedValue([unrated, book, higher]),
      ratingsByIsbn: vi.fn().mockResolvedValue({ [book.isbn13]: 3, [higher.isbn13]: 4.5 }),
    });
    await search(actor);
    const results = within(screen.getByRole('region', { name: '도서 검색 결과' }));
    const byline = within((await results.findByText(book.title)).closest('article'));
    await byline.findByText('평균 3.0');
    expect(byline.getByText(`${book.author} | ${book.publisher}`).nextElementSibling).toBe(byline.getByText('평균 3.0'));
    const sort = screen.getByRole('button', { name: '도서 검색 결과 정렬: 정확도순' });
    expect(sort.parentElement.nextElementSibling.textContent).toContain('장르별 보기');
    await actor.click(sort);
    let options = screen.getByRole('group', { name: '검색 결과 정렬 방식' });
    await actor.click(within(options).getByRole('button', { name: '별점순' }));
    expect(results.getAllByRole('article').map(card => card.querySelector('.book-title').textContent))
      .toEqual([higher.title, book.title, unrated.title]);
    expect(sort.getAttribute('aria-label')).toBe('도서 검색 결과 정렬: 별점순');
    await actor.click(sort);
    options = screen.getByRole('group', { name: '검색 결과 정렬 방식' });
    await actor.click(within(options).getByRole('button', { name: '최신 출판순' }));
    expect(api.search.mock.lastCall[2]).toMatchObject({ sort: 'latest' });
  });

  it('filters recommendations by a minimum rating independently of sorting', async () => {
    const books = [
      { ...book, bookId: 1, title: '낮은 평점', averageRating: 3, reasons: [] },
      { ...book, bookId: 2, isbn13: '9780000000002', title: '높은 평점', averageRating: 4.5, reasons: [] },
      { ...book, bookId: 3, isbn13: '9780000000003', title: '평가 없음', averageRating: null, reasons: [] },
    ];
    const recommendations = vi.fn(_signal => Promise.resolve(books));
    recommendations.mockResolvedValueOnce(books).mockResolvedValueOnce([books[1], books[0], books[2]]);
    const { actor } = setup({ recommendations });
    const area = within(screen.getByRole('region', { name: '추천 도서' }));
    const sort = await area.findByRole('button', { name: '추천 도서 정렬: 인기순' });
    const shown = () => area.getAllByRole('article').map(card => card.querySelector('.title-link').textContent);
    await actor.click(sort);
    await actor.click(within(area.getByRole('group', { name: '추천 도서 정렬' })).getByRole('button', { name: '별점순' }));
    await waitFor(() => expect(shown()).toEqual(['높은 평점', '낮은 평점', '평가 없음']));
    expect(recommendations).toHaveBeenLastCalledWith(expect.any(AbortSignal), 'averageRating', '');
    await actor.click(area.getByText('필터'));
    await actor.type(area.getByLabelText('평균 별점 (최소)'), '4');
    expect(shown()).toEqual(['높은 평점']);
    expect(sort.getAttribute('aria-label')).toBe('추천 도서 정렬: 별점순');
  });

  it('requests the chosen recommendation genre even when popular results start empty', async () => {
    const recommendations = vi.fn(async (_signal, _sort, genre) =>
      genre ? [{ ...book, bookId: null, genre, title: '장르별 인기 도서', reasons: [] }] : []);
    const { actor } = setup({ recommendations });
    const area = within(screen.getByRole('region', { name: '추천 도서' }));
    await area.findByText('추천할 도서가 아직 없어요.');
    await actor.click(area.getByText('필터'));
    const reset = area.getByRole('button', { name: '초기화' });
    expect(reset.disabled).toBe(true);
    await actor.click(area.getByRole('button', { name: '추천 도서 장르: 전체 장르' }));
    const genres = within(area.getByRole('group', { name: '추천 도서 장르' }));
    expect(genres.getAllByRole('button').map(button => button.textContent)).toEqual([
      '전체 장르', '총류', '철학·심리', '종교', '사회과학', '자연과학', '기술·공학', '예술',
      '언어', '문학', '역사·지리', '시', '희곡', '소설', '에세이', '경제·경영',
    ]);
    await actor.click(genres.getByRole('button', { name: '자연과학' }));
    expect(reset.disabled).toBe(false);
    expect(await area.findByText('장르별 인기 도서')).toBeTruthy();
    expect(recommendations).toHaveBeenLastCalledWith(expect.any(AbortSignal), 'popular', '자연과학');
  });

  it('searches by the selected field and applies genres to the last submitted keyword', async () => {
    const { actor, api } = setup();
    await actor.click(screen.getByRole('button', { name: '검색 기준: 제목' }));
    await actor.click(screen.getByRole('button', { name: '저자', exact: true }));
    const author = screen.getByRole('textbox', { name: '저자 이름' });
    expect(document.activeElement).toBe(author);
    await actor.type(author, '김영하{Enter}');
    await screen.findByText('검색 결과 1권');
    expect(api.search).toHaveBeenLastCalledWith('김영하', expect.any(AbortSignal), { field: 'author', genres: [] });
    await actor.click(screen.getByRole('button', { name: '검색 기준: 저자' }));
    await actor.click(screen.getByRole('button', { name: '출판사', exact: true }));
    await actor.click(screen.getByText('장르별 보기'));
    await actor.click(screen.getByRole('checkbox', { name: '소설' }));
    await actor.click(screen.getByRole('checkbox', { name: '에세이' }));
    await actor.click(screen.getByRole('button', { name: '적용' }));
    expect(api.search).toHaveBeenLastCalledWith('김영하', expect.any(AbortSignal), { field: 'author', genres: ['소설', '에세이'] });
    expect(screen.queryByLabelText('적용한 장르')).toBeNull();
    const publisher = screen.getByRole('textbox', { name: '출판사 이름' });
    await actor.clear(publisher);
    await actor.type(publisher, '민음사{Enter}');
    expect(api.search).toHaveBeenLastCalledWith('민음사', expect.any(AbortSignal), { field: 'publisher', genres: ['소설', '에세이'] });
    await actor.click(screen.getByText('장르별 보기 (2)'));
    expect(screen.getByRole('checkbox', { name: '소설' }).checked).toBe(true);
    await actor.click(screen.getByRole('button', { name: '전체 선택' }));
    expect(screen.getAllByRole('checkbox').every(option => option.checked)).toBe(true);
    await actor.click(screen.getByRole('button', { name: '장르 선택 초기화' }));
    expect(screen.getAllByRole('checkbox').every(option => !option.checked)).toBe(true);
    await actor.click(screen.getByRole('button', { name: '적용' }));
    expect(api.search).toHaveBeenLastCalledWith('민음사', expect.any(AbortSignal), { field: 'publisher', genres: [] });
  });

  it('matches owned ISBNs using trim only and keeps unowned editions available', async () => {
    const { actor, api } = setup({
      shelf: vi.fn().mockResolvedValue([{ ...book, isbn13: ` ${book.isbn13} ` }, { isbn13: null }]),
      search: vi.fn().mockResolvedValue([
        { ...book, isbn13: ` ${book.isbn13} ` },
        { ...book, isbn13: '978-0000000001', title: '다른 식별자' },
        { ...book, isbn13: '0000000001', title: 'ISBN10' },
      ]),
    });
    await search(actor);
    const owned = await screen.findByRole('button', { name: '✓ 내 책장에 있음' });
    expect(owned.disabled).toBe(true);
    expect(owned.className).toContain('book-registered');
    expect(screen.getAllByRole('button', { name: '+ 내 책장에 추가' }).every(button => !button.disabled)).toBe(true);
    await actor.click(owned);
    await search(actor, '다시 검색');
    expect(api.shelf).toHaveBeenCalledTimes(1);
    expect(api.add).not.toHaveBeenCalled();
  });

  it('keeps ownership unknown during loading and failure, then retries independently of search', async () => {
    const pending = deferred();
    const { actor, api } = setup({ shelf: vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce([book]) });
    await search(actor);
    expect((await screen.findByRole('button', { name: '책장 확인 중…' })).disabled).toBe(true);
    await act(async () => { pending.reject(new Error('책장 API 오류')); });
    expect(screen.getByRole('alert').textContent).toContain('책장 API 오류');
    const unknown = screen.getByRole('button', { name: '보유 여부 확인 필요' });
    expect(unknown.disabled).toBe(true);
    await actor.click(unknown);
    expect(api.add).not.toHaveBeenCalled();
    await actor.click(screen.getByRole('button', { name: '다시 시도' }));
    expect((await screen.findByRole('button', { name: '✓ 내 책장에 있음' })).disabled).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.shelf).toHaveBeenCalledTimes(2);
    expect(api.search).toHaveBeenCalledTimes(1);
  });

  it('treats a successfully loaded empty shelf as unowned', async () => {
    const { actor } = setup();
    await search(actor);
    expect((await screen.findByRole('button', { name: '+ 내 책장에 추가' })).disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reloads server ownership on reentry and refresh, including removals', async () => {
    const api = { shelf: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([book]).mockResolvedValueOnce([]), search: vi.fn().mockResolvedValue([book]) };
    const first = setup(api);
    await search(first.actor);
    expect((await screen.findByRole('button', { name: '+ 내 책장에 추가' })).disabled).toBe(false);
    first.view.unmount();
    const second = setup(api);
    await search(second.actor);
    expect((await screen.findByRole('button', { name: '✓ 내 책장에 있음' })).disabled).toBe(true);
    second.view.unmount();
    const third = setup(api);
    await search(third.actor);
    expect((await screen.findByRole('button', { name: '+ 내 책장에 추가' })).disabled).toBe(false);
    expect(api.shelf).toHaveBeenCalledTimes(3);
  });

  it.each(['resolve', 'reject'])('aborts an obsolete shelf read and ignores its late %s', async outcome => {
    const pending = deferred();
    const { actor, api, view, notify, refresh } = setup({ shelf: vi.fn().mockReturnValue(pending.promise) });
    await search(actor);
    const next = { ...api, shelf: vi.fn().mockResolvedValue([book]) };
    view.rerender(<Search api={next} notify={notify} refresh={refresh} />);
    await screen.findByRole('button', { name: '✓ 내 책장에 있음' });
    expect(api.shelf.mock.calls[0][0].aborted).toBe(true);
    await act(async () => { pending[outcome](outcome === 'resolve' ? [] : new Error('이전 조회 오류')); });
    expect(screen.getByRole('button', { name: '✓ 내 책장에 있음' }).disabled).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps a confirmed addition when a revision reload returns an older shelf snapshot', async () => {
    const pending = deferred();
    const { actor, api, view, notify, refresh } = setup({ shelf: vi.fn().mockResolvedValueOnce([]).mockReturnValueOnce(pending.promise) });
    await search(actor);
    await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
    await screen.findByText('내 책장에 추가했어요.');
    view.rerender(<Search api={api} revision={1} notify={notify} refresh={refresh} />);
    await act(async () => { pending.resolve([]); });
    expect(screen.getByRole('button', { name: '✓ 내 책장에 있음' }).disabled).toBe(true);
    expect(api.add).toHaveBeenCalledTimes(1);
  });

  it('aborts a pending shelf read on leaving and ignores an add completion in a replacement API', async () => {
    const pending = deferred();
    const { actor, api, view, notify, refresh } = setup({ add: vi.fn().mockReturnValue(pending.promise) });
    await search(actor);
    await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
    const nextRead = deferred();
    const next = { ...api, shelf: vi.fn().mockReturnValue(nextRead.promise) };
    view.rerender(<Search api={next} notify={notify} refresh={refresh} />);
    await act(async () => { pending.resolve(book); });
    expect(screen.queryByRole('button', { name: '✓ 내 책장에 있음' })).toBeNull();
    view.unmount();
    expect(next.shelf.mock.calls[0][0].aborted).toBe(true);
    await act(async () => { nextRead.resolve([book]); });
  });

  it('prevents blank searches and trims keywords submitted by Enter and the search button', async () => {
    const { api, actor } = setup();
    expect(within(screen.getByRole('region', { name: '도서 검색 결과' })).getByRole('status').textContent).toContain('책 제목을 입력');
    await search(actor, '   ');
    expect(api.search).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('검색어를 입력해주세요.');
    await search(actor, '  한글 & 제목  ');
    await screen.findByText(book.title);
    expect(api.search.mock.calls[0][0]).toBe('한글 & 제목');
    const input = screen.getByRole('textbox');
    await actor.clear(input);
    await actor.type(input, '  다른 제목  ');
    await actor.click(screen.getByRole('button', { name: '검색', exact: true }));
    expect(api.search.mock.calls.map(call => call[0])).toEqual(['한글 & 제목', '다른 제목']);
  });

  it('shows loading, result cards and the existing fallback when a cover is missing or fails', async () => {
    const request = deferred();
    const { actor } = setup({ search: vi.fn().mockReturnValue(request.promise) });
    await search(actor);
    expect(within(screen.getByRole('region', { name: '도서 검색 결과' })).getByRole('status').getAttribute('aria-busy')).toBe('true');
    request.resolve([book, { ...book, isbn13: '9780000000002', title: '표지 없는 책', cover: '' }]);
    await screen.findByText(book.title);
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(within(card).getByText(book.author + ' | ' + book.publisher)).toBeTruthy();
    }
    expect(screen.getAllByLabelText('표지 없음')).toHaveLength(1);
    fireEvent.error(screen.getByRole('img', { name: `${book.title} 표지` }));
    expect(screen.getAllByLabelText('표지 없음')).toHaveLength(2);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('retries the failed keyword despite editing the input, then distinguishes empty results', async () => {
    const { api, actor } = setup({ search: vi.fn().mockRejectedValueOnce(new Error('검색 서버 오류')).mockResolvedValueOnce([]) });
    await search(actor, '실패한 검색');
    expect((await screen.findByRole('alert')).textContent).toContain('검색 서버 오류');
    await actor.clear(screen.getByRole('textbox'));
    await actor.type(screen.getByRole('textbox'), '아직 제출하지 않은 검색');
    await actor.click(screen.getByRole('button', { name: '다시 시도' }));
    await screen.findByText('결과 없음');
    expect(api.search.mock.calls.map(call => call[0])).toEqual(['실패한 검색', '실패한 검색']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['resolve', 'reject'])('ignores an obsolete search that later %ss after the latest result', async outcome => {
    const old = deferred();
    const { actor, api } = setup({ search: vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce([book]) });
    await search(actor, '먼저 검색');
    await search(actor, '최신 검색');
    await screen.findByText(book.title);
    expect(api.search.mock.calls[0][1].aborted).toBe(true);
    await act(async () => { old[outcome](outcome === 'resolve' ? [{ ...book, title: '오래된 결과' }] : new Error('오래된 오류')); });
    expect(screen.queryByText('오래된 결과')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(book.title)).toBeTruthy();
  });

  it('aborts a pending read when leaving the search screen', async () => {
    const request = deferred();
    const { actor, api, view } = setup({ search: vi.fn().mockReturnValue(request.promise) });
    await search(actor);
    view.unmount();
    expect(api.search.mock.calls[0][1].aborted).toBe(true);
    await act(async () => { request.resolve([book]); });
  });

  it('locks all add buttons during a request and retains success across searches without repeated POSTs', async () => {
    const request = deferred();
    const { actor, api, refresh, notify } = setup({ search: vi.fn().mockResolvedValue([book, { ...book, isbn13: '9780000000002', title: '다른 도서' }]), add: vi.fn().mockReturnValue(request.promise) });
    await search(actor);
    const buttons = await screen.findAllByRole('button', { name: '+ 내 책장에 추가' });
    await actor.dblClick(buttons[0]);
    expect(screen.getByRole('button', { name: '추가 중…' }).disabled).toBe(true);
    expect(buttons[1].disabled).toBe(true);
    await actor.click(buttons[1]);
    expect(api.add).toHaveBeenCalledExactlyOnceWith(book.isbn13);
    request.resolve({ ...book, bookId: 1 });
    await screen.findByText('내 책장에 추가했어요.');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('책장에 추가됨');
    await search(actor, '또 검색');
    const registered = await screen.findByRole('button', { name: '✓ 내 책장에 있음' });
    expect(registered.disabled).toBe(true);
    await actor.click(registered);
    expect(api.add).toHaveBeenCalledTimes(1);
  });

  it.each(['해당 책 정보를 찾을 수 없습니다.', '서버에 연결할 수 없습니다.'])('shows an add failure and allows retry without claiming ownership: %s', async message => {
    const { actor, api, refresh, notify } = setup({ add: vi.fn().mockRejectedValueOnce(new Error(message)).mockResolvedValueOnce({ ...book, bookId: 1 }) });
    await search(actor);
    await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(notify).toHaveBeenCalledWith(message, true);
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '✓ 내 책장에 있음' })).toBeNull();
    await actor.click(screen.getByRole('button', { name: '+ 내 책장에 추가' }));
    await screen.findByText('내 책장에 추가했어요.');
    expect(api.add).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('marks a book as registered only after the actual duplicate response', async () => {
    const { actor, api, refresh } = setup({ add: vi.fn().mockRejectedValue(new Error('이미 위시리스트에 등록된 책입니다.')) });
    await search(actor);
    await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
    expect((await screen.findByRole('alert')).textContent).toBe('이미 위시리스트에 등록된 책입니다.');
    expect(screen.getByRole('button', { name: '✓ 내 책장에 있음' }).disabled).toBe(true);
    expect(api.add).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('likes a search result by ISBN and unlikes it by the returned bookId', async () => {
    const { actor, api, notify } = setup({ like: vi.fn().mockResolvedValue({ ...book, bookId: 7 }), unlike: vi.fn().mockResolvedValue(null) });
    await search(actor);
    const heart = await screen.findByRole('button', { name: `${book.title} 읽고 싶은 책에 담기` });
    expect(heart.getAttribute('aria-pressed')).toBe('false');
    await actor.click(heart);
    expect(api.like).toHaveBeenCalledExactlyOnceWith(book.isbn13);
    const liked = await screen.findByRole('button', { name: `${book.title} 좋아요 취소` });
    expect(liked.getAttribute('aria-pressed')).toBe('true');
    expect(notify).toHaveBeenCalledWith('읽고 싶은 책에 담았어요');
    await actor.click(liked);
    expect(api.unlike).toHaveBeenCalledExactlyOnceWith(7);
    await screen.findByRole('button', { name: `${book.title} 읽고 싶은 책에 담기` });
    // 좋아요는 책장 추가와 별개
    expect(api.add).not.toHaveBeenCalled();
  });

  it('shows hearts already liked on the server and keeps the state on failure', async () => {
    const { actor, api, notify } = setup({ likes: vi.fn().mockResolvedValue([{ ...book, isbn13: ` ${book.isbn13} `, bookId: 3 }]),
      unlike: vi.fn().mockRejectedValue(new Error('취소 실패')) });
    await search(actor);
    await actor.click(await screen.findByRole('button', { name: `${book.title} 좋아요 취소` }));
    expect(api.unlike).toHaveBeenCalledExactlyOnceWith(3);
    expect(notify).toHaveBeenCalledWith('취소 실패', true);
    expect(screen.getByRole('button', { name: `${book.title} 좋아요 취소` }).disabled).toBe(false);
  });

  it('disables hearts when the liked list cannot be loaded', async () => {
    const { actor, api } = setup({ likes: vi.fn().mockRejectedValue(new Error('좋아요 API 오류')), like: vi.fn() });
    await search(actor);
    const heart = await screen.findByRole('button', { name: `${book.title} 읽고 싶은 책에 담기` });
    expect(heart.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('좋아요 API 오류');
    await actor.click(heart);
    expect(api.like).not.toHaveBeenCalled();
  });

  it('does not send an add request for missing ISBN data', async () => {
    const { actor, api } = setup({ search: vi.fn().mockResolvedValue([{ ...book, isbn13: ' ' }]) });
    await search(actor);
    await screen.findByText('ISBN 정보가 없어 추가할 수 없어요.');
    const button = screen.getByRole('button', { name: '+ 내 책장에 추가' });
    expect(button.disabled).toBe(true);
    await actor.click(button);
    expect(api.add).not.toHaveBeenCalled();
  });
});
