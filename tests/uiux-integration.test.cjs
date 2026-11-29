const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { PGlite } = require('@electric-sql/pglite');
const { migrations } = require('../dist/Migrations');
const { IntegratePrivateMemos } = require('../dist/Migrations/20261128120000_IntegratePrivateMemos');
const { PrivateBookMemoService } = require('../dist/books/Services/PrivateBookMemoService');
const { PrivateBookMemoController } = require('../dist/books/Controllers/PrivateBookMemoController');
const { ReviewSubmissionController } = require('../dist/reviews/Controllers/ReviewSubmissionController');
const { createAuthentication } = require('../dist/Common/Http/Authentication');

// Real PostgreSQL SQL in an isolated in-memory engine. No team DB or credentials.
async function fixture(t, legacy = false) {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const migration of migrations.filter(m => m.id !== IntegratePrivateMemos.id))
    for (const sql of migration.up) await pg.exec(sql);
  await pg.exec(`INSERT INTO "Users" ("Name", "Email", "EmailVerified", "CreatedAt") VALUES
    ('one','one@example.invalid',true,now()),('two','two@example.invalid',true,now());
    INSERT INTO "Books" ("Title", "Author", "TotalPages", "Isbn13", "CreatedAt") VALUES ('테스트 도서','작가',100,'9780000000019',now());
    INSERT INTO "UserBooks" ("UserId", "BookId", "CurrentPage", "AddedAt") VALUES (1,1,30,now());
    INSERT INTO "PrivateBookMemos" ("UserId", "BookId", "Content", "Page") VALUES (1,1,'기존 main 메모',20);`);
  if (legacy) {
    await pg.exec(`CREATE TABLE "PrivateMemoStates" ("UserId" integer, "BookId" integer, "Version" integer, "Data" jsonb);
      CREATE TABLE "ReviewSubmissions" ("UserId" integer, "RequestId" uuid, "Payload" jsonb, "Result" jsonb, PRIMARY KEY ("UserId", "RequestId"));`);
    await pg.query(`INSERT INTO "PrivateMemoStates" VALUES (1,1,5,$1::jsonb)`, [JSON.stringify({
      memos:[{id:'legacy-uuid',content:'기존 juyoung 메모',page:22}],draft:{id:'legacy-uuid',content:'수정하던 초안',page:23},
    })]);
  }
  for (const sql of IntegratePrivateMemos.up) await pg.exec(sql);
  const db = {
    async query(sql, params) { const result = await pg.query(sql, params); return { rows:result.rows, rowCount: result.affectedRows || result.rows.length }; },
    async connect() { return { query: db.query, release() {} }; },
  };
  return { pg, db, service:new PrivateBookMemoService(db) };
}

test('migrates existing main and juyoung memos and maps the edited draft without deleting source data', async t => {
  const {pg,service}=await fixture(t,true);
  const state=await service.state(1,1);
  assert.equal(state.memos.length,2);assert.equal(state.version,5);
  const migrated=state.memos.find(m=>m.content==='기존 juyoung 메모');
  assert.equal(state.draft.id,migrated.id);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM "PrivateMemoStates"')).rows[0].n,1);
  const saved=await service.change(1,1,{type:'save',version:5,memo:{...state.draft,content:'초안 수정 완료'}});
  assert.equal(saved.memos.length,2);assert.equal(saved.draft,null);
  assert.equal((await service.all(1))[0].memos.find(m=>m.id===migrated.id).content,'초안 수정 완료');
});

test('shares detail/history storage, isolates accounts, validates pages and detects stale draft writes', async t => {
  const {service}=await fixture(t);
  assert.deepEqual(await service.all(2),[]);
  assert.deepEqual((await service.state(2,1)).memos,[]);
  const draft={id:'draft',content:'내 초안',page:25};
  await service.change(1,1,{type:'draft',version:0,memo:draft});
  await assert.rejects(service.change(1,1,{type:'save',version:0,memo:{...draft,id:randomUUID()}}),e=>e.status===409);
  await assert.rejects(service.change(1,1,{type:'save',version:1,memo:{...draft,id:randomUUID(),page:101}}),e=>e.status===400);
  const saved=await service.change(1,1,{type:'save',version:1,memo:{...draft,id:randomUUID()}});
  const id=saved.memos.find(m=>m.content==='내 초안').id;
  assert.equal((await service.all(1))[0].memos.some(m=>m.id===id),true);
  assert.equal(await service.remove(2,1,Number(id)),false);
  assert.equal(await service.remove(1,1,Number(id)),true);
  assert.equal((await service.state(1,1)).memos.some(m=>m.id===id),false);
  assert.equal((await service.state(1,1)).version,3);
  assert.equal((await service.list(1,1))[0].content,'기존 main 메모');
});

