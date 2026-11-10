// 도서 직접 등록 + 비정상 데이터 검증. 실제 DB·외부 API 없이 DB/도서 서비스 대역으로 검증
// 실행: npm run build && node --test tests/manual-book.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { validateManualBook, normalizeIsbn13 } = require('../dist/books/ManualBookValidator');
const { BookRegistrationService, MANUAL_REGISTRATION_DAILY_LIMIT } = require('../dist/books/Services/BookRegistrationService');
const { BookRegistrationController } = require('../dist/books/Controllers/BookRegistrationController');
const { createAuthentication } = require('../dist/Common/Http/Authentication');
const { ValidationError, TooManyRequestsError, ExternalServiceError } = require('../dist/Common/Http/Errors');

const ISBN = '9788936434120';           // 체크 숫자가 맞는 ISBN13
const valid = { title: '  직접   등록한 책 ', author: '저자', totalPages: 320, isbn13: '978-89-364-3412-0', publisher: null, cover: null, genre: null };

function fieldErrors(dto) {
  try { validateManualBook(dto); } catch (e) { if (e instanceof ValidationError) return e.errors; throw e; }
  return null;
}

test('ISBN13 정규화: 하이픈·공백 허용, 978/979 접두와 체크 숫자 검사', () => {
  assert.equal(normalizeIsbn13('978-89-364-3412-0'), ISBN);
  assert.equal(normalizeIsbn13(' 978 8936434120 '), ISBN);
  assert.equal(normalizeIsbn13('9788936434121'), null, '체크 숫자 틀림');
  assert.equal(normalizeIsbn13('1234567890123'), null, '978/979 아님');
  assert.equal(normalizeIsbn13('89364341'), null, '자릿수 부족');
  assert.equal(normalizeIsbn13('97889364341２0'), null, '전각 숫자');
  assert.equal(normalizeIsbn13("9788936434120' OR '1'='1"), null);
});

test('정상 입력은 공백 정리·NFC 정규화 후 통과', () => {
  const decomposed = '한';  // "한" 자모 분리형
  const result = validateManualBook({ ...valid, author: decomposed, publisher: ' 출판사 ', cover: 'https://img.example.com/a.jpg', genre: '소설' });
  assert.deepEqual(result, {
    title: '직접 등록한 책', author: '한', totalPages: 320, isbn13: ISBN,
    publisher: '출판사', cover: 'https://img.example.com/a.jpg', genre: '소설',
  });
});

test('비정상 데이터는 필드별로 거부', () => {
  const cases = [
    ['빈 제목', { title: '   ' }, 'title'],
    ['HTML/스크립트', { title: '<script>alert(1)</script>' }, 'title'],
    ['img onerror', { author: '<img src=x onerror=alert(1)>' }, 'author'],
    ['줄바꿈(로그 위조)', { title: '책\n[INFO] 관리자 로그인' }, 'title'],
    ['NULL 문자', { title: '책\u0000' }, 'title'],
    ['방향 바꾸는 문자', { title: '책‮txt.exe' }, 'title'],
    ['보이지 않는 문자', { author: '저​자' }, 'author'],
    ['기호만', { title: '!!!---???' }, 'title'],
    ['같은 글자 반복', { title: 'ㅋ'.repeat(30) }, 'title'],
    ['제목 길이 초과', { title: '가'.repeat(201) }, 'title'],
    ['저자 길이 초과', { author: 'a b'.repeat(40) }, 'author'],
    ['페이지 0', { totalPages: 0 }, 'totalPages'],
    ['페이지 음수', { totalPages: -5 }, 'totalPages'],
    ['페이지 과다', { totalPages: 20000 }, 'totalPages'],
    ['페이지 소수', { totalPages: 12.5 }, 'totalPages'],
    ['ISBN 틀림', { isbn13: '9788936434121' }, 'isbn13'],
    ['javascript: 표지', { cover: 'javascript:alert(1)' }, 'cover'],
    ['data: 표지', { cover: 'data:image/svg+xml;base64,PHN2Zz4=' }, 'cover'],
    ['http 표지', { cover: 'http://img.example.com/a.jpg' }, 'cover'],
    ['계정 정보 포함 표지', { cover: 'https://user:pass@img.example.com/a.jpg' }, 'cover'],
    ['없는 장르', { genre: '19금' }, 'genre'],
  ];
  for (const [label, patch, field] of cases) {
    const errors = fieldErrors({ ...valid, ...patch });
    assert.ok(errors?.[field], `${label}: ${field} 오류가 있어야 함 (${JSON.stringify(errors)})`);
  }
  // 여러 필드가 동시에 틀리면 모두 알려줌
  const many = fieldErrors({ ...valid, title: '', author: '<b>', totalPages: 0, isbn13: 'x' });
  assert.deepEqual(Object.keys(many).sort(), ['author', 'isbn13', 'title', 'totalPages']);
});

