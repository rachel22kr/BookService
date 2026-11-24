// Real HTTP + authentication + production controllers/client; taste/provider services are doubles.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createAuthentication } = require('../dist/Common/Http/Authentication');
const { TasteController } = require('../dist/taste/Controllers/TasteController');
const { TasteService } = require('../dist/taste/Services/TasteService');
const { LibraryController } = require('../dist/books/Controllers/LibraryController');
const { GenreBrowseService } = require('../dist/books/Services/GenreBrowseService');

test('taste profiles limit groups and shares to saved genres', async () => {
  const preferences = [
    { userId: 1, genre: '소설' },
    { userId: 1, genre: '에세이' },
    { userId: 2, genre: '철학·심리' },
  ];
  const activity = [
    { userId: 1, genre: '소설', weight: 4 },
    { userId: 1, genre: '에세이', weight: 4 },
    { userId: 1, genre: '철학·심리', weight: 10 },
    { userId: 2, genre: '철학·심리', weight: 3 },
    { userId: 2, genre: '소설', weight: 5 },
    { userId: 3, genre: '철학·심리', weight: 5 },
  ];
  const service = new TasteService({
    async query(sql) {
      if (sql.includes('GROUP BY')) return { rows: activity };
      if (sql.includes('FROM "UserPreferredGenres"')) return { rows: preferences };
      return { rows: [] };
    },
  });

  const profile = await service.getProfile(1);
  assert.deepEqual(profile.preferredGenres, ['소설', '에세이']);
  assert.deepEqual(profile.topGenres, [
    { genre: '소설', share: 0.5 },
    { genre: '에세이', share: 0.5 },
  ]);
  assert.deepEqual(profile.group, { genre: '소설', memberCount: 1 });
  assert.deepEqual((await service.getProfile(3)).group, { genre: '철학·심리', memberCount: 2 });

});

test('recommendations rank all eligible books in preferred genres before applying the limit, and use monthly or app statistics without preferences', async () => {
  const isbn = id => `978000000${String(id).padStart(4, '0')}`;
  const books = [
    { bookId: 1, genre: '소설', shelfCount: 4, likeCount: 1, averageRating: 3 },
    { bookId: 2, genre: '에세이', shelfCount: 0, likeCount: 7, averageRating: 4 },
    { bookId: 3, genre: '철학·심리', shelfCount: 10, likeCount: 9, averageRating: 5 },
    { bookId: 4, genre: '소설', shelfCount: 0, likeCount: 0, averageRating: 4.9 },
    { bookId: 5, genre: '소설', shelfCount: 20, likeCount: 20, averageRating: 5, excluded: true },
  ].map(book => ({ isbn13: isbn(book.bookId), ...book }));
  const monthlyIds = [5, 1, 6, 2, ...Array.from({ length: 46 }, (_, i) => i + 7), 3];
  const genres = new Map([[1, ['소설', '에세이']], [3, ['자연과학']]]);
  let monthlyReads = 0;
  const service = new TasteService({
    async query(sql, [userId, preferred, monthlyIsbns]) {
      if (sql.includes('FROM "UserPreferredGenres"')) return { rows: (genres.get(userId) ?? []).map(genre => ({ genre })) };
      assert.match(sql, /FROM "BookLikes"/);
      return { rows: books.filter(book => (!preferred && !monthlyIsbns) ||
        preferred?.includes(book.genre) || monthlyIsbns?.includes(book.isbn13)) };
    },
  }, {
    async getLatest() {
      monthlyReads++;
      return { books: monthlyIds.map((id, index) => ({ isbn13: isbn(id), rank: index + 1, title: `Monthly ${id}`, genre: '소설' })) };
    },
  }, {
    async popularForGenres(selected) {
      const books = [
        { isbn13: isbn(4), genre: '소설', title: '낮은 대출 순위', loanCount: 70 },
        { isbn13: isbn(52), genre: '자연과학', title: '앱 미등록 과학책', loanCount: 90 },
        { isbn13: isbn(53), genre: '에세이', title: '앱 미등록 에세이', loanCount: 150 },
      ];
      return books.filter(book => selected.includes(book.genre));
    },
  });
  const ids = books => books.map(book => book.bookId);
  const personalized = await service.getRecommendations(1, 10);
  assert.deepEqual(ids(personalized), [null, 4, 5, 2, 1]);
  assert.deepEqual(personalized[0].reasons, ["선호 장르 '에세이'", '도서관에서 150회 대출된 책']);
  assert.deepEqual(ids(await service.getRecommendations(1, 1, 'averageRating')), [4]);
  assert.deepEqual(ids(await service.getRecommendations(1, 1, 'shelfCount')), [1]);
  const fromEmptyCatalog = await service.getRecommendations(3, 10);
  assert.deepEqual(fromEmptyCatalog.map(book => [book.bookId, book.isbn13]), [[null, isbn(52)]]);
  assert.deepEqual((await service.getRecommendations(2, 1, 'popular', '자연과학')).map(book => book.isbn13), [isbn(52)]);
  assert.deepEqual(ids(await service.getRecommendations(2, 10, 'likeCount')), [3, 2, 1]);
  assert.deepEqual(ids(await service.getRecommendations(2, 10, 'shelfCount')), [3, 1]);
  assert.equal(monthlyReads, 0);

  const monthly = await service.getRecommendations(2, 50);
  assert.equal(monthly.length, 49);
  assert.deepEqual(ids(monthly.slice(0, 3)), [1, null, 2]);
  assert.equal(monthly[1].isbn13, isbn(6));
  assert.deepEqual(monthly[1].reasons, ['월간 인기 3위']);
  assert.ok(!monthly.some(book => book.bookId === 3));
  assert.deepEqual(ids(await service.getRecommendations(2, 3, 'averageRating')), [2, 1, null]);
});

