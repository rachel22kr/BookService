// Real HTTP + Express + JWT + frontend adapter; DB/mail/Google/provider are test doubles.
// No .env, actual credentials, migrations, database writes or external requests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { AuthService } = require('../dist/auth/Services/AuthService');
const { AuthController } = require('../dist/auth/Controllers/AuthController');
const { EmailVerificationController } = require('../dist/auth/Controllers/EmailVerificationController');
const { OAuthController } = require('../dist/auth/Controllers/OAuthController');
const { OAuthStateStore } = require('../dist/auth/Services/OAuthStateStore');
const { LibraryController } = require('../dist/books/Controllers/LibraryController');
const { MyBookController } = require('../dist/books/Controllers/MyBookController');
const { MyBookService } = require('../dist/books/Services/MyBookService');
const { BookService } = require('../dist/books/Services/BookService');
const { ReviewController } = require('../dist/reviews/Controllers/ReviewController');
const { createAuthentication } = require('../dist/Common/Http/Authentication');
const { InvalidOperationError } = require('../dist/Common/Http/Errors');

test('frontend to Express HTTP contracts (service doubles; not a real DB integration test)', async t => {
  const nativeFetch = global.fetch;
  const key = randomBytes(32).toString('hex');
  const password = randomBytes(16).toString('hex');
  const user = { id: 1, name: 'Fixture', email: 'reader@example.invalid', createdAt: new Date().toISOString(), passwordHash: bcrypt.hashSync(password, 4) };
  let query;
  const db = { query: async (sql, params) => { query = { sql, params }; return { rows: params[0] === user.email ? [user] : [] }; } };
  const auth = new AuthService(db, { get: name => name === 'Jwt:Key' ? key : undefined }, { isVerified: async () => false });
  const token = jwt.sign({ sub: '1' }, key, { expiresIn: '1h' });
  const { authenticate, authorize } = createAuthentication(key);
  const providerBook = { title: 'Fixture book', author: 'Writer', publisher: 'Publisher', isbn13: '9780000000001', cover: '', totalPages: 0 };
  const shelfBook = { ...providerBook, bookId: 7, totalPages: 100, currentPage: 0, addedAt: new Date().toISOString() };
  let saved = null;
  const ids = [];
  let searchRequest;
  const bookService = {
    searchKakao: async (keyword, options) => {
      searchRequest = { keyword, ...options };
      return keyword === 'empty' ? [] : [providerBook];
    },
    lookupByIsbn: async isbn => isbn === providerBook.isbn13 ? { ...providerBook, totalPages: 100 } : null,
    getBookList: async () => [],
  };
  const myBooks = {
    getMyBooks: async id => { ids.push(id); return id === 1 && saved ? [saved] : []; },
    addBook: async (id, dto) => {
      ids.push(id); assert.equal(dto.isbn13, providerBook.isbn13);
      if (saved) throw new InvalidOperationError('이미 위시리스트에 등록된 책입니다.');
      saved = { ...shelfBook }; return saved;
    },
    updatePage: async (id, bookId, dto) => { ids.push(id); assert.equal(bookId, 7); saved = { ...saved, currentPage: dto.currentPage }; return saved; },
    setReadingStatus: async (id, bookId, status) => {
      ids.push(id);
      assert.equal(bookId, 7);
      saved = { ...saved, status };
      return saved;
    },
    setCompletion: async (id, bookId, completed) => {
      ids.push(id);
      assert.equal(bookId, 7);
      saved = { ...saved, completedManually: completed, status: completed ? 'Completed' : 'Reading' };
      return saved;
    },
    removeBook: async (id, bookId) => { ids.push(id); assert.equal(bookId, 7); saved = null; },
  };
  const review = { id: 10, bookId: 7, writerId: 1, page: 20, content: 'Fixture review', createdAt: new Date().toISOString() };
  const reviews = {
    createReview: async (id, dto) => { ids.push(id); assert.deepEqual(dto, { bookId: 7, page: 20, content: review.content }); return review; },
    getNearbyReviews: async (id, query, take) => { ids.push(id); assert.equal(query.currentPage, 20); assert.equal(take, 5); return [review]; },
    getMyReviews: async id => { ids.push(id); return [{ ...review, bookTitle: providerBook.title, cover: '' }]; },
  };
  const mailCalls = [];
  const mail = { codeTtlSeconds: 300, sendCode: async email => { mailCalls.push(['send', email]); }, verify: async (email, code) => { mailCalls.push(['verify', email, code]); } };
  const store = new OAuthStateStore();
  const oauthAuth = { loginById: async id => { assert.equal(id, 1); return { user, accessToken: token }; } };
  const google = { isConfigured: true, redirectUri: 'http://localhost/api/auth/oauth/google/callback', isAllowedRedirectUri: uri => uri === 'http://localhost/', buildAuthorizationUrl: state => `https://accounts.google.com/o/oauth2/v2/auth?state=${state}` };
  const app = express();
  app.use(cors()); app.use(express.json()); app.use(authenticate);
  app.use('/api/auth', AuthController(auth));
  app.use('/api/auth/email', EmailVerificationController(mail));
  app.use('/api/auth/oauth', OAuthController(oauthAuth, google, store));
  app.use('/api/library', LibraryController(bookService));
  app.use('/api/mybooks', MyBookController(myBooks, authorize));
  app.use('/api/review', ReviewController(reviews, authorize));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  global.fetch = (url, init) => nativeFetch(new URL(url, base), init);
  const { createApi } = await import(pathToFileURL(path.resolve(__dirname, '../frontend/src/api.js')).href);
  const api = createApi(token, () => {});
  const publicApi = createApi(undefined, () => {});
  try {
    await t.test('login normalization reaches real AuthService; JWT and response contract remain valid', async () => {
      const result = await publicApi.login({ email: '  Reader@Example.invalid  ', password });
      assert.equal(result.user.id, 1);
      assert.equal(jwt.verify(result.accessToken, key).sub, '1');
      assert.deepEqual(query.params, [user.email]);
      assert.ok(query.sql.includes('LOWER("Email")'));
    });
    await t.test('invalid password is rejected by real AuthService', async () => {
      await assert.rejects(publicApi.login({ email: user.email, password: 'incorrect-fixture' }), { message: '이메일 또는 비밀번호가 올바르지 않습니다.' });
    });
    await t.test('send-code and verify endpoints receive frontend DTOs', async () => {
      await publicApi.sendCode(user.email); await publicApi.verifyEmail(user.email, '123456');
      assert.deepEqual(mailCalls, [['send', user.email], ['verify', user.email, '123456']]);
    });
    await t.test('search DTO, empty results, lookup success/no-result, encoded keyword', async () => {
      assert.deepEqual(await api.search('한글 & 제목'), [providerBook]);
      assert.deepEqual(searchRequest, { keyword: '한글 & 제목', field: 'title', genres: [] });
      await publicApi.search('김영하', undefined, { field: 'author', genres: ['소설', '에세이'] });
      assert.deepEqual(searchRequest, { keyword: '김영하', field: 'author', genres: ['소설', '에세이'] });
      await assert.rejects(publicApi.search('책', undefined, { field: 'isbn' }), error => error.status === 400);
      await assert.rejects(publicApi.search('책', undefined, { genres: ['invalid'] }), error => error.status === 400);
      assert.deepEqual(await api.search('empty'), []);
      const result = await nativeFetch(base + '/api/library/lookup?isbn=' + providerBook.isbn13);
      assert.equal(result.status, 200); assert.equal((await result.json()).totalPages, 100);
      assert.equal((await nativeFetch(base + '/api/library/lookup?isbn=missing')).status, 404);
    });
    await t.test('shelf/add/duplicate/detail DTO/progress/read-after-write/remove contracts', async () => {
      assert.deepEqual(await api.shelf(), []);
      assert.equal((await api.add(providerBook.isbn13)).bookId, 7);
      await assert.rejects(api.add(providerBook.isbn13), { message: '이미 위시리스트에 등록된 책입니다.' });
      assert.equal((await api.updatePage(7, 20)).currentPage, 20);
      await assert.rejects(api.setCompletion(7, "true"), error => error.status === 400);
      assert.equal((await api.setCompletion(7, true)).status, 'Completed');
      const undone = await api.setCompletion(7, false);
      assert.equal(undone.completedManually, false);
      assert.equal(undone.currentPage, 20);
      await assert.rejects(api.setReadingStatus(7, 'unknown'), error => error.status === 400);
      assert.equal((await api.setReadingStatus(7, 'NotStarted')).status, 'NotStarted');
      assert.equal((await api.setReadingStatus(7, 'Reading')).currentPage, 20);
      assert.equal((await api.shelf())[0].currentPage, 20);
      assert.equal(await api.remove(7), null);
      assert.deepEqual(await api.shelf(), []);
    });
    await t.test('real MyBookService rejects a different provider ISBN before any database write', async () => {
      const statements = [];
      const fixtureDb = { query: async sql => {
        statements.push(sql);
        return { rows: sql.includes('COUNT(*)') ? [{ count: 0 }] : [] };
      } };
      for (const returnedIsbn of ['9780000000002', '']) {
        const service = new MyBookService(fixtureDb, { lookupByIsbn: async () => ({ ...providerBook, isbn13: returnedIsbn }) });
        await assert.rejects(service.addBook(1, { isbn13: providerBook.isbn13 }), { message: '조회한 도서의 ISBN이 요청과 일치하지 않습니다.' });
      }
      assert.ok(statements.every(sql => !/INSERT|UPDATE|DELETE/.test(sql)));
    });
    await t.test('review create/near/mine contracts and authenticated user ID propagation', async () => {
      assert.equal((await api.review({ bookId: 7, page: 20, content: review.content })).id, 10);
      assert.deepEqual(await api.nearby({ bookId: 7, currentPage: 20 }), [review]);
      assert.equal((await api.mine())[0].bookTitle, providerBook.title);
      assert.ok(ids.every(id => id === 1));
      const other = createApi(jwt.sign({ sub: '2' }, key, { expiresIn: '1h' }), () => {});
      assert.deepEqual(await other.shelf(), []); assert.equal(ids.at(-1), 2);
    });
    for (const [label, credential] of [['missing', undefined], ['invalid', 'invalid-fixture'], ['expired', jwt.sign({ sub: '1' }, key, { expiresIn: -601 })]]) {
      await t.test(`${label} token rejects all protected frontend endpoints`, async () => {
        const routes = [['GET', '/api/mybooks'], ['POST', '/api/mybooks'], ['DELETE', '/api/mybooks/7'], ['PATCH', '/api/mybooks/7/page'], ['PUT', '/api/mybooks/7/completion'], ['PUT', '/api/mybooks/7/status'], ['GET', '/api/review/near'], ['GET', '/api/review/mine'], ['POST', '/api/review'], ['PATCH', '/api/review/10'], ['DELETE', '/api/review/10']];
        for (const [method, route] of routes) {
          const res = await nativeFetch(base + route, { method, headers: credential ? { Authorization: `Bearer ${credential}` } : {} });
          assert.equal(res.status, 401, route);
        }
      });
    }
    await t.test('CORS preflight accepts authorization/content-type/PATCH', async () => {
      const result = await nativeFetch(base + '/api/mybooks/7/page', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'authorization,content-type' } });
      assert.equal(result.status, 204); assert.equal(result.headers.get('access-control-allow-origin'), '*');
      assert.match(result.headers.get('access-control-allow-methods'), /PATCH/);
    });
    await t.test('OAuth start/state cookie/cancelled callback and one-time exchange', async () => {
      const start = await nativeFetch(base + '/api/auth/oauth/google/start?redirect_uri=http%3A%2F%2Flocalhost%2F&state=client-fixture', { redirect: 'manual' });
      assert.equal(start.status, 302);
      const state = new URL(start.headers.get('location')).searchParams.get('state');
      const cookie = start.headers.get('set-cookie').split(';')[0];
      const cancelled = await nativeFetch(base + `/api/auth/oauth/google/callback?state=${encodeURIComponent(state)}&error=access_denied`, { headers: { Cookie: cookie }, redirect: 'manual' });
      assert.equal(cancelled.status, 302);
      const destination = new URL(cancelled.headers.get('location'));
      assert.equal(destination.searchParams.get('state'), 'client-fixture');
      assert.equal(destination.searchParams.get('error'), 'access_denied');
      const code = store.issueCode(1);
      assert.equal((await publicApi.exchangeOAuth(code)).accessToken, token);
      await assert.rejects(publicApi.exchangeOAuth(code), { message: '로그인 코드가 만료되었거나 올바르지 않습니다.' });
    });
    await t.test('OAuth rejects unapproved redirects, missing state and malformed state cookie with 400', async () => {
      const forbidden = await nativeFetch(base + '/api/auth/oauth/google/start?redirect_uri=https%3A%2F%2Ffixture.invalid%2F', { redirect: 'manual' });
      assert.equal(forbidden.status, 400);
      assert.equal((await nativeFetch(base + '/api/auth/oauth/google/callback', { redirect: 'manual' })).status, 400);
      const malformed = await nativeFetch(base + '/api/auth/oauth/google/callback?state=fixture', { headers: { Cookie: 'sync_oauth_state=%E0%A4%A' }, redirect: 'manual' });
      assert.equal(malformed.status, 400);
    });
  } finally {
    global.fetch = nativeFetch;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('BookService maps Kakao search fields and filters by stored or ISBN classification', async t => {
  const isbns = ['9780000000001', '9780000000002', '9780000000003'];
  const targets = [];
  const metadataRequests = [];
  t.mock.method(global, 'fetch', async input => {
    const url = new URL(input);
    if (url.hostname === 'dapi.kakao.com') {
      targets.push(url.searchParams.get('target'));
      return Response.json({ documents: [...isbns, isbns[1], ''].map(isbn => ({ title: isbn, isbn })) });
    }
    assert.equal(url.hostname, 'www.nl.go.kr');
    const isbn = url.searchParams.get('isbn');
    metadataRequests.push(isbn);
    return Response.json({ docs: isbn === isbns[1] ? [{ EA_ISBN: isbn, KDC: '814.7' }] : [] });
  });
  const db = { query: async (sql, params) => {
    assert.match(sql, /"Isbn13" = ANY/);
    assert.deepEqual(params, [isbns]);
    return { rows: [{ isbn13: isbns[0], genre: '소설' }] };
  } };
  const service = new BookService(db, { get: () => 'fixture-key' });
  assert.equal((await service.searchKakao('책')).length, 5);
  assert.deepEqual(metadataRequests, []);
  const filtered = await service.searchKakao('작가', { field: 'author', genres: ['소설', '에세이'] });
  assert.deepEqual(filtered.map(({ isbn13, genre }) => [isbn13, genre]), [
    [isbns[0], '소설'], [isbns[1], '에세이'], [isbns[1], '에세이'],
  ]);
  assert.deepEqual(metadataRequests, isbns.slice(1));
  await service.searchKakao('출판사', { field: 'publisher' });
  assert.deepEqual(targets, ['title', 'person', 'publisher']);
});

test('MyBookService adds a fourth active book and can reopen completed books', async () => {
  const books = Array.from({ length: 5 }, (_, index) => ({
    id: index + 1, isbn13: `978000000000${index + 1}`, title: `Book ${index + 1}`, totalPages: index === 4 ? 0 : 100,
  }));
  const shelf = new Map();
  const client = {
    release() {},
    async query(sql, params) {
      if (/^(BEGIN|COMMIT|ROLLBACK)|FROM "Users"/.test(sql)) return { rows: [] };
      if (sql.startsWith('SELECT 1')) return { rowCount: Number(shelf.has(params[1])) };
      if (sql.startsWith('INSERT INTO "UserBooks"')) {
        const [userId, bookId, currentPage, addedAt] = params;
        const row = { id: bookId, userId, bookId, currentPage, addedAt, completedManually: false, activeStatusOverride: null };
        shelf.set(bookId, row);
        return { rows: [row] };
      }
      if (sql.includes('FROM "UserBooks"') && !sql.includes('COUNT')) return { rows: [shelf.get(params[1])] };
      if (sql.includes('FROM "Books"')) return { rows: [books.find(book => book.id === params[0])] };
      if (/^UPDATE "UserBooks"\s+SET "CurrentPage"/.test(sql)) {
        Object.assign(shelf.get(params[1]), { currentPage: params[0], completedManually: params[2], activeStatusOverride: null });
        return { rows: [] };
      }
      if (sql.startsWith('UPDATE "UserBooks" SET "CompletedManually"')) {
        Object.assign(shelf.get(params[2]), { completedManually: params[0], activeStatusOverride: params[1] });
        return { rows: [] };
      }
      assert.fail(`Unexpected shelf query: ${sql}`);
    },
  };
  const db = {
    connect: async () => client,
    query: async (sql, [isbn13]) => {
      assert.match(sql, /WHERE "Isbn13" =/);
      return { rows: [books.find(book => book.isbn13 === isbn13)] };
    },
  };
  const service = new MyBookService(db, {});
  for (const book of books) {
    assert.equal((await service.addBook(1, { isbn13: book.isbn13 })).status, 'NotStarted');
  }
  assert.equal(shelf.size, 5);
  assert.equal((await service.updatePage(1, 1, { currentPage: 100 })).status, 'Completed');
  assert.equal((await service.updatePage(1, 1, { currentPage: 90 })).status, 'Reading');
  assert.equal((await service.setReadingStatus(1, 5, 'Completed')).status, 'Completed');
  assert.equal((await service.updatePage(1, 5, { currentPage: 10 })).status, 'Reading');
  assert.equal(shelf.get(5).completedManually, false);
  assert.equal((await service.setReadingStatus(1, 5, 'Completed')).status, 'Completed');
  assert.equal((await service.setReadingStatus(1, 5, 'Reading')).status, 'Reading');
  await assert.rejects(service.addBook(1, { isbn13: books[0].isbn13 }), /이미 위시리스트에 등록/);
});