// --- 서비스 ---------------------------------------------------------------

function fakeDb({ existing = null, registeredToday = 0, insertError = null } = {}) {
  const calls = [];
  let stored = existing;
  return {
    calls,
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('COUNT(*)')) return { rows: [{ count: registeredToday }] };
      if (sql.startsWith('SELECT')) return { rows: stored ? [stored] : [] };
      if (sql.includes('INSERT')) {
        if (insertError) { stored = existing ?? { id: 99, isbn13: params[3], title: '먼저 등록된 책' }; throw insertError; }
        const [title, author, totalPages, isbn13, publisher, cover, a, b, c] = params;
        const genre = sql.includes('"RegisteredBy"') ? a : b;
        stored = { id: 42, title, author, totalPages, isbn13, publisher, cover, genre, description: null, category: null, createdAt: new Date() };
        return { rows: [stored] };
      }
      throw new Error('unexpected sql ' + sql);
    },
  };
}
const noExternal = { lookupByIsbn: async () => null };
const inserts = db => db.calls.filter(c => c.sql.includes('INSERT'));

test('외부에도 DB에도 없는 책: 입력값으로 등록하고 등록자 기록', async () => {
  const db = fakeDb();
  const result = await new BookRegistrationService(db, noExternal).registerBook(7, valid);
  assert.equal(result.source, 'manual');
  assert.equal(result.title, '직접 등록한 책');
  assert.equal(result.isbn13, ISBN);
  const [insert] = inserts(db);
  assert.ok(insert.sql.includes('"RegisteredBy"'));
  assert.equal(insert.params[7], 7, '등록자 = 로그인 사용자');
  assert.ok(insert.sql.includes('$1') && !insert.sql.includes(valid.author), '값은 파라미터로만 전달');
});

test('비정상 입력은 DB·외부 API를 전혀 호출하지 않음', async () => {
  const db = fakeDb();
  let looked = false;
  const service = new BookRegistrationService(db, { lookupByIsbn: async () => { looked = true; return null; } });
  await assert.rejects(service.registerBook(7, { ...valid, title: '<script>' }), ValidationError);
  assert.equal(db.calls.length, 0);
  assert.equal(looked, false);
});

test('이미 DB에 있는 ISBN: 기존 책을 그대로 반환하고 덮어쓰지 않음', async () => {
  const db = fakeDb({ existing: { id: 3, title: '원래 제목', author: '원래 저자', totalPages: 100, isbn13: ISBN } });
  const result = await new BookRegistrationService(db, noExternal).registerBook(7, { ...valid, title: '바꾸려는 제목' });
  assert.equal(result.source, 'existing');
  assert.equal(result.title, '원래 제목');
  assert.equal(inserts(db).length, 0);
  assert.ok(db.calls.every(c => !/UPDATE|DELETE/.test(c.sql)));
});

test('외부 API에 있는 ISBN: 사용자 입력 대신 공식 정보로 등록 (등록자 없음)', async () => {
  const db = fakeDb();
  const official = { title: '공식 제목', author: '공식 저자', publisher: '공식 출판사', totalPages: 250, isbn13: ISBN, cover: '', category: 'KDC 813.7', genre: '소설' };
  const result = await new BookRegistrationService(db, { lookupByIsbn: async () => official }).registerBook(7, { ...valid, title: '가짜 제목' });
  assert.equal(result.source, 'external');
  assert.equal(result.title, '공식 제목');
  const [insert] = inserts(db);
  assert.ok(!insert.sql.includes('"RegisteredBy"'));
  assert.ok(!insert.params.includes('가짜 제목'));
});

