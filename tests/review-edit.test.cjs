// 한줄평 수정·삭제. 실제 DB 없이 DB 대역으로 서비스 규칙과 HTTP 상태 코드를 검증
// 실행: npm run build && node --test tests/review-edit.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { ReviewService } = require('../dist/reviews/Services/ReviewService');
const { ReviewController } = require('../dist/reviews/Controllers/ReviewController');
const { createAuthentication } = require('../dist/Common/Http/Authentication');
const { ForbiddenError } = require('../dist/Common/Http/Errors');

// 작성자 1, 7번 책 20페이지에 쓴 한줄평. 사용자 1은 이 책을 30페이지까지 읽음 (총 100쪽)
function fakeDb({ review = { id: 5, writerId: 1, bookId: 7, page: 20 }, userBook = { currentPage: 30 }, totalPages = 100 } = {}) {
  const writes = [];
  return {
    writes,
    query: async (sql, params) => {
      if (sql.includes('SELECT "WriterId" AS "writerId", "BookId"')) return { rows: review && params[0] === review.id ? [review] : [] };
      if (sql.includes('FROM "UserBooks"')) return { rows: userBook ? [userBook] : [] };
      if (sql.includes('FROM "Books"')) return { rows: [{ id: 7, totalPages }] };
      if (sql.startsWith('INSERT INTO "Reviews"')) {
        writes.push({ sql, params });
        return { rows: [{ id: 6, bookId: params[0], writerId: params[1], page: params[2], content: params[3] }] };
      }
      if (sql.startsWith('UPDATE "Reviews"')) {
        writes.push({ sql, params });
        return { rows: [{ id: params[2], bookId: 7, writerId: params[3], page: params[0], content: params[1], likeCount: 0, empathyCount: 0, myReactions: [] }] };
      }
      if (sql.startsWith('DELETE FROM "Reviews"')) { writes.push({ sql, params }); return { rows: [], rowCount: 1 }; }
      throw new Error('unexpected SQL: ' + sql);
    },
  };
}

test('작성자는 내용과 페이지를 고칠 수 있고, 내용은 앞뒤 공백을 지움', async () => {
  const db = fakeDb();
  const updated = await new ReviewService(db).updateReview(1, 5, { page: 25, content: '  고친 감상 ' });
  assert.equal(updated.page, 25);
  assert.equal(updated.content, '고친 감상');
  assert.deepEqual(db.writes[0].params, [25, '고친 감상', 5, 1]);
  assert.ok(db.writes[0].sql.includes('"WriterId" = $4'));   // 다른 사람 행은 절대 바뀌지 않게 조건에도 작성자 포함
});

test('blocks new private reviews and visibility changes without altering existing private reviews', async () => {
  const db = fakeDb({ review: { id: 5, writerId: 1, bookId: 7, page: 20, isPrivate: true } });
  const service = new ReviewService(db);
  await assert.rejects(service.createReview(1, { bookId: 7, page: 20, content: '기록', isPrivate: true }), /나만 보는 메모/);
  await assert.rejects(service.updateReview(1, 5, { page: 20, content: '기존 기록', isPrivate: false }), /공개 범위/);
  assert.equal(db.writes.length, 0);
  await service.updateReview(1, 5, { page: 20, content: '고친 기존 기록' });
  assert.doesNotMatch(db.writes[0].sql.split('WHERE')[0], /"IsPrivate"/);
});

test('남이 쓴 한줄평은 수정·삭제할 수 없음 (403), DB는 그대로', async () => {
  const db = fakeDb();
  const service = new ReviewService(db);
  await assert.rejects(service.updateReview(2, 5, { page: 20, content: '남의 글 수정' }), ForbiddenError);
  await assert.rejects(service.deleteReview(2, 5), ForbiddenError);
  assert.equal(db.writes.length, 0);
});

test('없는 한줄평이면 수정은 null, 삭제는 false', async () => {
  const service = new ReviewService(fakeDb({ review: null }));
  assert.equal(await service.updateReview(1, 5, { page: 20, content: '내용' }), null);
  assert.equal(await service.deleteReview(1, 5), false);
});

