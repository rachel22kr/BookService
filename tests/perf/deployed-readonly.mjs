// 배포 서버용 소량 GET 검사. 계정·책·리뷰를 생성하지 않는다.
// BASE_URL=https://your-service.onrender.com node tests/perf/deployed-readonly.mjs
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';

const base = new URL(process.env.BASE_URL).origin;
const results = { base, measuredAt: new Date().toISOString(), checks: [], latency: [] };
async function get(path) {
  const start = performance.now();
  const response = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(60000) });
  const body = await response.text();
  let data;
  try { data = JSON.parse(body); } catch { data = body; }
  return { status: response.status, ms: performance.now() - start, data, location: response.headers.get('location') };
}
function check(name, pass, detail) {
  results.checks.push({ name, pass, detail });
}
for (const [path, expected] of [['/', 200], ['/swagger/v1/swagger.json', 200], ['/api/mybooks', 401], ['/api/taste/me', 401], ['/api/library/search?keyword=', 400], ['/api/library/', 200]]) {
  const r = await get(path);
  check(path, r.status === expected, { status: r.status, expected });
  if (path === '/' && r.status === 200) {
    const assets = [...r.data.matchAll(/(?:src|href)="(\/react-assets\/[^\"]+)"/g)].map(m => m[1]);
    check('HTML assets present', assets.length >= 2, { count: assets.length });
    for (const asset of assets) {
      const a = await get(asset);
      check(asset, a.status === 200 && typeof a.data === 'string' && !a.data.trimStart().startsWith('<!doctype'), { status: a.status });
    }
  }
}
const keywords = ['소년이 온다', '채식주의자', '해리 포터'];
for (const concurrency of [1, 5]) {
  const samples = [];
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < 15) {
      const i = next++;
      const r = await get('/api/library/search?keyword=' + encodeURIComponent(keywords[i % keywords.length]));
      samples.push({ ms: r.ms, pass: r.status === 200 && Array.isArray(r.data) && r.data.length > 0, status: r.status });
    }
  }));
  const times = samples.map(r => r.ms).sort((a,b) => a-b);
  const percentile = p => Math.round(times[Math.ceil(times.length * p) - 1]);
  results.latency.push({ name: 'Kakao search', concurrency, requests: samples.length, errors: samples.filter(r => !r.pass).length, p50: percentile(.5), p95: percentile(.95), max: Math.round(times.at(-1)) });
}
for (const isbn of ['9788936434120', '9788936433598']) {
  const r = await get('/api/library/lookup?isbn=' + isbn);
  check('ISBN lookup ' + isbn, r.status === 200, { status: r.status, totalPages: r.data?.totalPages, genre: r.data?.genre, ms: Math.round(r.ms) });
}
const oauth = await get('/api/auth/oauth/google/start?redirect_uri=' + encodeURIComponent(base + '/') + '&state=deployment-check');
let target;
try { target = new URL(oauth.location); } catch { /* 실패 응답은 아래에서 기록 */ }
const expectedRedirect = base + '/api/auth/oauth/google/callback';
check('Google OAuth start (login not completed)', oauth.status === 302 && target?.hostname === 'accounts.google.com' && target.searchParams.get('redirect_uri') === expectedRedirect, { status: oauth.status, authorizationHost: target?.hostname, redirectUri: target?.searchParams.get('redirect_uri'), expectedRedirect });
const file = process.env.RESULT_FILE ?? 'perf-result-deployed-readonly.json';
fs.writeFileSync(file, JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
if (results.checks.some(c => !c.pass) || results.latency.some(r => r.errors)) process.exitCode = 1;
