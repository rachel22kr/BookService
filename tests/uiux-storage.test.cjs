const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createAuthentication } = require('../dist/Common/Http/Authentication');
const { PrivateMemoController, validateMemo } = require('../dist/books/Controllers/PrivateMemoController');
const { ReviewSubmissionController } = require('../dist/reviews/Controllers/ReviewSubmissionController');

// Transactional storage double: exercise production HTTP/authentication/services,
// rollback and receipt semantics without touching the team's PostgreSQL database.
function database() {
  let state = { memos: {}, receipts: {}, reviews: [], ratings: {} };
  let snapshot;
  const db = {
    failRating: false,
    get state() { return state; },
    async connect() { return { query: db.query.bind(db), release() {} }; },
    async query(sql, p = []) {
      sql = sql.trim();
      const rows = x => ({ rows: x, rowCount: x.length });
      if (sql === 'BEGIN') { snapshot = structuredClone(state); return rows([]); }
      if (sql === 'ROLLBACK') { state = snapshot; return rows([]); }
      if (sql === 'COMMIT') return rows([]);
      if (sql.startsWith('SELECT "Id" FROM "Users"')) return rows([{Id:p[0]}]);
      if (sql.includes('SELECT "Payload"')) return rows(state.receipts[p.join(':')] ? [state.receipts[p.join(':')]] : []);
      if (sql.startsWith('INSERT INTO "ReviewSubmissions"')) { state.receipts[p.slice(0,2).join(':')] = {payload:JSON.parse(p[2]),result:JSON.parse(p[3])}; return rows([]); }
      if (sql.startsWith('INSERT INTO "PrivateMemoStates"')) { state.memos[p.join(':')] ??= {version:0,data:{memos:[],draft:null}}; return rows([]); }
      if (sql.includes('FROM "PrivateMemoStates"')) { const m=state.memos[p.join(':')]; return rows(m ? [structuredClone(m)] : []); }
      if (sql.startsWith('UPDATE "PrivateMemoStates"')) { const m=state.memos[p.slice(0,2).join(':')]; m.data=JSON.parse(p[2]); m.version++; return rows([]); }
      if (sql.includes('FROM "Books"')) return rows([{ pages:100, totalPages:100 }]);
      if (sql.includes('FROM "UserBooks"') && !sql.startsWith('INSERT')) return rows([{ id:1, currentPage:30 }]);
      if (sql.startsWith('INSERT INTO "Reviews"')) { const r={id:state.reviews.length+1,bookId:p[0],writerId:p[1],page:p[2],content:p[3]};state.reviews.push(r);return rows([r]); }
      if (sql.startsWith('INSERT INTO "BookRatings"')) {
        if (db.failRating) throw Error('simulated database failure');
        state.ratings[p.slice(0,2).join(':')]=p[2]/2;return rows([{HalfStars:p[2]}]);
      }
      if (sql.includes('FROM "BookRatings"')) {
        const myRating=state.ratings[p.join(':')] ?? null;return rows([{averageRating:myRating,myRating}]);
      }
      throw Error('Unexpected SQL: '+sql);
    },
  };
  return db;
}

async function server(t, db) {
  const secret = 'uiux-test-secret';
  const {authenticate,authorize} = createAuthentication(secret);
  const app=express(); app.use(express.json()); app.use(authenticate);
  app.use('/memos',PrivateMemoController(db,authorize));
  app.use('/submissions',ReviewSubmissionController(db,authorize));
  const listener=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>listener.once('listening',resolve));
  t.after(()=>new Promise(resolve=>listener.close(resolve)));
  return async (user,path,body) => {
    const response=await fetch(`http://127.0.0.1:${listener.address().port}${path}`, {
      method:body ? (path.startsWith('/memos')?'PUT':'POST'):'GET',
      headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+jwt.sign({sub:String(user)},secret,{expiresIn:'1h'})}:{})},
      ...(body?{body:JSON.stringify(body)}:{}),
    });
    const text = await response.text();
    return {status:response.status,body:text ? JSON.parse(text) : null};
  };
}

