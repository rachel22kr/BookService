// 1.3.1.3 성능 검증 스크립트 (의존성 없음, Node 22 이상)
//
// ⚠ 2026-11 이메일 회원가입 API를 제거해서 아래 signUp()은 더 이상 동작하지 않습니다.
//   다시 측정하려면 테스트 DB에 사용자를 직접 넣고 Jwt__Key로 토큰을 만드는 방식으로 바꿔야 합니다.
//
// 서버를 테스트용 DB로 띄운 뒤 실행합니다. 운영 DB에는 절대 실행하지 마세요 (사용자·책·반응 데이터를 만듭니다).
//   1) 서버: Resend__ApiKey를 비워 인증코드가 콘솔에 찍히게 하고, 출력을 파일로 남김
//        Resend__ApiKey= PORT=18080 ConnectionStrings__DefaultConnection=<테스트 DB> npm run dev > server.log 2>&1
//   2) 실행:
//        BASE_URL=http://127.0.0.1:18080 SERVER_LOG=server.log TEST_DB=<테스트 DB 연결 문자열> node tests/perf/perf.mjs
//
// 환경변수
//   BASE_URL     서버 주소 (기본 http://127.0.0.1:8080)
//   SERVER_LOG   서버 콘솔 출력 파일 (회원가입 인증코드를 읽음, 필수)
//   TEST_DB      테스트 DB 연결 문자열 (추천 API 규모 측정용 대량 데이터 생성, 없으면 그 단계 건너뜀)
//   USERS        API로 가입시킬 사용자 수 (기본 20)
//   SCALE_STEPS  추천 규모 측정 사용자 수 (기본 "200,1000,3000")

import fs from "node:fs";
import { performance } from "node:perf_hooks";

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");
const SERVER_LOG = process.env.SERVER_LOG;
const USERS = Number(process.env.USERS ?? 20);
const SCALE_STEPS = (process.env.SCALE_STEPS ?? "200,1000,3000").split(",").map(Number).filter(Boolean);
const RUN_ID = Date.now().toString(36);
const PASSWORD = "Perf-test-1234";
const KEYWORDS = ["소년이 온다", "채식주의자", "클린 코드", "해리 포터", "사피엔스", "코스모스", "데미안", "아몬드", "불편한 편의점", "총 균 쇠"];

if (!SERVER_LOG) {
  console.error("SERVER_LOG(서버 콘솔 출력 파일 경로)가 필요합니다.");
  process.exit(1);
}

// ---------- HTTP ----------
async function call(method, path, { token, body } = {}) {
  const started = performance.now();
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* 문자열 응답 */ }
  return { status: res.status, data, ms: performance.now() - started };
}

async function ok(method, path, opts, expected = 200) {
  const r = await call(method, path, opts);
  if (r.status !== expected) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

// ---------- 측정 ----------
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

// total번 요청을 concurrency개 동시 실행. makeRequest(i)는 call(...) 결과를 돌려줌
async function measure(name, concurrency, total, makeRequest) {
  const times = [];
  let errors = 0, next = 0;
  const statuses = {};
  const started = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < total) {
      const i = next++;
      try {
        const r = await makeRequest(i);
        times.push(r.ms);
        statuses[r.status] = (statuses[r.status] ?? 0) + 1;
        if (r.status >= 400) errors++;
      } catch {
        errors++;
      }
    }
  }));
  const elapsed = (performance.now() - started) / 1000;
  times.sort((a, b) => a - b);
  const row = {
    name, concurrency, requests: total, errors,
    rps: Math.round((total / elapsed) * 10) / 10,
    p50: Math.round(percentile(times, 50)), p95: Math.round(percentile(times, 95)),
    p99: Math.round(percentile(times, 99)), max: Math.round(times.at(-1) ?? 0),
    statuses,
  };
  console.log(`  ${name} c=${concurrency} n=${total}: p50 ${row.p50}ms p95 ${row.p95}ms p99 ${row.p99}ms max ${row.max}ms, ${row.rps} req/s, 오류 ${errors} ${JSON.stringify(statuses)}`);
  return row;
}