test('genre lending requests keep only the chosen KDC genre and share cached reads', async () => {
  const nativeFetch = global.fetch;
  let requests = 0;
  global.fetch = async url => {
    requests++;
    const params = new URL(String(url)).searchParams;
    assert.equal(params.get('kdc'), '4');
    return new Response(JSON.stringify({ response: { docs: [
      { doc: { bookname: '과학', class_no: '404', loan_count: '72', isbn13: '9780000000001' } },
      { doc: { bookname: '소설', class_no: '813', loan_count: '90', isbn13: '9780000000002' } },
      { doc: { bookname: '어린이 과학', class_no: '404', addition_symbol: '7', isbn13: '9780000000003' } },
    ] } }));
  };
  try {
    const service = new GenreBrowseService({ get: () => 'fixture' });
    const [one, two] = await Promise.all([service.popularForGenres(['자연과학']), service.popularForGenres(['자연과학'])]);
    assert.deepEqual(one.map(book => [book.title, book.loanCount]), [['과학', 72]]);
    assert.deepEqual(two, one);
    assert.equal(requests, 1);
  } finally {
    global.fetch = nativeFetch;
  }
});

test('v4 frontend methods match production public/taste controllers (service doubles)', async t => {
  const profile = { group: { genre: 'Novel', memberCount: 4 }, similarReaderCount: 3, preferredGenres: [], topGenres: [{ genre: 'Novel', share: 0.8 }] };
  const book = { bookId: 7, isbn13: '9788936434120', title: 'Contract book', author: 'Writer', totalPages: 100, cover: null, publisher: null, genre: 'Novel', score: 0.75, reasons: ['Similar readers'] };
  const seen = [];
  const secret = randomBytes(32).toString('hex');
  const { authenticate, authorize } = createAuthentication(secret);
  const app = express(); app.use(authenticate);
  app.use('/api/taste', TasteController({
    getProfile: async id => { seen.push(id); return profile; },
    getRecommendations: async (id, take, sort, genre) => {
      seen.push(id);
      assert.equal(take, sort === 'popular' && !genre ? 10 : 50);
      return [{ ...book, sort, genreFilter: genre }];
    },
  }, authorize));
  app.use('/api/library', LibraryController({
    searchKakao: async keyword => { assert.equal(keyword, 'book & title'); return [book]; },
    lookupByIsbn: async isbn => { assert.equal(isbn, book.isbn13); return book; },
    getBookList: async query => { assert.equal(query.searchKeyword, 'Contract book'); return [{ id: 7, title: book.title, author: book.author, totalPages: 100 }]; },
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const nativeFetch = global.fetch;
  global.fetch = (input, options) => nativeFetch(new URL(input, base), options);
  try {
    const { createApi } = await import(pathToFileURL(path.resolve('frontend/src/api.js')).href);
    const guest = createApi(null, () => assert.fail('guest must not expire a session'));
    const loggedIn = createApi(jwt.sign({ sub: '42' }, secret, { expiresIn: '1h' }), () => assert.fail('valid token must not expire'));
    await t.test('search, lookup and DB catalog stay accessible without login', async () => {
      assert.equal((await guest.search('book & title'))[0].title, book.title);
      assert.equal((await guest.lookup(book.isbn13)).totalPages, 100);
      assert.equal((await guest.catalog(book.title))[0].id, 7);
    });
    await t.test('profile/recommendations reject guest requests with 401', async () => {
      await assert.rejects(guest.taste(), error => error.status === 401);
      await assert.rejects(guest.recommendations(), error => error.status === 401);
      assert.deepEqual(seen, []);
    });
    await t.test('Bearer profile/group/reasons reach the UI unchanged', async () => {
      assert.deepEqual(await loggedIn.taste(), profile);
      assert.deepEqual(await loggedIn.recommendations(), [{ ...book, sort: 'popular', genreFilter: '' }]);
      assert.deepEqual(seen, [42, 42]);
    });
    await t.test('passes and validates the recommendation sort', async () => {
      assert.deepEqual(await loggedIn.recommendations(undefined, 'likeCount'), [{ ...book, sort: 'likeCount', genreFilter: '' }]);
      assert.deepEqual(await loggedIn.recommendations(undefined, 'popular', '자연과학'), [{ ...book, sort: 'popular', genreFilter: '자연과학' }]);
      await assert.rejects(loggedIn.recommendations(undefined, 'popular', 'invalid'), error => error.status === 400);
      await assert.rejects(loggedIn.recommendations(undefined, 'unknown'), error => error.status === 400);
    });
    await t.test('recommendation reads retain AbortSignal support', async () => {
      const controller = new AbortController(); controller.abort();
      await assert.rejects(loggedIn.recommendations(controller.signal), error => error.name === 'AbortError');
    });
  } finally {
    global.fetch = nativeFetch;
    await new Promise(resolve => server.close(resolve));
  }
});