test('수정할 때도 작성과 같은 검증: 빈 내용, 0페이지, 현재 페이지 초과, 총 페이지 초과', async () => {
  const cases = [
    [{ page: 20, content: '   ' }, '한줄평 내용을 입력해주세요.'],
    [{ page: 0, content: '내용' }, '페이지는 1 이상이어야 합니다.'],
    [{ page: 31, content: '내용' }, /현재 페이지\(30\)보다 뒤/],
  ];
  for (const [dto, message] of cases) {
    const db = fakeDb();
    await assert.rejects(new ReviewService(db).updateReview(1, 5, dto), { message });
    assert.equal(db.writes.length, 0);
  }
  const db = fakeDb({ userBook: { currentPage: 500 }, totalPages: 100 });
  await assert.rejects(new ReviewService(db).updateReview(1, 5, { page: 101, content: '내용' }), { message: /총 페이지 수\(100\)/ });
});

test('페이지를 그대로 두면 책장에서 책을 뺀 뒤에도 내용은 고칠 수 있음', async () => {
  const db = fakeDb({ userBook: null });
  const service = new ReviewService(db);
  assert.equal((await service.updateReview(1, 5, { page: 20, content: '내용만 수정' })).content, '내용만 수정');
  await assert.rejects(service.updateReview(1, 5, { page: 10, content: '페이지도 수정' }), { message: /위시리스트에 등록된 책에만/ });
});

test('작성자는 삭제할 수 있음', async () => {
  const db = fakeDb();
  assert.equal(await new ReviewService(db).deleteReview(1, 5), true);
  assert.deepEqual(db.writes[0].params, [5, 1]);
});

test('작성·수정 모두 50자는 저장하고 51자는 거부함', async () => {
  const db = fakeDb();
  const service = new ReviewService(db);
  const content = '📖'.repeat(50);
  const tooLong = content + '책';
  const error = { message: '한줄평은 50자 이내로 입력해주세요.' };
  await assert.rejects(service.createReview(1, { bookId: 7, page: 20, content: tooLong }), error);
  await assert.rejects(service.updateReview(1, 5, { page: 20, content: tooLong }), error);
  assert.equal(db.writes.length, 0);
  assert.equal((await service.createReview(1, { bookId: 7, page: 20, content })).content, content);
  assert.equal((await service.updateReview(1, 5, { page: 20, content })).content, content);
});

test('HTTP: PATCH/DELETE /api/review/:id 상태 코드 (200, 204, 400, 403, 404, 401)', async () => {
  const key = randomBytes(32).toString('hex');
  const { authenticate, authorize } = createAuthentication(key);
  const app = express();
  app.use(express.json()); app.use(authenticate);
  app.use('/api/review', ReviewController(new ReviewService(fakeDb()), authorize));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/review`;
  const as = id => ({ Authorization: `Bearer ${jwt.sign({ sub: String(id) }, key, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' });
  const patch = (path, user, body) => fetch(base + path, { method: 'PATCH', headers: user ? as(user) : {}, body: JSON.stringify(body) });
  const del = (path, user) => fetch(base + path, { method: 'DELETE', headers: user ? as(user) : {} });
  try {
    const ok = await patch('/5', 1, { page: 20, content: '수정' });
    assert.equal(ok.status, 200); assert.equal((await ok.json()).content, '수정');
    assert.equal((await patch('/5', 1, { page: 20, content: '' })).status, 400);
    const forbidden = await patch('/5', 2, { page: 20, content: '수정' });
    assert.equal(forbidden.status, 403); assert.equal((await forbidden.json()).message, '내가 쓴 한줄평만 수정할 수 있습니다.');
    assert.equal((await patch('/99', 1, { page: 20, content: '수정' })).status, 404);
    assert.equal((await patch('/5', null, { page: 20, content: '수정' })).status, 401);
    assert.equal((await del('/5', 2)).status, 403);
    assert.equal((await del('/99', 1)).status, 404);
    assert.equal((await del('/5', null)).status, 401);
    assert.equal((await del('/5', 1)).status, 204);
  } finally {
    server.close();
  }
});
