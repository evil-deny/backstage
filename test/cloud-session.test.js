import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';import {webcrypto} from 'node:crypto';
const script=readFileSync(new URL('../assets/cloud-sync.js',import.meta.url),'utf8');
const ADMIN='fuyuan-admin-api-grant-v2',STAFF='fuyuan-partner-google-grant-v1',LEGACY='fuyuan-google-api-grant-v1';
const storage=()=>{const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};};
const grant=token=>JSON.stringify({token,expires:Date.now()+3600000});
const response=(status,data={})=>({status,ok:status>=200&&status<300,json:async()=>data});
function app({staff=false,session=storage(),local=storage(),fetch=async()=>response(200,{})}={}){const events=[],window={dispatchEvent:e=>events.push(e.type)},context={window,document:{currentScript:{dataset:staff?{staffSession:'true'}:{}}},sessionStorage:session,localStorage:local,crypto:webcrypto,AbortController,URLSearchParams,Event,fetch,setTimeout,clearTimeout,console,btoa};vm.runInNewContext(script,context);return {api:window.FuyuanCloud,events,session,local};}

test('員工端不沿用管理員憑證，登入失敗與到期僅清理員工狀態',async()=>{
 const session=storage(),local=storage();session.setItem(ADMIN,grant('admin'));session.setItem(LEGACY,grant('legacy-admin'));local.setItem(STAFF,JSON.stringify({token:'expired-staff',expires:1}));
 const staff=app({staff:true,session,local,fetch:async(url,options)=>{assert.equal(options.headers.Authorization,undefined);return response(401,{error:'expired'});}});
 await assert.rejects(staff.api.request('/staff/access'),e=>e.status===401);assert(session.getItem(ADMIN));assert(session.getItem(LEGACY));assert.equal(local.getItem(STAFF),null);
});

test('員工登出只撤銷員工憑證，同分頁管理員仍可使用；後台可遷移舊登入',async()=>{
 const session=storage(),local=storage();session.setItem(LEGACY,grant('admin'));local.setItem(STAFF,grant('staff'));const sent=[];
 const staff=app({staff:true,session,local,fetch:async(url,o)=>{sent.push(o.headers.Authorization);return response(200,{});}});await staff.api.signOut();assert.deepEqual(sent,['Bearer staff']);assert.equal(local.getItem(STAFF),null);assert(session.getItem(LEGACY));
 const admin=app({session,local,fetch:async(url,o)=>{assert.equal(o.headers.Authorization,'Bearer admin');return response(200,{ok:true});}});assert.equal((await admin.api.request('/admin/orders')).ok,true);assert(session.getItem(ADMIN));assert.equal(session.getItem(LEGACY),null);
});

test('延遲的舊登入401不清除新登入，讀取只重試一次、寫入不自動重送',async()=>{
 for(const method of ['GET','POST']){const session=storage();session.setItem(ADMIN,grant('old'));let finish,calls=0;const old=new Promise(r=>finish=r),a=app({session,fetch:async(url,o)=>{calls++;if(o.headers.Authorization==='Bearer old')return old;return response(200,{fresh:true});}});
 const pending=a.api.request('/admin/orders',method,method==='POST'?{amount:100}:undefined);session.setItem(ADMIN,grant('new'));finish(response(401,{error:'old'}));
 if(method==='GET')assert.equal((await pending).fresh,true);else await assert.rejects(pending,e=>e.status===409);assert.equal(calls,method==='GET'?2:1);assert.equal(JSON.parse(session.getItem(ADMIN)).token,'new');}
});

test('單一401經伺服器確認仍有效時保留登入，GET最多重試一次',async()=>{
 for(const recovered of [true,false]){const session=storage();session.setItem(ADMIN,grant('admin'));let requests=0,checks=0;const a=app({session,fetch:async url=>{if(url.endsWith('/api/staff')){checks++;return response(200,{admin:true});}requests++;return recovered&&requests===2?response(200,{ok:true}):response(401,{error:'denied'});}});
 if(recovered)assert.equal((await a.api.request('/admin/orders')).ok,true);else await assert.rejects(a.api.request('/admin/orders'),e=>e.status===403);assert.equal(requests,2);assert(checks>=1);assert(session.getItem(ADMIN));}
});

