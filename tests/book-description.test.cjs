const { test } = require('node:test');
const assert = require('node:assert/strict');
const { trimDescription } = require('../dist/books/Services/BookService');

test('카카오 책 소개는 마지막으로 끝난 문장까지만', () => {
  assert.equal(trimDescription('첫 문장이다. 두 번째 문장도 꽤 길게 이어진다. 세 번째는 중간에 잘'), '첫 문장이다. 두 번째 문장도 꽤 길게 이어진다.');
  // 이미 문장이 끝나 있으면 그대로
  assert.equal(trimDescription('  완결된   소개입니다. '), '완결된 소개입니다.');
  // 끝난 문장이 앞쪽에만 있으면 잘린 곳에 … 표시
  assert.equal(trimDescription('짧다. 그리고 아주 길게 이어지는 설명이 문장 끝 없이 계속 계속 계속 이어지다가 잘'), '짧다. 그리고 아주 길게 이어지는 설명이 문장 끝 없이 계속 계속 계속 이어지다가 잘…');
  // 소수점은 문장 끝이 아님
  assert.equal(trimDescription('버전 2.5를 소개한다. 이 책은 중간에서 잘'), '버전 2.5를 소개한다.');
  assert.equal(trimDescription(''), '');
  assert.equal(trimDescription(undefined), '');
});
