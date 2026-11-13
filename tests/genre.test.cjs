// 국립중앙도서관 서지정보 → 장르·쪽수 변환 (실제 응답 형태 기준)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { genreFromKdc, parsePageCount, seojiClassCode } = require('../dist/books/Genre');

const genreOf = (doc) => genreFromKdc(seojiClassCode(doc)?.code);

test('KDC가 있으면 KDC 우선', () => {
  assert.deepEqual(seojiClassCode({ KDC: '813.7', EA_ADD_CODE: '03320', SUBJECT: '3' }), { code: '813.7', source: 'KDC' });
  assert.equal(genreOf({ KDC: '813.7' }), '소설');
});

test('KDC가 비면 부가기호 뒤 3자리 (실제 응답: 소년이 온다, 돈의 속성)', () => {
  assert.deepEqual(seojiClassCode({ KDC: '', EA_ADD_CODE: '03810', SUBJECT: '8' }), { code: '810', source: '부가기호' });
  assert.equal(genreOf({ KDC: '', EA_ADD_CODE: '03810', SUBJECT: '8' }), '문학');
  assert.equal(genreOf({ KDC: '', EA_ADD_CODE: '03320', SUBJECT: '3' }), '경제·경영');
  assert.equal(genreOf({ EA_ADD_CODE: '13180' }), '철학·심리');
});

test('부가기호도 없으면 SUBJECT 대분류', () => {
  assert.equal(genreOf({ KDC: '', EA_ADD_CODE: '', SUBJECT: '9' }), '역사·지리');
  assert.equal(genreOf({ EA_ADD_CODE: '0381', SUBJECT: '4' }), '자연과학'); // 4자리 부가기호는 무시
});

test('모두 비면 장르 없음', () => {
  assert.equal(seojiClassCode({ KDC: '', EA_ADD_CODE: '', SUBJECT: '' }), null);
  assert.equal(genreOf({}), null);
});

test('쪽수 문자열', () => {
  assert.equal(parsePageCount('283 p.'), 283);
  assert.equal(parsePageCount(''), 0);
  assert.equal(parsePageCount(undefined), 0);
});