test('외부 API 장애 시 확인 못 한 ISBN은 등록하지 않음', async () => {
  const db = fakeDb();
  const down = { lookupByIsbn: async () => { throw new ExternalServiceError('카카오 도서 검색 응답 지연', 504); } };
  await assert.rejects(new BookRegistrationService(db, down).registerBook(7, valid), ExternalServiceError);
  assert.equal(inserts(db).length, 0);
});

test(`하루 ${MANUAL_REGISTRATION_DAILY_LIMIT}권 넘게 직접 등록하면 429`, async () => {
  const db = fakeDb({ registeredToday: MANUAL_REGISTRATION_DAILY_LIMIT });
  const now = new Date('2026-11-10T12:00:00Z');
  await assert.rejects(new BookRegistrationService(db, noExternal, () => now).registerBook(7, valid), TooManyRequestsError);
  assert.equal(inserts(db).length, 0);
  const count = db.calls.find(c => c.sql.includes('COUNT(*)'));
  assert.deepEqual(count.params, [7, new Date('2026-11-09T12:00:00Z')]);
});

test('동시에 같은 ISBN 등록(UNIQUE 위반) 시 먼저 들어간 책 반환', async () => {
  const db = fakeDb({ insertError: Object.assign(new Error('duplicate key'), { code: '23505' }) });
  const result = await new BookRegistrationService(db, noExternal).registerBook(7, valid);
  assert.equal(result.source, 'existing');
  assert.equal(result.bookId, 99);
});

// --- HTTP ---------------------------------------------------------------

test('HTTP: 인증·바인딩·상태 코드', async t => {
  const key = randomBytes(32).toString('hex');
  const { authenticate, authorize } = createAuthentication(key);
  const token = jwt.sign({ sub: '7' }, key, { expiresIn: '1h' });
  const calls = [];
  const service = {
    registerBook: async (userId, dto) => {
      calls.push(userId);
      if (dto.title === 'limit') throw new TooManyRequestsError('한도 초과');
      if (dto.title === 'existing') return { bookId: 3, source: 'existing' };
      return new BookRegistrationService(fakeDb(), noExternal).registerBook(userId, dto);
    },
  };
  const app = express();
  app.use(express.json()); app.use(authenticate);
  app.use('/api/library/books', BookRegistrationController(service, authorize));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/library/books`;
  const post = (body, auth = token, raw) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: raw ?? JSON.stringify(body),
  });
  try {
    await t.test('로그인 없으면 401, 서비스 호출 안 함', async () => {
      assert.equal((await post(valid, null)).status, 401);
      assert.equal(calls.length, 0);
    });
    await t.test('정상 등록 201', async () => {
      const res = await post(valid);
      assert.equal(res.status, 201);
      const body = await res.json();
      assert.equal(body.source, 'manual'); assert.equal(body.isbn13, ISBN);
      assert.equal(calls.at(-1), 7);
    });
    await t.test('이미 있던 책 200', async () => {
      assert.equal((await post({ ...valid, title: 'existing' })).status, 200);
    });
    await t.test('비정상 값 400 + 필드별 errors', async () => {
      const res = await post({ ...valid, title: '<script>alert(1)</script>', totalPages: -1 });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.ok(body.message);
      assert.deepEqual(Object.keys(body.errors).sort(), ['title', 'totalPages']);
    });
    await t.test('타입이 틀린 값(배열·객체·문자 페이지)은 바인딩 단계에서 400', async () => {
      for (const patch of [{ title: ['a'] }, { author: { $ne: '' } }, { totalPages: '300쪽' }, { totalPages: 1e12 }, { cover: 1 }]) {
        const res = await post({ ...valid, ...patch });
        assert.equal(res.status, 400, JSON.stringify(patch));
      }
    });
    await t.test('__proto__ 등 모르는 필드는 무시 (프로토타입 오염 없음)', async () => {
      const res = await post(null, token, `{"title":"책","author":"저자","totalPages":10,"isbn13":"${ISBN}","__proto__":{"polluted":true},"registeredBy":1}`);
      assert.equal(res.status, 201);
      assert.equal({}.polluted, undefined);
    });
    await t.test('하루 한도 초과 429', async () => {
      assert.equal((await post({ ...valid, title: 'limit' })).status, 429);
    });
  } finally {
    server.close();
  }
});
