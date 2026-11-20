import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Shelf from './pages/Shelf.jsx';
import Search from './pages/Search.jsx';
import { useResource } from './useResource.js';

afterEach(cleanup);
const noop = () => {};
const pending = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

describe('request state recovery', () => {
  it('shows loading, an error, then reloads the shelf without refreshing the page', async () => {
    const request = pending();
    const api = { shelf: vi.fn().mockReturnValueOnce(request.promise).mockRejectedValueOnce(new Error('연결 실패')).mockResolvedValueOnce([]) };
    const actor = userEvent.setup();
    const view = render(<Shelf api={api} revision={0} refresh={noop} notify={noop} openBook={noop} />);
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    request.resolve([]);
    await waitFor(() => expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('false'));
    view.rerender(<Shelf api={api} revision={1} refresh={noop} notify={noop} openBook={noop} />);
    expect((await screen.findByRole('alert')).textContent).toContain('연결 실패');
    await actor.click(screen.getByRole('button', { name: '다시 시도' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(api.shelf).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('status').textContent).toContain('아직');
  });

  it('retries the submitted search even when the input has since changed', async () => {
    const actor = userEvent.setup();
    const api = { shelf: vi.fn().mockResolvedValue([]), likes: vi.fn().mockResolvedValue([]), recommendations: vi.fn().mockResolvedValue([]), search: vi.fn().mockRejectedValueOnce(new Error('검색 실패')).mockResolvedValueOnce([]) };
    render(<Search api={api} notify={noop} refresh={noop} />);
    const results = within(screen.getByRole('region', { name: '도서 검색 결과' }));
    expect(results.getByRole('status').textContent).toContain('책 제목');
    const input = screen.getByRole('textbox');
    await actor.type(input, '첫 검색{Enter}');
    await screen.findByRole('alert');
    await actor.clear(input);
    await actor.type(input, '다른 검색');
    await actor.click(screen.getByRole('button', { name: '다시 시도' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(api.search.mock.calls.map(call => call[0])).toEqual(['첫 검색', '첫 검색']);
    expect(results.getByRole('status').textContent).toContain('결과 없음');
  });

  it('ignores an obsolete result after a dependency changes', async () => {
    const first = pending();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(['new']);
    function Probe({ version }) {
      const resource = useResource(load, [version]);
      return <div>{resource.loading ? 'pending' : resource.data.join(',')}</div>;
    }
    const view = render(<Probe version={0} />);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    view.rerender(<Probe version={1} />);
    await screen.findByText('new');
    first.resolve(['old']);
    await waitFor(() => expect(screen.queryByText('old')).toBeNull());
    expect(load.mock.calls[0][0].aborted).toBe(true);
  });

  it('turns a synchronous loader failure into an error with retry', async () => {
    const api = { shelf: vi.fn(() => { throw new Error('동기 오류'); }) };
    render(<Shelf api={api} revision={0} refresh={noop} notify={noop} openBook={noop} />);
    expect((await screen.findByRole('alert')).textContent).toContain('동기 오류');
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeTruthy();
  });
});
