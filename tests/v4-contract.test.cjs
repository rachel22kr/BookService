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

test('recommendations rank selected genres by bookshelf and book likes, with an overall fallback', async () => {
  const books = [
    { bookId: 1, genre: '소설', shelfCount: 4, likeCount: 1 },
    { bookId: 2, genre: '에세이', shelfCount: 0, likeCount: 7 },
    { bookId: 3, genre: '철학·심리', shelfCount: 10, likeCount: 2 },
    { bookId: 4, genre: '소설', shelfCount: 0, likeCount: 0 },
  ];
  const genres = new Map([[1, ['소설', '에세이']], [3, ['자연과학']]]);
  const service = new TasteService({
    async query(sql, [userId]) {
      if (sql.includes('FROM "UserPreferredGenres"')) return { rows: (genres.get(userId) ?? []).map(genre => ({ genre })) };
      assert.match(sql, /FROM "BookLikes"/);
      return { rows: [...books] };
    },
  });

  const personalized = await service.getRecommendations(1, 10);
  assert.deepEqual(personalized.map(book => book.bookId), [2, 1, 4]);
  assert.deepEqual(personalized[0].reasons, ["선호 장르 '에세이'", '독자 7명이 좋아요를 누른 책']);
  for (const userId of [2, 3]) {
    const fallback = await service.getRecommendations(userId, 2);
    assert.deepEqual(fallback.map(book => book.bookId), [3, 2]);
    assert.equal(fallback.some(book => book.reasons.some(reason => reason.startsWith('선호 장르'))), false);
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
    getRecommendations: async (id, take) => { seen.push(id); assert.equal(take, 10); return [book]; },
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
      assert.deepEqual(await loggedIn.recommendations(), [book]);
      assert.deepEqual(seen, [42, 42]);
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