test('memo input rejects empty text, oversized content and invalid pages', () => {
  for (const memo of [{id:'a',content:' ',page:null},{id:'a',content:'a'.repeat(5001),page:null},
    {id:'a',content:'a',page:101},{id:'a',content:'a',page:0},{id:'a',content:'a',page:1.5}])
    assert.throws(()=>validateMemo(memo,100));
  assert.equal(validateMemo({id:'a',content:'',page:null},0,true).content,'');
});

test('memo drafts persist by account, reject stale writes, and never expose another account', async t => {
  const db=database(),request=await server(t,db);
  assert.equal((await request(null,'/memos/7')).status,401);
  const draft={id:'draft',content:'비공개 초안',page:42};
  assert.equal((await request(1,'/memos/7',{version:0,type:'draft',memo:draft,userId:2})).status,200);
  assert.equal((await request(1,'/memos/7')).body.draft.content,'비공개 초안');
  assert.deepEqual((await request(2,'/memos/7')).body,{version:0,memos:[],draft:null});
  assert.equal((await request(1,'/memos/7',{version:0,type:'save',memo:{...draft,id:'saved'}})).status,409);
  const saved=await request(1,'/memos/7',{version:1,type:'save',memo:{...draft,id:'saved'}});
  assert.equal(saved.body.draft,null); assert.equal(saved.body.memos.length,1);
  await request(2,'/memos/7',{version:0,type:'delete',id:'saved'});
  assert.equal((await request(1,'/memos/7')).body.memos.length,1);
  const invalid=await request(1,'/memos/7',{version:2,type:'save',memo:{...draft,id:'invalid',page:101}});
  assert.equal(invalid.status,400);assert.equal((await request(1,'/memos/7')).body.version,2);
});

test('legacy memo imports are idempotent and retain an existing server draft', async t => {
  const request=await server(t,database());
  const draft={id:'draft',content:'서버 초안',page:null}, memo={id:'legacy-1',content:'이전 메모',page:null};
  await request(1,'/memos/7',{version:0,type:'draft',memo:draft});
  await request(1,'/memos/7',{version:1,type:'import',memos:[memo],draft:{...draft,content:'이전 초안'}});
  const result=await request(1,'/memos/7',{version:2,type:'import',memos:[memo]});
  assert.equal(result.body.memos.length,1);assert.equal(result.body.draft.content,'서버 초안');
});

test('combined review and rating roll back on failure, replay safely, and retain book-level ratings', async t => {
  const db=database(),request=await server(t,db);
  const submission={requestId:randomUUID(),bookId:7,page:20,content:'공개 감상',halfStars:9};
  db.failRating=true;
  assert.equal((await request(1,'/submissions',submission)).status,500);
  assert.equal(db.state.reviews.length,0);assert.deepEqual(db.state.ratings,{});
  db.failRating=false;
  const first=await request(1,'/submissions',submission);
  assert.equal(first.status,200);assert.equal(first.body.rating.myRating,4.5);
  assert.deepEqual((await request(1,'/submissions',submission)).body,first.body);
  assert.equal(db.state.reviews.length,1);
  assert.equal((await request(1,'/submissions',{...submission,content:'changed'})).status,409);
  await request(1,'/submissions',{...submission,requestId:randomUUID(),content:'다른 페이지 감상',halfStars:null});
  assert.equal(db.state.reviews.length,2);assert.equal(db.state.ratings['7:1'],4.5);
  await request(1,'/submissions',{...submission,requestId:randomUUID(),content:'',page:null,halfStars:8});
  assert.equal(db.state.reviews.length,2);assert.equal(db.state.ratings['7:1'],4);
  assert.equal((await request(null,'/submissions',submission)).status,401);
  assert.equal((await request(1,'/submissions',{...submission,requestId:randomUUID(),page:31})).status,400);
});