test('browser import deduplicates saved memos, preserves an existing server draft and survives shelf removal', async t => {
  const {service,pg}=await fixture(t);
  const memo={id:'legacy-0',content:'브라우저 메모',page:null};
  await service.change(1,1,{type:'draft',version:0,memo:{...memo,id:'draft',content:'서버 초안'}});
  await service.change(1,1,{type:'import',version:1,memos:[memo],draft:{...memo,id:'draft'}});
  const state=await service.change(1,1,{type:'import',version:2,memos:[memo]});
  assert.equal(state.memos.filter(m=>m.content===memo.content).length,1);assert.equal(state.draft.content,'서버 초안');
  await pg.exec('DELETE FROM "UserBooks" WHERE "UserId" = 1');
  assert.equal((await service.all(1))[0].memos.length,2);
  const imported=state.memos.find(m=>m.content===memo.content);
  await service.change(1,1,{type:'save',version:3,memo:{...imported,content:'책장에서 뺀 뒤 수정'}});
  await assert.rejects(service.change(2,1,{type:'save',version:0,memo:{...memo,id:randomUUID()}}),e=>e.status===403);
});

test('HTTP authentication, memo contracts and atomic review/rating retries work against PostgreSQL', async t => {
  const {pg,db,service}=await fixture(t);
  const secret='local-integration-test-only';const {authenticate,authorize}=createAuthentication(secret);
  const app=express();app.use(express.json());app.use(authenticate);
  app.use('/api/memos',PrivateBookMemoController(service,authorize));
  app.use('/api/review-submissions',ReviewSubmissionController(db,authorize));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const request=async(user,url,method='GET',body)=>{
    const response=await fetch(`http://127.0.0.1:${server.address().port}${url}`,{method,headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+jwt.sign({sub:String(user)},secret,{expiresIn:'1h'})}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const text=await response.text();return {status:response.status,body:text?JSON.parse(text):null};
  };
  assert.equal((await request(null,'/api/memos')).status,401);
  assert.equal((await request(1,'/api/memos/1')).body.length,1);
  assert.equal((await request(1,'/api/memos/1/state')).body.version,0);
  assert.equal((await request(2,'/api/memos')).body.length,0);
  const legacyPost=await request(1,'/api/memos/1','POST',{content:'기존 POST 계약도 유지',page:10});
  assert.equal(legacyPost.status,201);assert.equal(typeof legacyPost.body.id,'number');
  assert.equal((await request(1,'/api/memos/1','POST',{content:'a'.repeat(5001),page:10})).status,400);
  assert.equal((await request(2,`/api/memos/1/${legacyPost.body.id}`,'DELETE')).status,404);
  const payload={bookId:1,page:20,content:'통합 감상',halfStars:9,requestId:randomUUID()};
  const first=await request(1,'/api/review-submissions','POST',payload);
  assert.equal(first.status,200);assert.equal(first.body.rating.myRating,4.5);
  assert.deepEqual((await request(1,'/api/review-submissions','POST',payload)).body,first.body);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM "Reviews"')).rows[0].n,1);
  assert.equal((await request(1,'/api/review-submissions','POST',{...payload,content:'변경된 입력'})).status,409);
  await pg.exec('CREATE FUNCTION reject_rating() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION \'test rating failure\'; END $$; CREATE TRIGGER fail_rating BEFORE INSERT OR UPDATE ON "BookRatings" FOR EACH ROW EXECUTE FUNCTION reject_rating();');
  assert.equal((await request(1,'/api/review-submissions','POST',{...payload,requestId:randomUUID(),content:'실패할 감상'})).status,500);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM "Reviews"')).rows[0].n,1);
  assert.equal((await pg.query('SELECT "HalfStars" AS score FROM "BookRatings"')).rows[0].score,9);
  await pg.exec('DROP TRIGGER fail_rating ON "BookRatings"');
  assert.equal((await request(1,'/api/review-submissions','POST',{...payload,requestId:randomUUID(),content:'',page:null,halfStars:8})).status,200);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM "Reviews"')).rows[0].n,1);
});
