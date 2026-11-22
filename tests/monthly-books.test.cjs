const { test } = require('node:test');
const assert = require('node:assert/strict');
const { previousMonth } = require('../dist/monthly/Services/MonthlyBookService');

test('월간 도서는 한국 시간 기준 지난달', () => {
  assert.equal(previousMonth(new Date('2026-11-23T12:00:00Z')), '2026-10');
  // 1월이면 전년도 12월
  assert.equal(previousMonth(new Date('2027-01-15T00:00:00Z')), '2026-12');
  // UTC로는 10월 31일 16시지만 한국은 이미 11월 1일 → 지난달은 10월
  assert.equal(previousMonth(new Date('2026-10-31T16:00:00Z')), '2026-10');
  // UTC 11월 1일 0시 = 한국 11월 1일 9시
  assert.equal(previousMonth(new Date('2026-11-01T00:00:00Z')), '2026-10');
  assert.equal(previousMonth(new Date('2026-10-31T14:00:00Z')), '2026-09');
});