test('確定失效才清除該身分；確認服務失敗與登入流程失敗不清除有效憑證',async()=>{
 for(const mode of ['invalid','unavailable','auth']){const session=storage(),local=storage();session.setItem(ADMIN,grant('admin'));local.setItem(STAFF,grant('staff'));const a=app({session,local,fetch:async url=>url.endsWith('/api/staff')?response(mode==='unavailable'?503:200,{admin:false}):response(401,{error:'failure'})});await assert.rejects(a.api.request(mode==='auth'?'/auth/google':'/admin/orders'),e=>e.status===(mode==='unavailable'?503:401));assert.equal(!!session.getItem(ADMIN),mode!=='invalid');assert(local.getItem(STAFF));}
});

test('網路錯誤不登出，登出等待期間的新登入不被舊登出清除',async()=>{
 const session=storage();session.setItem(ADMIN,grant('old'));const a=app({session,fetch:async()=>{throw Error('offline');}});await assert.rejects(a.api.request('/admin/orders'),/offline/);assert(session.getItem(ADMIN));
 let finish;const delayed=new Promise(r=>finish=r),b=app({session,fetch:()=>delayed}),pending=b.api.signOut();session.setItem(ADMIN,grant('new'));finish(response(200,{}));await pending;assert.equal(JSON.parse(session.getItem(ADMIN)).token,'new');
});

test('登出後才抵達的舊成功回應不能重新顯示受保護資料',async()=>{
 const session=storage();session.setItem(ADMIN,grant('old'));let finish;const delayed=new Promise(r=>finish=r),a=app({session,fetch:()=>delayed}),pending=a.api.request('/admin/orders');session.removeItem(ADMIN);finish(response(200,{private:'old-data'}));await assert.rejects(pending,e=>e.status===409);assert.equal(session.getItem(ADMIN),null);
});

test('登入確認請求延遲期間換新憑證，也不能跳回舊登入畫面',async()=>{
 const session=storage();session.setItem(ADMIN,grant('old'));let finish,checking;const started=new Promise(r=>checking=r),confirmation=new Promise(r=>finish=r),a=app({session,fetch:async(url,o)=>{if(url.endsWith('/api/staff')){checking();return confirmation;}return o.headers.Authorization==='Bearer old'?response(401):response(200,{fresh:true});}});
 const pending=a.api.request('/admin/orders');await started;session.setItem(ADMIN,grant('new'));finish(response(200,{admin:false}));assert.equal((await pending).fresh,true);assert.equal(JSON.parse(session.getItem(ADMIN)).token,'new');
});
test('後台分批載入訂單與帳款，合併所有頁且保留簽名、退貨、刪除人員與資料版本',async()=>{
 const calls=[],a=app({fetch:async url=>{const u=new URL(url),section=u.searchParams.get('section'),cursor=u.searchParams.get('cursor');calls.push(u.pathname);if(u.pathname.endsWith('/orders/page'))return response(200,{rows:[{id:cursor?'older':'newer'}],revision:null,nextCursor:cursor?null:10});const rows=section==='people'?[{key:'deleted',deletedAt:'now'},{key:'purged',purgedAt:'now'}]:section==='bills'?[{id:cursor?'older-bill':'newer-bill',payments:[{signature:{points:[1,2]}}]}]:section==='manualReturns'?[{id:'return',qty:2}]:[{id:'pillar',amountCents:100}];return response(200,{rows,revision:8,nextCursor:section==='bills'&&!cursor?20:null});}});
 assert.deepEqual(Array.from(await a.api.pagedOrders(),o=>o.id),['newer','older']);const b=await a.api.pagedBilling();assert.equal(b.revision,8);assert.equal(b.bills.length,2);assert.equal(b.bills[1].payments[0].signature.points[1],2);assert.equal(b.manualReturns[0].qty,2);assert.equal(b.deletedPeople[0].key,'deleted');assert.equal(b.removedPersonKeys[0],'purged');assert.equal(b.pillarRecords[0].amountCents,100);assert(!calls.includes('/api/admin/orders'));assert(!calls.includes('/api/admin/billing'));
});
test('分頁版本變動會重新讀取，持續變動或重複游標不能顯示不完整資料',async()=>{
 const session=storage();session.setItem(ADMIN,grant('keep'));let calls=0;const a=app({session,fetch:async()=>response(200,{rows:[],revision:++calls,nextCursor:null})});await assert.rejects(a.api.pagedBilling(),e=>e.status===409);assert(session.getItem(ADMIN));const b=app({fetch:async()=>response(200,{rows:[],revision:null,nextCursor:10})});await assert.rejects(b.api.pagedOrders(),/重複/);
});
