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
    login: (body) => request('/api/auth/login', { method: 'POST', body }),
    register: (body) => request('/api/auth/register', { method: 'POST', body }),
    sendCode: (email) => request('/api/auth/email/send-code', { method: 'POST', body: { email } }),
    verifyEmail: (email, code) => request('/api/auth/email/verify', { method: 'POST', body: { email, code } }),
    exchangeOAuth: (code) => request('/api/auth/oauth/exchange', { method: 'POST', body: { code } }),
    shelf: (signal) => request('/api/mybooks', { signal }),
    taste: (signal) => request('/api/taste/me', { signal }),
    genres: (signal) => request('/api/taste/genres', { signal }),
    saveGenres: (genres) => request('/api/taste/me/genres', { method: 'PUT', body: { genres } }),
    recommendations: (signal) => request('/api/taste/recommendations', { signal }),
    lookup: (isbn, signal) => request(`/api/library/lookup?isbn=${encodeURIComponent(isbn)}`, { signal }),
    catalog: (keyword, signal) => request(`/api/library?searchKeyword=${encodeURIComponent(keyword)}`, { signal }),
    search: (keyword, signal) => request(`/api/library/search?keyword=${encodeURIComponent(keyword)}`, { signal }),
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
    spoilerPreviews: (bookId, signal) => request(`/api/review/spoilers?bookId=${bookId}`, { signal }),
    revealReview: (id, signal) => request(`/api/review/${id}/reveal`, { method: 'POST', body: { confirmed: true }, signal }),
    review: (body) => request('/api/review', { method: 'POST', body }),
    updateReview: (id, body) => request(`/api/review/${id}`, { method: 'PATCH', body }),
    deleteReview: (id) => request(`/api/review/${id}`, { method: 'DELETE' }),
    setReviewReaction: (id, type, selected) => request(`/api/review/${id}/reactions/${type}`, { method: selected ? 'PUT' : 'DELETE' }),
    mine: (signal) => request('/api/review/mine', { signal }),
  };
}
