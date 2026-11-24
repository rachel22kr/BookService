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

const { BestBookService } = require('../dist/monthly/Services/BestBookService');
const { GenreBrowseService } = require('../dist/books/Services/GenreBrowseService');

test('베스트 순위는 최근 일간 자료를 찾고 서로 겹치지 않는 연간·월간 인기 도서로 스테디셀러를 집계한다', async () => {
  const translated = { isbn13: '9788912345670', title: '한국어 번역본', loanCount: 40 };
  const original = { isbn13: '9780123456780', title: 'Original Edition', loanCount: 30 };
  const browseCalls = [];
  const service = new BestBookService({
    getLatest: async () => ({ month: '2026-12', books: [{ ...translated, rank: 1 }, { ...original, rank: 2 }] }),
  }, {
    rankedBooks: async (start, end, options) => {
      browseCalls.push([start, end, options]);
      if (start === '2027-01-01') return [];
      if (start === '2025-01-01') return [{ ...translated, loanCount: 250 }];
      return [original];
    },
  }, () => new Date('2027-01-01T15:15:00Z'));

  const daily = await service.get('daily');
  assert.equal(daily.period, '2026년 12월 31일 목요일 대출 순위');
  assert.deepEqual(browseCalls.slice(0, 2).map(call => call.slice(0, 2)), [
    ['2027-01-01', '2027-01-01'], ['2026-12-31', '2026-12-31'],
  ]);
  assert.deepEqual((await service.get('domestic')).books, [{ ...translated, rank: 1 }]);
  const steady = await service.get('steady');
  assert.deepEqual(steady.books, [{ ...translated, rank: 1, loanCount: 290 }]);
  assert.match(steady.period, /2025년 연간·2026년 12월 월간/);
  assert.deepEqual(browseCalls.at(-1).slice(0, 2), ['2025-01-01', '2025-12-31']);
  const genre = await service.get('genre', '소설');
  assert.equal(genre.books[0].isbn13, original.isbn13);
  assert.equal(genre.period, '2026년 10월 1일 ~ 2026년 12월 31일 대출 순위');
  assert.deepEqual(browseCalls.at(-1), ['2026-10-01', '2026-12-31', { genre: '소설' }]);
});

test('해외 순위에서는 국내 ISBN을 받은 번역 판본을 제외한다', async () => {
  const nativeFetch = global.fetch;
  const fixture = [
    { bookname: '한국어 번역본', authors: '원저자; 옮긴이', isbn13: '9788912345670', loan_count: '120' },
    { bookname: 'Korean edition', isbn13: '9791112345670', loan_count: '99' },
    { bookname: 'Original Edition', authors: 'Writer', isbn13: '9780123456780', loan_count: '72' },
  ];
  global.fetch = async url => {
    assert.equal(new URL(String(url)).searchParams.get('book_dvsn'), 'oversea');
    return new Response(JSON.stringify({ response: { docs: fixture.map(doc => ({doc})) } }));
  };
  try {
    const browse = new GenreBrowseService({ get: () => 'fixture' });
    const results = await browse.rankedBooks('2026-10-01', '2026-10-31', { foreign: true });
    assert.deepEqual(results.map(book => [book.title, book.loanCount]), [['Original Edition', 72]]);
  } finally {
    global.fetch = nativeFetch;
  }
});
