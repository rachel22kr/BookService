export function readSession() {
  try {
    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    return token && user?.name && user?.email ? { token, user } : null;
  } catch { return null; }
}

export function saveSession(session) {
  if (session) {
    localStorage.setItem('token', session.token);
    localStorage.setItem('user', JSON.stringify(session.user));
  } else {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  }
}

export function createApi(token, onExpired, isCurrent = () => true) {
  function assertCurrent() {
    if (!isCurrent()) throw new DOMException('Session changed', 'AbortError');
  }
  async function request(path, { body, ...options } = {}) {
    assertCurrent();
    let response;
    try {
      response = await fetch(path, {
        ...options,
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      assertCurrent();
      if (error.name === 'AbortError') throw error;
      throw new Error('서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.');
    }
    const text = await response.text();
    assertCurrent();
    let data = text || null;
    try { if (text) data = JSON.parse(text); } catch { /* Plain text errors are also supported. */ }
    if (!response.ok) {
      if (response.status === 401 && token) onExpired();
      const validation = data?.errors && Object.values(data.errors).flat().join(' ');
      const error = new Error(data?.message || validation || data?.title ||
        (typeof data === 'string' && !data.includes('<') ? data : '') ||
        (response.status === 401 ? '로그인이 필요합니다.' : `요청 실패 (${response.status})`));
      error.status = response.status;
      if (data?.errors && typeof data.errors === 'object') error.errors = data.errors;
      throw error;
    }
    return data;
  }
  return {
    exchangeOAuth: (code) => request('/api/auth/oauth/exchange', { method: 'POST', body: { code } }),
    shelf: (signal) => request('/api/mybooks', { signal }),
    taste: (signal) => request('/api/taste/me', { signal }),
    genres: (signal) => request('/api/taste/genres', { signal }),
    saveGenres: (genres) => request('/api/taste/me/genres', { method: 'PUT', body: { genres } }),
    recommendations: (signal, sort, genre) => {
      const query = new URLSearchParams();
      if (sort !== undefined) { query.set('take', '50'); query.set('sort', sort); }
      if (genre) query.set('genre', genre);
      return request(`/api/taste/recommendations${query.size ? `?${query}` : ''}`, { signal });
    },
    popularityByIsbn: (isbns, signal) => request(`/api/library/popularity?isbn=${encodeURIComponent(isbns.join(','))}`, { signal }),
    ratingsByIsbn: (isbns, signal) => request(`/api/ratings?isbn=${encodeURIComponent(isbns.join(','))}`, { signal }),
    memoHistory: (signal) => request('/api/memos', { signal }),
    memos: (id, signal) => request('/api/memos/' + id + '/state', { signal }),
    changeMemo: (id, body) => request('/api/memos/' + id, { method: 'PUT', body }),
    deleteMemo: (bookId, memoId) => request('/api/memos/' + bookId + '/' + memoId, { method: 'DELETE' }),
    submitReview: (body) => request('/api/review-submissions', { method: 'POST', body }),
    bookRating: (id, signal) => request(`/api/ratings/${id}`, { signal }),
    saveBookRating: (id, halfStars) => request(`/api/ratings/${id}`, { method: 'PUT', body: { halfStars } }),
    removeBookRating: (id) => request(`/api/ratings/${id}`, { method: 'DELETE' }),
    lookup: (isbn, signal) => request(`/api/library/lookup?isbn=${encodeURIComponent(isbn)}`, { signal }),
    catalog: (keyword, signal) => request(`/api/library?searchKeyword=${encodeURIComponent(keyword)}`, { signal }),
    search: (keyword, signal, { field = 'title', genres = [], sort = 'accuracy' } = {}) => {
      const query = [`keyword=${encodeURIComponent(keyword)}`];
      if (field !== 'title') query.push(`field=${encodeURIComponent(field)}`);
      if (sort === 'latest') query.push('sort=latest');
      if (genres.length) query.push(`genre=${encodeURIComponent(genres.join(','))}`);
      return request(`/api/library/search?${query.join('&')}`, { signal });
    },
    monthlyBooks: (signal) => request('/api/monthly', { signal }),
    bestBooks: (tab, genre, signal) => {
      const query = new URLSearchParams({ tab });
      if (genre) query.set('genre', genre);
      return request(`/api/best?${query}`, { signal });
    },
    browse: (region, genre, signal) => request(`/api/library/browse?region=${encodeURIComponent(region)}&genre=${encodeURIComponent(genre)}`, { signal }),
    add: (isbn13) => request('/api/mybooks', { method: 'POST', body: { isbn13 } }),
    registerBook: (body) => request('/api/library/books', { method: 'POST', body }),
    remove: (id) => request(`/api/mybooks/${id}`, { method: 'DELETE' }),
    likes: (signal) => request('/api/likes', { signal }),
    like: (isbn13) => request('/api/likes', { method: 'POST', body: { isbn13 } }),
    unlike: (id) => request(`/api/likes/${id}`, { method: 'DELETE' }),
    updatePage: (id, currentPage) => request(`/api/mybooks/${id}/page`, { method: 'PATCH', body: { currentPage } }),
    setCompletion: (id, completed) => request(`/api/mybooks/${id}/completion`, { method: 'PUT', body: { completed } }),
    setReadingStatus: (id, status) => request(`/api/mybooks/${id}/status`, { method: 'PUT', body: { status } }),
    nearby: (book, signal) => request(`/api/review/near?bookId=${book.bookId}&currentPage=${book.currentPage}&take=5`, { signal }),
    readingReviews: (book, signal) => request(`/api/review/timeline?bookId=${book.bookId}&currentPage=${book.currentPage}`, { signal }),
    spoilerPreviews: (bookId, signal) => request(`/api/review/spoilers?bookId=${bookId}`, { signal }),
    revealReview: (id, signal) => request(`/api/review/${id}/reveal`, { method: 'POST', body: { confirmed: true }, signal }),
    review: (body) => request('/api/review', { method: 'POST', body }),
    updateReview: (id, body) => request(`/api/review/${id}`, { method: 'PATCH', body }),
    deleteReview: (id) => request(`/api/review/${id}`, { method: 'DELETE' }),
    reviewComments: (id, revealed, signal) => request(`/api/review/${id}/comments${revealed ? '?reveal=true' : ''}`, { signal }),
    addReviewComment: (id, content, revealed) => request(`/api/review/${id}/comments${revealed ? '?reveal=true' : ''}`, { method: 'POST', body: { content } }),
    deleteReviewComment: (id, commentId) => request(`/api/review/${id}/comments/${commentId}`, { method: 'DELETE' }),
    setReviewReaction: (id, type, selected) => request(`/api/review/${id}/reactions/${type}`, { method: selected ? 'PUT' : 'DELETE' }),
    mine: (signal) => request('/api/review/mine', { signal }),
  };
}