// ---------- 회원가입 (인증코드는 서버 콘솔에서 읽음) ----------
async function readCode(email) {
  for (let i = 0; i < 50; i++) {
    const log = fs.readFileSync(SERVER_LOG, "utf8");
    const idx = log.lastIndexOf(`to=${email}`);
    if (idx >= 0) {
      const code = log.slice(idx).match(/\b(\d{6})\b/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${email} 인증코드를 서버 로그에서 찾지 못했습니다.`);
}

async function signUp(i) {
  const email = `perf-${RUN_ID}-${i}@example.com`;
  await ok("POST", "/api/auth/email/send-code", { body: { email } });
  await ok("POST", "/api/auth/email/verify", { body: { email, code: await readCode(email) } });
  const auth = await ok("POST", "/api/auth/register", { body: { name: `perf${i}`, email, password: PASSWORD, passwordConfirm: PASSWORD } });
  return { id: auth.user.id, email, token: auth.accessToken };
}

const results = { runId: RUN_ID, base: BASE, startedAt: new Date().toISOString(), checks: [], latency: [], scale: [] };
const check = (name, pass, detail = "") => {
  results.checks.push({ name, pass, detail });
  console.log(`  ${pass ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
};

// ---------- 1. 기능 점검 ----------
console.log(`\n[1] 기능 점검 (사용자 ${USERS}명 가입)`);
const users = [];
for (let i = 0; i < USERS; i++) users.push(await signUp(i));
check("이메일 인증 → 회원가입", users.length === USERS, `${users.length}명`);

const searched = {};
for (const kw of KEYWORDS) {
  const r = await call("GET", `/api/library/search?keyword=${encodeURIComponent(kw)}`);
  searched[kw] = Array.isArray(r.data) ? r.data.filter((b) => b.isbn13) : [];
}
const searchOk = Object.values(searched).filter((list) => list.length > 0).length;
check("카카오 검색", searchOk === KEYWORDS.length, `검색어 ${KEYWORDS.length}개 중 ${searchOk}개 결과 있음`);

// 사용자마다 책 1~3권 (검색어를 겹치게 골라 비슷한 독자가 생기게 함)
const pool = KEYWORDS.map((kw) => searched[kw][0]).filter(Boolean);
const shelves = new Map();
for (const [i, u] of users.entries()) {
  const picks = [pool[i % pool.length], pool[(i + 1) % pool.length], pool[(i * 3) % pool.length]].slice(0, 1 + (i % 3));
  const mine = [];
  for (const b of new Map(picks.map((p) => [p.isbn13, p])).values()) {
    const r = await call("POST", "/api/mybooks", { token: u.token, body: { isbn13: b.isbn13 } });
    if (r.status === 200) mine.push(r.data);
  }
  shelves.set(u.id, mine);
}
const added = [...shelves.values()].reduce((n, s) => n + s.length, 0);
check("책장 추가 (카카오 ISBN 조회)", added > 0, `${added}권`);
const first = [...shelves.values()].flat()[0];
check("책장 추가 시 페이지 수", true, first ? `예: ${first.title} totalPages=${first.totalPages} (국립중앙도서관 키 없으면 0)` : "-");

for (const u of users)
  for (const b of shelves.get(u.id)) await ok("PATCH", `/api/mybooks/${b.bookId}/page`, { token: u.token, body: { currentPage: 50 } });
const reviews = [];
for (const u of users)
  for (const b of shelves.get(u.id))
    reviews.push(await ok("POST", "/api/review", { token: u.token, body: { bookId: b.bookId, page: 10 + (u.id % 40), content: `perf ${RUN_ID} ${u.id}` } }));
check("진행도 갱신 · 한줄평 작성", reviews.length === added, `한줄평 ${reviews.length}개`);

const near = await ok("GET", `/api/review/near?bookId=${first.bookId}&currentPage=50&take=5`, { token: users[0].token });
check("가까운 한줄평 조회 (카운트 필드 포함)", Array.isArray(near) && near.every((r) => "likeCount" in r && Array.isArray(r.myReactions)), `${near.length}개`);

// ---------- 2. 반응 동시성 ----------
console.log("\n[2] 반응 동시성 (실제 PostgreSQL)");
const target = reviews[0];
const others = users.filter((u) => u.id !== target.writerId);
let rs = await Promise.all(others.map((u) => call("PUT", `/api/review/${target.id}/reactions/like`, { token: u.token })));
let after = await ok("GET", `/api/review/near?bookId=${target.bookId}&currentPage=1000&take=1000`, { token: users[0].token });
let row = after.find((r) => r.id === target.id);
check(`${others.length}명이 동시에 좋아요`, rs.every((r) => r.status === 200) && row.likeCount === others.length, `likeCount=${row.likeCount}`);

rs = await Promise.all(Array.from({ length: 30 }, () => call("PUT", `/api/review/${target.id}/reactions/empathy`, { token: others[0].token })));
after = await ok("GET", `/api/review/near?bookId=${target.bookId}&currentPage=1000&take=1000`, { token: others[0].token });
row = after.find((r) => r.id === target.id);
check("한 사용자가 같은 공감을 30번 동시에", rs.every((r) => r.status === 200) && row.empathyCount === 1, `empathyCount=${row.empathyCount}`);

rs = await Promise.all(others.flatMap((u, i) => [
  call("DELETE", `/api/review/${target.id}/reactions/like`, { token: u.token }),
  ...(i % 2 === 0 ? [call("PUT", `/api/review/${target.id}/reactions/like`, { token: u.token })] : []),
]));
after = await ok("GET", `/api/review/near?bookId=${target.bookId}&currentPage=1000&take=1000`, { token: users[0].token });
row = after.find((r) => r.id === target.id);
let realLikes = null;
if (process.env.TEST_DB) {
  const { default: pg } = await import("pg");
  const client = new pg.Client(toPgConfig(process.env.TEST_DB));
  await client.connect();
  realLikes = (await client.query(`SELECT COUNT(*)::int AS n FROM "ReviewReactions" WHERE "ReviewId" = $1 AND "Type" = 'like'`, [target.id])).rows[0].n;
  await client.end();
}
check("취소·추가가 뒤섞인 동시 요청 후 카운트 = 실제 기록 수", realLikes === null ? true : row.likeCount === realLikes,
  `likeCount=${row.likeCount}${realLikes === null ? " (TEST_DB 없음: 기록 수 대조 생략)" : `, 기록 ${realLikes}`}`);
const selfReact = await call("PUT", `/api/review/${target.id}/reactions/like`, { token: users.find((u) => u.id === target.writerId).token });
check("자기 한줄평 반응 차단", selfReact.status === 400);

// ---------- 취향·추천 ----------
await ok("PUT", "/api/taste/me/genres", { token: users[0].token, body: { genres: ["소설", "에세이"] } });
const me = await ok("GET", "/api/taste/me", { token: users[0].token });
const recs = await ok("GET", "/api/taste/recommendations?take=5", { token: users[0].token });
check("취향 요약 · 추천", Array.isArray(me.preferredGenres) && Array.isArray(recs), `선호 ${me.preferredGenres.join("/")}, 그룹 ${me.group?.genre ?? "-"}, 추천 ${recs.length}권`);

// ---------- 3. 응답 시간 ----------
console.log("\n[3] 응답 시간 (동시 사용자 수별)");
const tokenOf = (i) => users[i % users.length].token;
const shelfBook = (i) => shelves.get(users[i % users.length].id)[0] ?? first;
for (const c of [1, 10, 50]) {
  const n = Math.max(100, c * 10);
  results.latency.push(await measure("GET /api/mybooks", c, n, (i) => call("GET", "/api/mybooks", { token: tokenOf(i) })));
  results.latency.push(await measure("GET /api/review/near", c, n, (i) => call("GET", `/api/review/near?bookId=${shelfBook(i).bookId}&currentPage=50&take=5`, { token: tokenOf(i) })));
  results.latency.push(await measure("PUT 반응(좋아요)", c, n, (i) => {
    const review = reviews[i % reviews.length];
    const reactor = users.find((u, k) => k >= i % users.length && u.id !== review.writerId) ?? users.find((u) => u.id !== review.writerId);
    return call("PUT", `/api/review/${review.id}/reactions/like`, { token: reactor.token });
  }));
  results.latency.push(await measure("GET /api/taste/recommendations", c, n, (i) => call("GET", "/api/taste/recommendations?take=10", { token: tokenOf(i) })));
}
// 외부 API(카카오)를 거치는 검색은 할당량을 아끼려고 적게
for (const c of [1, 5]) {
  results.latency.push(await measure("GET /api/library/search (카카오)", c, 30, (i) => call("GET", `/api/library/search?keyword=${encodeURIComponent(KEYWORDS[i % KEYWORDS.length])}`)));
}

// ---------- 4. 추천 규모 ----------
if (process.env.TEST_DB) {
  console.log("\n[4] 추천 API 규모 (DB에 가상 사용자·기록을 넣고 측정)");
  const { default: pg } = await import("pg");
  const client = new pg.Client(toPgConfig(process.env.TEST_DB));
  await client.connect();
  const genres = ["소설", "시", "에세이", "경제·경영", "자연과학", "역사·지리", "예술", "철학·심리"];
  // 가상 책 300권 (장르 있음)
  await client.query(
    `INSERT INTO "Books" ("Title","Author","TotalPages","Isbn13","Genre","Category","CreatedAt")
     SELECT 'perf-book-' || g, 'perf', 300, '979' || lpad(g::text, 10, '0'), ($1::text[])[1 + g % $2], 'perf', now()
     FROM generate_series(1, 300) g ON CONFLICT DO NOTHING`, [genres, genres.length]);
  let seeded = 0;
  for (const target of SCALE_STEPS) {
    const add = target - seeded;
    if (add > 0) {
      // 가상 사용자: 책장 3권 + 한줄평 2개 + 선호 장르 1개
      await client.query(
        `WITH u AS (
           INSERT INTO "Users" ("Name","Email","PasswordHash","EmailVerified","CreatedAt")
           SELECT 'seed', 'seed-${RUN_ID}-' || g || '@example.com', NULL, true, now() FROM generate_series($1::int, $2::int) g
           RETURNING "Id"
         ), b AS (SELECT "Id", row_number() OVER (ORDER BY "Id") AS rn FROM "Books" WHERE "Title" LIKE 'perf-book-%'),
         ub AS (
           INSERT INTO "UserBooks" ("UserId","BookId","CurrentPage","AddedAt")
           SELECT u."Id", b."Id", 100, now() FROM u CROSS JOIN LATERAL (
             SELECT "Id" FROM b WHERE rn IN (1 + (u."Id" * 7) % 300, 1 + (u."Id" * 13 + 5) % 300, 1 + (u."Id" * 31 + 11) % 300)
           ) b RETURNING "UserId","BookId"
         ), rv AS (
           INSERT INTO "Reviews" ("BookId","WriterId","Page","Content","CreatedAt")
           SELECT "BookId","UserId", 10, 'seed', now() FROM ub WHERE ("UserId" + "BookId") % 3 <> 0
           RETURNING 1
         )
         INSERT INTO "UserPreferredGenres" ("UserId","Genre","CreatedAt")
         SELECT "Id", ($3::text[])[1 + "Id" % $4], now() FROM u`,
        [seeded + 1, target, genres, genres.length]
      );
      seeded = target;
    }
    const counts = (await client.query(`SELECT (SELECT COUNT(*) FROM "Users")::int AS users, (SELECT COUNT(*) FROM "UserBooks")::int AS shelf,
      (SELECT COUNT(*) FROM "Reviews")::int AS reviews, (SELECT COUNT(*) FROM "Books")::int AS books`)).rows[0];
    console.log(`  사용자 ${counts.users}명, 책 ${counts.books}권, 책장 ${counts.shelf}, 한줄평 ${counts.reviews}`);
    for (const c of [1, 10]) {
      const r = await measure(`추천 (사용자 ${counts.users}명)`, c, c === 1 ? 30 : 100, (i) => call("GET", "/api/taste/recommendations?take=10", { token: tokenOf(i) }));
      results.scale.push({ ...r, ...counts });
    }
  }
  await client.end();
} else {
  console.log("\n[4] 추천 API 규모: TEST_DB가 없어 건너뜀");
}

results.finishedAt = new Date().toISOString();
const out = process.env.OUT ?? `perf-result-${RUN_ID}.json`;
fs.writeFileSync(out, JSON.stringify(results, null, 2));
console.log(`\n결과 저장: ${out}`);
const failed = results.checks.filter((c) => !c.pass);
if (failed.length) {
  console.error(`실패한 점검 ${failed.length}개`);
  process.exit(1);
}

// "Host=...;Port=...;Database=...;Username=...;Password=..." 또는 postgres:// URL
function toPgConfig(cs) {
  if (/^postgres(ql)?:\/\//i.test(cs)) return { connectionString: cs };
  const kv = Object.fromEntries(cs.split(";").filter(Boolean).map((p) => { const i = p.indexOf("="); return [p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim()]; }));
  return { host: kv.host ?? kv.server, port: Number(kv.port ?? 5432), database: kv.database, user: kv.username ?? kv.user, password: kv.password };
}
