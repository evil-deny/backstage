import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,mkdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {snapshotDatabase,snapshotToSql,createBackup,readBackup,sanitizeBackup,pendingBackupCleanup} from '../snapshot.mjs';
mkdirSync('dist/test',{recursive:true});
await build({entryPoints:['../hosting/lib/backstage.ts'],bundle:true,platform:'node',format:'esm',alias:{jose:fileURLToPath(new URL('../node_modules/jose/dist/webapi/index.js',import.meta.url))},outfile:'dist/test/backend.mjs'});
const {handleBackstage}=await import('../dist/test/backend.mjs');
await build({entryPoints:['../hosting/lib/stock.ts'],bundle:true,platform:'node',format:'esm',outfile:'dist/test/stock.mjs'});
const {stockOverview}=await import('../dist/test/stock.mjs');
function wrap(sql){
 function prepare(query,args=[]){return {
  bind(...values){return prepare(query,values);},
  async first(){return sql.prepare(query).get(...args)||null;},
  async all(){return {results:sql.prepare(query).all(...args)};},
  async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}};},
  _run(){const s=sql.prepare(query);return s.columns().length?{results:s.all(...args)}:{meta:{changes:Number(s.run(...args).changes)}};}
 };}
 return {prepare,async batch(statements){sql.exec('BEGIN');try{const result=statements.map(s=>s._run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
}
test('盤點一次彙總全部預留量，重讀不重建開帳，排除取消、刪除與客製商品',async()=>{
 const local=new DatabaseSync(':memory:');for(const name of readdirSync('../hosting/drizzle').filter(n=>n.endsWith('.sql')).sort())local.exec(readFileSync('../hosting/drizzle/'+name,'utf8'));
 for(let n=0;n<80;n++)local.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run('q'+n,JSON.stringify({name:'盤點'+n,category:'公司庫存',orderUnit:'包'}),10,40,1,1,1,40);
 for(const [n,status,deletedAt,custom]of [[0,'new',null,false],[1,'picking',null,false],[2,'cancelled',null,false],[3,'new','2026-12-01',false],[4,'new',null,true]])local.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run('o'+n,'r'+n,JSON.stringify({status,deletedAt,items:Array.from({length:80},(_,i)=>({id:'q'+i,qty:2,custom}))}),1);
 const adapter=wrap(local),queries=[],observed={...adapter,prepare(q){queries.push(q);return adapter.prepare(q);}};
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),first=await stockOverview(observed,today);
 assert.equal(first.products.length,80);assert(first.products.every(p=>p.reserved===4&&p.physical===14));
 const balances=queries.find(q=>q.includes(' AS reserved FROM inventory'));
 const plan=local.prepare('EXPLAIN QUERY PLAN '+balances).all().map(r=>r.detail);
 assert.equal(plan.filter(s=>/(?:SCAN|SEARCH) o\b/.test(s)).length,1,JSON.stringify(plan));assert(plan.some(s=>s.includes('MATERIALIZE reserves')));
 const original=local.prepare('SELECT * FROM stock_events ORDER BY id').all();assert.equal(original.length,80);
 await stockOverview(observed,today);assert.deepEqual(local.prepare('SELECT * FROM stock_events ORDER BY id').all(),original);
});
const sql=new DatabaseSync(':memory:');for(const name of readdirSync('../hosting/drizzle').filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync('../hosting/drizzle/'+name,'utf8'));
const db=wrap(sql),backupSql=new DatabaseSync(':memory:');backupSql.exec(readFileSync('backup-schema.sql','utf8'));const backups=wrap(backupSql);
sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run('p1',JSON.stringify({id:'p1',name:"測試'麵腸",category:'公司庫存',storage:'乾貨',type:'其他',displayNumber:1}),20,50,1,1,1,40);
sql.prepare('INSERT INTO catalog_state VALUES(?,?)').run('main',2);sql.prepare('INSERT INTO billing_state VALUES(?,?)').run('main',1);sql.prepare('INSERT INTO staff_members VALUES(?,?)').run('staff@example.test','2026-11-25');
const config={ADMIN_EMAILS:'owner@example.test',GOOGLE_CLIENT_ID:'migration-test.apps.googleusercontent.com'},token='a'.repeat(64),staffToken='b'.repeat(64);
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
for(const [t,email,provider]of [[token,'owner@example.test','google'],[staffToken,'staff@example.test','google_staff']])sql.prepare('INSERT INTO api_grants(hash,expires,provider,subject,email,audience) VALUES(?,?,?,?,?,?)').run(await digest(t),Date.now()+3600000,provider,email,email,config.GOOGLE_CLIENT_ID);
const order={id:'FY-purge',channel:'order',name:'測試人',phone:'',note:'',createdAt:new Date().toISOString(),status:'cancelled',items:[],returns:[],total:0,market:false,revision:1,deletedAt:new Date().toISOString()};
sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(order.id,'request-purge',JSON.stringify(order),1);
async function request(path,body,auth=token){const r=await handleBackstage(new Request('https://api.example.test/api/'+path,{method:'PATCH',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);return {status:r.status,body:await r.json()};}
test('完整備份可在空資料庫還原，包含白名單但不包含登入憑證',async()=>{const snapshot=await snapshotDatabase(db),restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(snapshot));assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM staff_members').get().n,1);assert.equal(restored.prepare('SELECT stock FROM inventory').get().stock,20);assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM api_grants').get().n,0);assert.equal(restored.prepare('SELECT body FROM order_records').get().body,JSON.stringify(order));});
test('額度中斷留下的舊備份不得繼續顯示執行中，重新備份仍完成校驗',async()=>{
 const local=new DatabaseSync(':memory:');local.exec(readFileSync('backup-schema.sql','utf8'));
 local.prepare('INSERT INTO backup_runs(id,started_at,status) VALUES(?,?,?)').run('abandoned',new Date(Date.now()-3600000).toISOString(),'running');
 local.prepare('INSERT INTO backup_chunks VALUES(?,?,?)').run('abandoned',0,'incomplete');
 const result=await createBackup(db,wrap(local));assert(result.sha256);
 assert.equal(local.prepare('SELECT status FROM backup_runs WHERE id=?').get('abandoned').status,'failed');
 assert.equal(local.prepare('SELECT COUNT(*) n FROM backup_chunks WHERE backup_id=?').get('abandoned').n,0);
 assert.equal((await readBackup(wrap(local),result.id)).format,'fuyuan-d1-snapshot');
});
test('每日備份驗證校驗碼；資料被破壞時拒絕下載還原',async()=>{const result=await createBackup(db,backups);assert.equal((await readBackup(backups,result.id)).tables.inventory.rows.length,1);backupSql.prepare('UPDATE backup_chunks SET body=? WHERE backup_id=? AND part=0').run('tampered',result.id);await assert.rejects(readBackup(backups,result.id),/校驗碼/);});
test('永久刪除清除關聯帳款及舊備份，保留其他訂單並防止重送',async()=>{
 const body={action:'purge',revision:1,confirmPermanent:true};
 assert.equal((await request('staff/orders/FY-purge',body,staffToken)).status,403);
 assert.equal((await request('admin/orders/FY-purge',{action:'purge',revision:1})).status,400);
 const other={...order,id:'FY-keep',name:'其他人'};
 sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(other.id,'request-keep',JSON.stringify(other),1);
 const bills=[{id:'bill-test',orders:[{id:order.id},{id:other.id}],lines:[{orderId:order.id,name:'測試商品'}],credits:[],person:{name:order.name}}, {id:'bill-credit',orders:[],lines:[],credits:[{key:'manual:return-test'}]}, {id:'bill-unrelated',orders:[],lines:[],credits:[]}];
 for(const b of bills)sql.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(b.id,JSON.stringify(b));
 sql.prepare('INSERT INTO billing_claims VALUES(?,?)').run(order.id,'bill-test');sql.prepare('INSERT INTO billing_claims VALUES(?,?)').run(other.id,'bill-test');
 sql.prepare('INSERT INTO billing_manual_returns VALUES(?,?)').run('return-test',JSON.stringify({id:'return-test',invoiceId:'bill-test',name:'手填退貨'}));
 const saved=await createBackup(db,backups);
 const preview=(await request('admin/orders/FY-purge',{action:'purgePreview',revision:1})).body;
 assert.equal(preview.invoiceIds.length,2);assert.deepEqual(preview.releasedOrderIds,[other.id]);
 assert.equal((await request('admin/orders/FY-purge',{...body,revision:99,billingRevision:preview.billingRevision})).status,409);
 assert.equal((await request('admin/orders/FY-purge',{...body,billingRevision:999})).status,409);
 const result=await request('admin/orders/FY-purge',{...body,billingRevision:preview.billingRevision});assert.equal(result.status,200);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM order_records').get().n,1);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM billing_claims').get().n,0);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM billing_manual_returns').get().n,0);
 assert.deepEqual(sql.prepare('SELECT id FROM billing_invoices').all().map(r=>r.id),['bill-unrelated']);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,20);
 const marker=sql.prepare('SELECT * FROM order_tombstones').get();assert.match(marker.request_id,/^sha256:/);assert.match(marker.order_id,/^sha256:/);assert.equal(JSON.stringify(marker).includes('FY-purge'),false);
 const filtered=await readBackup(backups,saved.id,db);assert.equal(filtered.tables.order_records.rows.some(r=>r.id===order.id),false);assert.equal(filtered.tables.billing_invoices.rows.length,1);
 assert.equal((await pendingBackupCleanup(db,backups)).ids.includes(saved.id),true);
 for(const r of backupSql.prepare('SELECT id FROM backup_runs WHERE id<>?').all(saved.id))backupSql.prepare('DELETE FROM backup_runs WHERE id=?').run(r.id);
 await sanitizeBackup(db,backups,saved.id);assert.equal((await pendingBackupCleanup(db,backups)).ids.length,0);
 const cleaned=await readBackup(backups,saved.id);assert.equal(cleaned.tables.order_records.rows.some(r=>r.id===order.id),false);
 const raw=backupSql.prepare('SELECT body FROM backup_chunks WHERE backup_id=? ORDER BY part').all(saved.id).map(r=>r.body).join('');assert.equal(raw.includes('FY-purge'),false);assert.equal(raw.includes('測試人'),false);assert.equal(raw.includes('request-purge'),false);
 const restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(cleaned));assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM order_records').get().n,1);assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM billing_claims').get().n,0);
 const repeated=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({requestId:'request-purge',channel:'order',name:'測試人',items:[]})}),db,config);assert.equal(repeated.status,410);
 const fresh=await createBackup(db,backups);assert.equal((await readBackup(backups,fresh.id)).tables.order_records.rows.length,1);
});

test('員工可送出額外費用單，金額只計一次、重送不重複且可帶入結帳',async()=>{
 const feeItems=[{id:'fee-rent',name:'租金位子',price:5500,qty:1,unit:'筆',custom:true},{id:'fee-electricity',name:'電費',price:250,qty:1,unit:'筆',custom:true}];
 const body={requestId:'request-extra-fees',channel:'order',rentAmount:5500,rental:{name:'景美',date:'2026-11-29'},name:'費用測試',phone:'',items:feeItems};
 const post=async b=>handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+staffToken},body:JSON.stringify(b)}),db,config);
 const r=await post(body);assert.equal(r.status,201);const placed=await r.json();assert.equal(placed.total,5750);
 assert.equal((await(await post(body)).json()).id,placed.id);
 assert.equal((await post({...body,rental:{name:'竹北',date:'2026-11-29'}})).status,409);
 for(const rental of [undefined,{}, {name:'',date:'2026-11-29'},{name:'景美',date:'2026-02-30'}])assert.equal((await post({...body,requestId:crypto.randomUUID(),rental})).status,400);
 const stored=JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(placed.id).body);
 assert.deepEqual(stored.rental,body.rental);assert.match(stored.items[0].name,/景美.*2026-11-29/);assert.deepEqual(stored.items[0].rental,body.rental);
 assert(stored.items.every(i=>i.category==='額外費用'&&i.unit==='筆'&&i.qty===1&&!i.market));
 assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,20);
 const picked=await request('staff/orders/'+placed.id,{action:'ship',revision:1,pickedIds:feeItems.map(i=>i.id)},staffToken);assert.equal(picked.status,200);
 const {buildBill,billingDay}=await import('../../assets/billing-model.js');
 const bill=buildBill({person:{name:'費用測試',phone:''},date:billingDay(stored.createdAt),rent:0,utilities:0,manualItems:[],marketPrices:{}},[picked.body],[],[],[]);
 assert.equal(bill.payableCents,575000);assert(bill.lines.every(i=>i.category==='額外費用'));
 for(const change of [{qty:2},{price:-1},{price:1.5},{unit:'包'},{name:'改名'}]){const invalid=await post({...body,requestId:crypto.randomUUID(),items:[{...feeItems[0],...change}]});assert.equal(invalid.status,400);}
 assert.equal((await post({...body,requestId:crypto.randomUUID(),channel:'customer',phone:'0912345678'})).status,403);
 assert.equal((await post({...body,requestId:crypto.randomUUID(),rentAmount:undefined})).status,400);
 assert.equal((await post({...body,requestId:crypto.randomUUID(),rentAmount:0})).status,400);
 assert.equal((await post({...body,requestId:crypto.randomUUID(),rentAmount:500})).status,400);
 const zero=await post({...body,requestId:crypto.randomUUID(),rentAmount:0,items:[feeItems[1]]});assert.equal(zero.status,201);assert.equal((await zero.json()).total,250);

});

test('帳號大名依實際登入信箱保存，跨裝置讀取，不能指定他人信箱',async()=>{
 const get=async(auth=staffToken)=>handleBackstage(new Request('https://api.example.test/api/staff/profile',{headers:auth?{Authorization:'Bearer '+auth}:{}}),db,config);
 assert.equal((await get('')).status,401);
 assert.equal((await(await get()).json()).name,'費用測試');
 const saved=await request('staff/profile',{name:'  保存的大名  ',email:'owner@example.test'},staffToken);assert.equal(saved.status,200);assert.equal(saved.body.name,'保存的大名');
 assert.equal((await(await get()).json()).name,'保存的大名');
 assert.equal(sql.prepare('SELECT name FROM staff_profiles WHERE email=?').get('staff@example.test').name,'保存的大名');
 assert.equal(sql.prepare('SELECT name FROM staff_profiles WHERE email=?').get('owner@example.test'),undefined);
 assert.equal((await request('staff/profile',{name:'管理員大名'},token)).status,200);
 assert.equal((await(await get(token)).json()).name,'管理員大名');assert.equal((await(await get()).json()).name,'保存的大名');
 assert.equal((await request('staff/profile',{name:''},staffToken)).status,400);assert.equal((await request('staff/profile',{name:'名'.repeat(61)},staffToken)).status,400);
 const history=sql.prepare("SELECT body FROM order_records WHERE json_extract(body,'$.name')='費用測試' LIMIT 1").get();assert(history);
 const snapshot=await snapshotDatabase(db);assert.equal(snapshot.version,5);assert(snapshot.tables.staff_profiles.rows.some(r=>r.name==='保存的大名'));
 const restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(snapshot));assert.equal(restored.prepare('SELECT name FROM staff_profiles WHERE email=?').get('staff@example.test').name,'保存的大名');
 const legacy=structuredClone(snapshot);legacy.version=1;delete legacy.tables.staff_profiles;legacy.schemaSql=legacy.schemaSql.replace(/CREATE TABLE[^;]*staff_profiles[^;]*;/g,'');
 const oldRestored=new DatabaseSync(':memory:');oldRestored.exec(snapshotToSql(legacy));assert.equal(oldRestored.prepare('SELECT COUNT(*) AS n FROM staff_profiles').get().n,0);
 const invalid=structuredClone(snapshot);delete invalid.tables.staff_profiles;assert.throws(()=>snapshotToSql(invalid),/staff_profiles/);
});

test('訂購五件實出三件仍保留原貨款，列缺貨待補且退貨不超過實出量',async()=>{
 const post=async b=>handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+staffToken},body:JSON.stringify(b)}),db,config);
 const result=await post({requestId:crypto.randomUUID(),channel:'order',name:'部分出貨測試',phone:'',rentAmount:0,items:[{id:'p1',qty:5,price:40,unit:'件'}]});assert.equal(result.status,201);const placed=await result.json(),path='staff/orders/'+placed.id;
 let current=JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(placed.id).body);
 assert.equal(current.items[0].picked,false);assert.equal(current.items[0].pickQty,5);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,15);
 assert.equal((await request(path,{action:'pick',revision:1,itemId:'p1',qty:6},staffToken)).status,400);
 const picked=await request(path,{action:'pick',revision:1,itemId:'p1',qty:3},staffToken);assert.equal(picked.status,200);assert.equal(picked.body.items[0].pickQty,3);
 // Fresh GET, rather than browser state, retains the saved shipping quantity.
 const reload=await handleBackstage(new Request('https://api.example.test/api/staff/orders',{headers:{Authorization:'Bearer '+staffToken}}),db,config);assert.equal((await reload.json()).find(o=>o.id===placed.id).items[0].pickQty,3);
 assert.equal((await request(path,{action:'ship',revision:2,shipQuantities:[{id:'p1',qty:6}]},staffToken)).status,400);
 const shipped=await request(path,{action:'ship',revision:2,shipQuantities:[{id:'p1',qty:3}]},staffToken);assert.equal(shipped.status,200);assert.equal(shipped.body.items[0].qty,5);assert.equal(shipped.body.items[0].shippedQty,3);assert.equal(shipped.body.total,200);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,17);
 assert.equal((await request(path,{action:'ship',revision:2,shipQuantities:[{id:'p1',qty:3}]},staffToken)).status,409);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,17);
 const {buildBill,billingDay,returnCredits}=await import('../../assets/billing-model.js');const {analyze}=await import('../../assets/metrics.js');const {summarizeDaily}=await import('../../assets/daily-summary-model.js');
 const bill=buildBill({person:{name:'部分出貨測試',phone:''},date:billingDay(shipped.body.createdAt),rent:0,utilities:0,manualItems:[],marketPrices:{}},[shipped.body],[],[],[]);assert.equal(bill.lines[0].qty,5);assert.equal(bill.payableCents,20000);assert.equal(analyze([shipped.body]).qty,3);
 const summary=summarizeDaily([shipped.body],[],[],{date:billingDay(shipped.body.createdAt)});assert.equal(summary.rows.length,0);assert.equal(summary.amountCents,0); // 公司庫存不再列入每日叫貨彙總。
 assert.equal((await request(path,{action:'return',revision:3,items:[{id:'p1',qty:4}]},staffToken)).status,400);
 const returned=await request(path,{action:'return',revision:3,items:[{id:'p1',qty:1}]},staffToken);assert.equal(returned.status,200);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,18);assert.equal(analyze([returned.body]).revenue,80);assert.equal(returnCredits([returned.body],[{...bill,id:'test-bill'}],bill.person)[0].amountCents,4000);
 const rest=await request(path,{action:'return',revision:4,items:[{id:'p1',qty:2}]},staffToken);assert.equal(rest.status,200);assert(rest.body.returnClosedAt);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,20);
});


test('獎金規則限定管理員、驗證金額、防止覆蓋並備份還原',async()=>{
 const get=async(auth=token)=>handleBackstage(new Request('https://api.example.test/api/admin/bonus-settings',{headers:{Authorization:'Bearer '+auth}}),db,config);
 assert.equal((await get(staffToken)).status,401);
 const initial=await(await get()).json();assert.equal(initial.revision,0);assert.equal(initial.settings.tiers.length,4);
 const settings={period:'month',mode:'highest',includeFees:false,tiers:[{threshold:10000,reward:500},{threshold:20000,reward:1200}]};
 assert.equal((await request('admin/bonus-settings',{revision:0,settings},staffToken)).status,401);
 assert.equal((await request('admin/bonus-settings',{revision:0,settings:{...settings,tiers:[{threshold:-1,reward:500}]}})).status,400);
 const saved=await request('admin/bonus-settings',{revision:0,settings});assert.equal(saved.status,200);assert.equal(saved.body.revision,1);assert.equal(saved.body.settings.tiers[0].thresholdCents,1000000);
 assert.equal((await request('admin/bonus-settings',{revision:0,settings:{...settings,tiers:[]}})).status,409);
 const read=await(await get()).json();assert.deepEqual(read.settings,saved.body.settings);assert.equal(read.revision,1);
 const snapshot=await snapshotDatabase(db),restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(snapshot));assert.equal(JSON.parse(restored.prepare("SELECT body FROM bonus_settings WHERE id='main'").get().body).tiers[1].rewardCents,120000);
 for(const version of [1,2]){const old=structuredClone(snapshot);old.version=version;delete old.tables.bonus_settings;delete old.tables.bonus_attendance;old.schemaSql=old.schemaSql.replace(/CREATE TABLE[^;]*bonus_(?:settings|attendance)[^;]*;/g,'');if(version===1){delete old.tables.staff_profiles;old.schemaSql=old.schemaSql.replace(/CREATE TABLE[^;]*staff_profiles[^;]*;/g,'');}const legacy=new DatabaseSync(':memory:');legacy.exec(snapshotToSql(old));assert.equal(legacy.prepare('SELECT COUNT(*) AS n FROM bonus_settings').get().n,0);}
 const broken=structuredClone(snapshot);delete broken.tables.bonus_settings;assert.throws(()=>snapshotToSql(broken),/bonus_settings/);
});


test('逐日出攤只限管理員、拒絕錯誤與未來日期，跨月份保存且防止覆蓋',async()=>{
 const person={name:'出攤測試',phone:'0912-345-678'},body={person,revision:0,days:{'2020-11-01':'work','2020-11-02':'rest'}};
 assert.equal((await request('admin/bonus-attendance',body,staffToken)).status,401);
 assert.equal((await request('admin/bonus-attendance',{...body,days:{'2020-02-31':'work'}})).status,400);
 assert.equal((await request('admin/bonus-attendance',{...body,days:{'2099-01-01':'work'}})).status,400);
 const saved=await request('admin/bonus-attendance',body);assert.equal(saved.status,200);assert.equal(saved.body.revision,1);assert.equal(saved.body.person.phone,'0912345678');
 assert.equal((await request('admin/bonus-attendance',body)).status,409);
 const updated=await request('admin/bonus-attendance',{...body,revision:1,days:{'2020-11-01':null,'2020-12-01':'work'}});assert.equal(updated.status,200);assert.equal(updated.body.days['2020-11-01'],undefined);assert.equal(updated.body.days['2020-11-02'],'rest');assert.equal(updated.body.days['2020-12-01'],'work');
 const snapshot=await snapshotDatabase(db),restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(snapshot));assert.equal(JSON.parse(restored.prepare('SELECT body FROM bonus_attendance WHERE id=?').get(saved.body.key).body).days['2020-12-01'],'work');
});


test('員工明細依結帳單連動收款狀態，僅回傳本人訂單且出貨狀態不變',async()=>{
 const ids=['payment-one','payment-two','payment-pending','payment-other','payment-deleted'];
 for(const id of ids){const o={id,channel:'order',orderedBy:id==='payment-other'?'other@example.test':'staff@example.test',name:'收款測試',phone:'',createdAt:'2026-11-30T00:00:00Z',status:'shipped',items:[],returns:[],total:100,revision:1,...(id==='payment-deleted'?{deletedAt:'2026-11-30'}:{})};sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(id,'request-'+id,JSON.stringify(o),1);}
 const invoice={id:'payment-invoice',person:{name:'收款測試',phone:''},orders:ids.filter(id=>id!=='payment-pending').map(id=>({id})),lines:[],credits:[],paidAt:null};
 sql.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(invoice.id,JSON.stringify(invoice));for(const o of invoice.orders)sql.prepare('INSERT INTO billing_claims VALUES(?,?)').run(o.id,invoice.id);
 const get=async(auth=staffToken)=>handleBackstage(new Request('https://api.example.test/api/staff/my-orders',{headers:auth?{Authorization:'Bearer '+auth}:{}}),db,config);
 assert.equal((await get('')).status,401);let orders=await(await get()).json();assert(!orders.some(o=>o.id==='payment-other'||o.id==='payment-deleted'));assert.equal(orders.find(o=>o.id==='payment-one').paymentStatus,'unpaid');
 const revision=sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision;
 const response=await handleBackstage(new Request('https://api.example.test/api/admin/billing/paid',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),invoiceId:invoice.id,revision})}),db,config);assert.equal(response.status,200);
 orders=await(await get()).json();for(const id of ['payment-one','payment-two']){const o=orders.find(o=>o.id===id);assert.equal(o.paymentStatus,'paid');assert(o.paidAt);assert.equal(o.status,'shipped');assert.equal(o.invoiceId,undefined);}
 assert.equal(orders.find(o=>o.id==='payment-pending').paymentStatus,'unpaid');assert.equal(orders.find(o=>o.id==='payment-pending').paidAt,null);
 // Archiving a bill hides the record but does not undo an actual payment.
 const paid=await response.json();sql.prepare('UPDATE billing_invoices SET body=? WHERE id=?').run(JSON.stringify({...paid,deletedAt:'2026-11-30'}),invoice.id);assert.equal((await(await get()).json()).find(o=>o.id==='payment-one').paymentStatus,'paid');
});


test('揀貨勾選與數量獨立保存；未勾選不出貨不計費，解除勾選保留數量',async()=>{
 const post=async b=>handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+staffToken},body:JSON.stringify(b)}),db,config);
 const result=await post({requestId:crypto.randomUUID(),channel:'order',name:'勾選測試',phone:'',rentAmount:0,items:[{id:'p1',qty:5,price:40,unit:'件'},{id:'custom-unselected',custom:true,name:'未勾商品',qty:2,price:50,unit:'包'}]});assert.equal(result.status,201);const placed=await result.json(),path='staff/orders/'+placed.id;
 const untouched=await request(path,{action:'ship',revision:1},staffToken);assert.equal(untouched.status,400);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,15);
 let r=await request(path,{action:'pick',revision:1,itemId:'p1',qty:3,picked:false},staffToken);assert.equal(r.status,200);assert.equal(r.body.status,'new');assert.equal(r.body.items[0].pickQty,3);assert.equal(r.body.items[0].picked,false);
 r=await request(path,{action:'pick',revision:2,itemId:'p1',qty:3,picked:true},staffToken);assert.equal(r.body.items[0].picked,true);assert.equal(r.body.status,'picking');
 r=await request(path,{action:'pick',revision:3,itemId:'p1',qty:3,picked:false},staffToken);assert.equal(r.body.items[0].pickQty,3);assert.equal(r.body.items[0].picked,false);
 r=await request(path,{action:'pick',revision:4,itemId:'p1',picked:true},staffToken);assert.equal(r.body.items[0].pickQty,3);assert.equal(r.body.items[0].picked,true);
 r=await request(path,{action:'ship',revision:5},staffToken);assert.equal(r.status,200);assert.equal(r.body.items[0].shippedQty,3);assert.equal(r.body.items[1].shippedQty,0);assert.equal(r.body.total,300);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,17);
 const {buildBill,billingDay}=await import('../../assets/billing-model.js');const bill=buildBill({person:{name:'勾選測試',phone:''},date:billingDay(r.body.createdAt),rent:0,utilities:0,manualItems:[],marketPrices:{}},[r.body],[],[],[]);assert.equal(bill.payableCents,30000);assert.equal(bill.lines.length,2);
});


test('員工帳款摘要有登入與月份檢查，電費標記收款後才扣抵且不洩露其他人資料',async()=>{
 const own={id:'summary-own',name:'摘要測試',phone:'',orderedBy:'staff@example.test',channel:'order',createdAt:'2026-11-02T00:00:00Z',status:'shipped',total:180000,items:[{id:'summary-product',qty:1,shippedQty:1,price:180000,category:'公司庫存'}],returns:[],revision:1};sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(own.id,'request-summary',JSON.stringify(own),1);
 const b={id:'summary-electricity',person:{name:own.name,phone:''},date:'2026-11-02',createdAt:'2026-11-03T00:00:00Z',accountEmails:['staff@example.test'],orders:[],lines:[],credits:[],utilitiesCents:500000,paidAt:null};sql.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(b.id,JSON.stringify(b));
 const get=async(month='2026-11',auth=staffToken)=>handleBackstage(new Request('https://api.example.test/api/staff/account-summary?month='+month,{headers:auth?{Authorization:'Bearer '+auth}:{}}),db,config);
 assert.equal((await get('2026-11','')).status,401);assert.equal((await get('2026-13')).status,400);const before=await(await get()).json();assert.equal(before.electricity.paidCents,0);assert.equal(before.electricity.pendingCents,500000);assert.equal(before.electricity.remainingCents,1000000);assert.equal(before.orders,undefined);assert.equal(before.bills,undefined);assert.equal(before.email,undefined);
 const revision=sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision;const paid=await handleBackstage(new Request('https://api.example.test/api/admin/billing/paid',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({invoiceId:b.id,revision,requestId:crypto.randomUUID()})}),db,config);assert.equal(paid.status,200);
 const after=await(await get()).json();assert.equal(after.electricity.paidCents,500000);assert.equal(after.electricity.remainingCents,500000);const other=await(await get('2026-11',token)).json();assert.equal(other.electricity.paidCents,0);
 const currentRevision=sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision;
 const created=await handleBackstage(new Request('https://api.example.test/api/admin/billing',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),revision:currentRevision,person:b.person,date:'2026-12-01',rent:0,utilities:10000,manualItems:[],marketPrices:{},orderRevisions:[{id:own.id,revision:1}]})}),db,config);assert.equal(created.status,200);const utilityBill=await created.json();assert.deepEqual(utilityBill.accountEmails,['staff@example.test']);assert.equal(utilityBill.orders.length,0);const december=await(await get('2026-12')).json();assert.equal(december.electricity.pendingCents,1000000);assert.equal(december.electricity.paidCents,0);
});


test('收款僅能由批發結帳操作，待出貨也可記錄先收款，版本衝突會阻擋',async()=>{
 const o={id:'direct-payment',name:'先付款測試',phone:'',orderedBy:'staff@example.test',channel:'order',createdAt:'2026-11-30T00:00:00Z',status:'new',total:100,items:[{id:'p1',qty:1,price:100}],returns:[],revision:1};sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(o.id,'request-direct-payment',JSON.stringify(o),1);
 assert.equal((await request('staff/orders/'+o.id,{action:'confirmPayment',revision:1},staffToken)).status,403);assert.equal((await request('admin/orders/'+o.id,{action:'confirmPayment',revision:1})).status,403);
 const post=async(body,auth=token)=>handleBackstage(new Request('https://api.example.test/api/admin/billing/order-payment',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config),revision=sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision;
 const payload={requestId:crypto.randomUUID(),revision,orderId:o.id,orderRevision:1,paymentAction:'confirm'};assert.equal((await post(payload,staffToken)).status,401);
 const beforeStock=sql.prepare('SELECT stock FROM inventory').get().stock,beforeBills=sql.prepare('SELECT COUNT(*) AS n FROM billing_invoices').get().n;
 const response=await post(payload);assert.equal(response.status,200);const paid=await response.json();assert(paid.paymentConfirmedAt);assert.equal(paid.status,'new');assert.equal(paid.total,100);assert.equal(sql.prepare('SELECT stock FROM inventory').get().stock,beforeStock);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM billing_invoices').get().n,beforeBills);
 const mine=await handleBackstage(new Request('https://api.example.test/api/staff/my-orders',{headers:{Authorization:'Bearer '+staffToken}}),db,config);assert.equal((await mine.json()).find(row=>row.id===o.id).paymentStatus,'paid');assert.equal((await post(payload)).status,409);
 const clear=await post({...payload,requestId:crypto.randomUUID(),revision:revision+1,orderRevision:2,paymentAction:'clear'});assert.equal(clear.status,200);assert.equal((await clear.json()).paymentConfirmedAt,undefined);
 const locked={id:'linked-checkout',person:{name:o.name,phone:''},date:'2026-11-30',orders:[{id:o.id}],lines:[],manualItems:[],credits:[],paidAt:null};sql.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(locked.id,JSON.stringify(locked));sql.prepare('INSERT INTO billing_claims VALUES(?,?)').run(o.id,locked.id);
 assert.equal((await post({...payload,requestId:crypto.randomUUID(),revision:revision+2,orderRevision:3})).status,409);
 const receive=await handleBackstage(new Request('https://api.example.test/api/admin/billing/paid',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({invoiceId:locked.id,revision:revision+2,requestId:crypto.randomUUID()})}),db,config);assert.equal(receive.status,200);
 const after=await handleBackstage(new Request('https://api.example.test/api/staff/my-orders',{headers:{Authorization:'Bearer '+staffToken}}),db,config);assert.equal((await after.json()).find(row=>row.id===o.id).paymentStatus,'paid');
});

test('第二個租金選填，兩個位子獨立保存與計價，不允許漏名稱日期或金額不符',async()=>{
 const post=async b=>handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+staffToken},body:JSON.stringify(b)}),db,config);
 const body={requestId:crypto.randomUUID(),channel:'order',name:'兩個位子測試',rentAmount:2500,rental:{name:'景美',date:'2026-12-01'},rentAmount2:2700,rental2:{name:'竹北',date:'2026-12-01'},items:[{id:'fee-rent',name:'租金位子',custom:true,price:2500,qty:1,unit:'筆'},{id:'fee-rent-2',name:'租金位子（二）',custom:true,price:2700,qty:1,unit:'筆'}]};
 const result=await post(body);assert.equal(result.status,201);const data=await result.json();assert.equal(data.total,5200);const stored=JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(data.id).body);assert.equal(stored.rental2.name,'竹北');assert.match(stored.items[1].name,/竹北/);assert(stored.items.every(i=>i.category==='額外費用'));
 for(const change of [{rental2:undefined},{rentAmount2:0},{rentAmount2:100},{rental2:{name:'竹北',date:'invalid'}}])assert.equal((await post({...body,...change,requestId:crypto.randomUUID()})).status,400);
 const one=await post({...body,requestId:crypto.randomUUID(),rentAmount2:undefined,rental2:undefined,items:[body.items[0]]});assert.equal(one.status,201);assert.equal((await one.json()).total,2500);
});


test('待出貨收款後新缺貨不抵扣，舊版差額與退貨仍正確抵扣',async()=>{
 const {returnCredits,buildBill}=await import('../../assets/billing-model.js');
 const order={id:'early-bill-order',name:'提前結帳測試',phone:'',orderedBy:'staff@example.test',channel:'order',createdAt:'2026-11-30T00:00:00Z',status:'new',total:550,items:[{id:'custom-short',name:'測試商品',custom:true,qty:5,pickQty:5,picked:false,price:100,unit:'包'},{id:'custom-zero',name:'缺貨商品',custom:true,qty:1,pickQty:1,picked:false,price:50,unit:'包'}],returns:[],revision:1};
 sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(order.id,'request-early-bill',JSON.stringify(order),1);
 const post=async(path,body)=>handleBackstage(new Request('https://api.example.test/api/admin/billing'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);
 const revision=()=>sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision;
 const input={person:{name:order.name,phone:''},date:'2026-11-30',rent:0,utilities:0,manualItems:[],marketPrices:{},orderRevisions:[{id:order.id,revision:1}]};
 const result=await post('',{...input,revision:revision(),requestId:crypto.randomUUID()});assert.equal(result.status,200);const bill=await result.json();assert.equal(bill.payableCents,55000);assert.equal(bill.orders[0].status,'new');assert.equal(bill.paidAt,null);assert.deepEqual(returnCredits([order],[bill],input.person),[]);
 const paid=await post('/paid',{invoiceId:bill.id,revision:revision(),requestId:crypto.randomUUID()});assert.equal(paid.status,200);assert.equal((await paid.json()).payableCents,55000);
 const mine=await handleBackstage(new Request('https://api.example.test/api/staff/my-orders',{headers:{Authorization:'Bearer '+staffToken}}),db,config);const own=(await mine.json()).find(o=>o.id===order.id);assert.equal(own.paymentStatus,'paid');assert.equal(own.status,'new');
 assert.equal((await post('',{...input,revision:revision(),requestId:crypto.randomUUID()})).status,400);
 const shipped=await request('staff/orders/'+order.id,{action:'ship',revision:1,shipQuantities:[{id:'custom-short',qty:3},{id:'custom-zero',qty:0}]},staffToken);assert.equal(shipped.status,200);
 assert.deepEqual(returnCredits([shipped.body],[bill],input.person),[]);const legacyShipment={...shipped.body};delete legacyShipment.shortagePolicy;let credits=returnCredits([legacyShipment],[bill],input.person);assert.equal(credits.reduce((s,c)=>s+c.remainingCents,0),25000);assert.equal(credits.length,2);assert(credits.every(c=>c.name.includes('少出貨差額')));
 // An ordinary bill created after shipping must never generate a shortage credit.
 assert.deepEqual(returnCredits([legacyShipment],[{...bill,orders:[{id:order.id,revision:2,status:'shipped'}]}],input.person),[]);
 const next=buildBill({...input,date:'2026-12-01',rent:100},[legacyShipment],[],[bill]);assert.equal(next.creditCents,10000);assert.equal(next.payableCents,0);assert.equal(next.carryCents,15000);next.id='shortfall-applied';
 credits=returnCredits([legacyShipment],[bill,next],input.person);assert.equal(credits.reduce((s,c)=>s+c.remainingCents,0),15000);
 const returned=await request('admin/orders/'+order.id,{action:'return',revision:2,items:[{id:'custom-short',qty:1}]},token);assert.equal(returned.status,200);
 const legacyReturn={...returned.body};delete legacyReturn.shortagePolicy;credits=returnCredits([legacyReturn],[bill,next],input.person);assert.equal(credits.reduce((s,c)=>s+c.remainingCents,0),25000);assert.equal(credits.filter(c=>c.name.includes('少出貨差額')).reduce((s,c)=>s+c.amountCents,0),25000);
 assert.equal(JSON.parse(sql.prepare('SELECT body FROM billing_invoices WHERE id=?').get(bill.id).body).payableCents,55000);
});


test('員工帳款API連動後台出攤登記，全勤獎金只回傳本人摘要並納入合計',async()=>{
 const o={id:'attendance-summary-order',name:'全勤帳款測試',phone:'',orderedBy:'staff@example.test',channel:'order',createdAt:'2026-11-02T00:00:00Z',status:'new',total:180000,items:[{id:'custom-attendance',custom:true,qty:1,price:180000,category:'公司庫存'}],returns:[],revision:1};sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(o.id,'request-attendance-summary',JSON.stringify(o),1);
 const days=Object.fromEntries(Array.from({length:22},(_,i)=>['2026-11-'+String(i+1).padStart(2,'0'),'work'])),key=JSON.stringify([o.name,'']);sql.prepare('INSERT INTO bonus_attendance VALUES(?,?,?)').run(key,JSON.stringify({key,person:{name:o.name,phone:''},days}),1);
 const get=auth=>handleBackstage(new Request('https://api.example.test/api/staff/account-summary?month=2026-11',{headers:{Authorization:'Bearer '+auth}}),db,config);
 const result=await get(staffToken);assert.equal(result.status,200);const summary=await result.json();assert.equal(summary.bonus.attendance.awardCents,200000);assert.equal(summary.bonus.attendance.workDays,22);assert.equal(summary.bonus.totalAwardCents,summary.bonus.awardCents+200000);assert.equal(summary.bonus.attendance.days,undefined);assert.equal((await(await get(token)).json()).bonus.attendance.awardCents,0);
});


test('直接核對收款一次完成，電費同步扣抵，重送及版本衝突不重複記帳',async()=>{
 const post=async(path,body,auth=token)=>handleBackstage(new Request('https://api.example.test/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);
 const placed=await post('orders',{requestId:crypto.randomUUID(),channel:'order',name:'直接收款測試',rentAmount:0,items:[{id:'fee-electricity',name:'電費',custom:true,qty:1,price:2500,unit:'筆'}]},staffToken);assert.equal(placed.status,201);const receipt=await placed.json(),order=JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(receipt.id).body);assert.equal(order.items[0].category,'額外費用');
 const revision=()=>sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision,body={requestId:crypto.randomUUID(),revision:revision(),person:{name:order.name,phone:''},date:order.createdAt.slice(0,10),rent:0,utilities:0,manualItems:[],marketPrices:{},orderRevisions:[{id:order.id,revision:order.revision}]};
 // Date is Taiwan order date, including midnight boundaries.
 body.date=new Date(order.createdAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 const before=sql.prepare('SELECT COUNT(*) AS n FROM billing_invoices').get().n;assert.equal((await post('admin/billing/collect',body,staffToken)).status,401);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM billing_invoices').get().n,before);
 const received=await post('admin/billing/collect',body);assert.equal(received.status,200);const bill=await received.json();assert(bill.paidAt);assert.equal(bill.payableCents,250000);assert.equal(bill.lines.filter(i=>i.id==='fee-electricity').length,1);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM billing_invoices').get().n,before+1);
 assert.equal((await post('admin/billing/collect',body)).status,409);assert.equal((await post('admin/billing/collect',{...body,revision:revision()})).status,409);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM billing_invoices').get().n,before+1);
 const mine=await handleBackstage(new Request('https://api.example.test/api/staff/my-orders',{headers:{Authorization:'Bearer '+staffToken}}),db,config);const result=(await mine.json()).find(o=>o.id===order.id);assert.equal(result.paymentStatus,'paid');assert.equal(result.status,'new');
 const summary=await handleBackstage(new Request('https://api.example.test/api/staff/account-summary?month='+body.date.slice(0,7),{headers:{Authorization:'Bearer '+staffToken}}),db,config);assert((await summary.json()).electricity.paidCents>=250000);
});


test('缺貨保留貨款，補齊扣庫存且不可重複或超賣，實際退貨仍可抵扣',async()=>{
 const {shortageItems}=await import('../../assets/fulfillment.js'),{buildBill,billingDay,returnCredits}=await import('../../assets/billing-model.js');
 const posted=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),channel:'order',name:'補貨測試',rentAmount:0,items:[{id:'p1',qty:5,price:40,unit:'件'}]})}),db,config);assert.equal(posted.status,201);const placed=await posted.json(),path='staff/orders/'+placed.id,initialStock=sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p1').stock;
 const shipped=await request(path,{action:'ship',revision:1,shipQuantities:[{id:'p1',qty:3}]},staffToken);assert.equal(shipped.status,200);assert.equal(shipped.body.total,200);assert.equal(shortageItems(shipped.body)[0].qty,2);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p1').stock,initialStock+2);
 const input={person:{name:'補貨測試',phone:''},date:billingDay(shipped.body.createdAt),rent:0,utilities:0,manualItems:[],marketPrices:{}};const bill={...buildBill(input,[shipped.body],[],[],[]),id:'backorder-invoice'};assert.equal(bill.payableCents,20000);assert.equal(bill.lines[0].qty,5);assert.deepEqual(returnCredits([shipped.body],[bill],input.person),[]);bill.paidAt='2026-12-01T00:00:00Z';sql.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(bill.id,JSON.stringify(bill));sql.prepare('INSERT INTO billing_claims VALUES(?,?)').run(placed.id,bill.id);
 sql.prepare('UPDATE inventory SET stock=1 WHERE id=?').run('p1');const blocked=await request(path,{action:'fulfillShortage',revision:2},staffToken);assert.equal(blocked.status,409);assert.equal(sql.prepare('SELECT revision FROM order_records WHERE id=?').get(placed.id).revision,2);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p1').stock,1);
 sql.prepare('UPDATE inventory SET stock=? WHERE id=?').run(initialStock+2,'p1');const filled=await request(path,{action:'fulfillShortage',revision:2},staffToken);assert.equal(filled.status,200);assert.equal(filled.body.total,200);assert.equal(filled.body.items[0].shippedQty,5);assert.equal(JSON.parse(sql.prepare('SELECT body FROM billing_invoices WHERE id=?').get(bill.id).body).payableCents,20000);assert.equal(shortageItems(filled.body).length,0);assert.equal(filled.body.shortageCompletion.items[0].qty,2);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p1').stock,initialStock);
 assert.equal((await request(path,{action:'fulfillShortage',revision:2},staffToken)).status,409);assert.equal((await request(path,{action:'fulfillShortage',revision:3},staffToken)).status,400);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p1').stock,initialStock);
 const returned=await request(path,{action:'return',revision:3,items:[{id:'p1',qty:1}]},staffToken);assert.equal(returned.status,200);assert.equal(returnCredits([returned.body],[bill],input.person)[0].amountCents,4000);
});


test('公司實存與預留分開，員工進貨盤點直接更新且可核對出貨退貨與補貨',async()=>{
 const id='p9000',outside='p9001';for(const [pid,category]of [[id,'公司庫存'],[outside,'兩天一次']])sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(pid,JSON.stringify({id:pid,name:'盤點商品',category,storage:'冷藏',type:'測試',orderUnit:'包',customerUnit:'包',displayNumber:9000}),10,40,1,1,1,40);
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),get=async(auth=staffToken,d=date)=>handleBackstage(new Request('https://api.example.test/api/staff/stock?date='+d,{headers:auth?{Authorization:'Bearer '+auth}:{}}),db,config),post=async(path,body,auth=staffToken)=>handleBackstage(new Request('https://api.example.test/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);
 assert.equal((await get('')).status,401);assert.equal((await get(staffToken,'2026-02-31')).status,400);
 const placed=await post('orders',{requestId:crypto.randomUUID(),channel:'order',name:'庫存核對測試',rentAmount:0,items:[{id,qty:4,price:40,unit:'包'}]});assert.equal(placed.status,201);const order=await placed.json();let overview=await(await get()).json(),p=overview.products.find(p=>p.id===id);assert(!overview.products.some(p=>p.id===outside));assert.equal(p.physical,10);assert.equal(p.reserved,4);assert.equal(p.available,6);
 const receive={productId:id,quantity:3,revision:p.revision,unit:'包',requestId:crypto.randomUUID()};const r=await post('staff/stock/receipt',receive);assert.equal(r.status,200);const beforeEvents=sql.prepare('SELECT COUNT(*) AS n FROM stock_events').get().n;assert.equal((await post('staff/stock/receipt',receive)).status,200);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM stock_events').get().n,beforeEvents);assert.equal((await post('staff/stock/receipt',{...receive,quantity:4})).status,409);
 overview=await(await get()).json();p=overview.products.find(p=>p.id===id);assert.equal(p.physical,13);assert.equal(p.available,9);assert.equal(p.received,3);assert.equal(p.reserved,4);
 assert.equal((await post('staff/stock/count',{...receive,requestId:crypto.randomUUID(),quantity:12})).status,409);
 const count={productId:id,revision:p.revision,unit:'包',requestId:crypto.randomUUID(),quantity:2};assert.equal((await post('staff/stock/count',count)).status,400);assert.equal((await post('staff/stock/count',{...count,unit:'件'})).status,409);assert.equal((await post('staff/stock/count',{...count,quantity:-1})).status,400);assert.equal((await post('staff/stock/count',{...count,productId:outside,revision:1,quantity:12})).status,400);
 const counted=await post('staff/stock/count',{...count,quantity:12});assert.equal(counted.status,200);p=(await(await get()).json()).products.find(p=>p.id===id);assert.equal(p.physical,12);assert.equal(p.available,8);assert.equal(p.adjusted,-1);
 const shipped=await request('staff/orders/'+order.id,{action:'ship',revision:1,shipQuantities:[{id,qty:3}]},staffToken);assert.equal(shipped.status,200);p=(await(await get()).json()).products.find(p=>p.id===id);assert.equal(p.physical,9);assert.equal(p.available,9);assert.equal(p.reserved,0);assert.equal(p.shipped,3);
 const filled=await request('staff/orders/'+order.id,{action:'fulfillShortage',revision:2},staffToken);assert.equal(filled.status,200);assert.equal((await request('admin/orders/'+order.id,{action:'return',revision:3,items:[{id,qty:1}]},token)).status,200);
 overview=await(await get()).json();p=overview.products.find(p=>p.id===id);assert.equal(p.opening,10);assert.equal(p.received,3);assert.equal(p.shipped,4);assert.equal(p.returned,1);assert.equal(p.adjusted,-1);assert.equal(p.closing,9);assert.equal(p.physical,9);assert.equal(p.consistent,true);assert(overview.events.every(e=>e.actor===undefined&&e.fingerprint===undefined));
 const raw=sql.prepare('SELECT body FROM stock_events WHERE product_id=?').all(id);assert(!JSON.stringify(raw).includes(order.id));
 const snapshot=await snapshotDatabase(db),restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(snapshot));assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM stock_events').get().n,sql.prepare('SELECT COUNT(*) AS n FROM stock_events').get().n);const legacy=structuredClone(snapshot);legacy.version=3;delete legacy.tables.stock_events;legacy.schemaSql=legacy.schemaSql.replace(/CREATE TABLE[^;]*stock_events[^;]*;/g,'').replace(/CREATE INDEX[^;]*stock_events[^;]*;/g,'');const empty=new DatabaseSync(':memory:');empty.exec(snapshotToSql(legacy));assert.equal(empty.prepare('SELECT COUNT(*) AS n FROM stock_events').get().n,0);
});

test('盤點可啟用未追蹤庫存，不捏造開帳數量，管理員修改可售庫存也留紀錄',async()=>{
 const id='p9002';sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(id,JSON.stringify({id,name:'未設定商品',category:'公司庫存',storage:'乾貨',type:'其他',orderUnit:'件',customerUnit:'件',displayNumber:9002}),null,40,1,1,1,40);
 const post=async(action,body)=>handleBackstage(new Request('https://api.example.test/api/staff/stock/'+action,{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config),payload={productId:id,revision:1,unit:'件',requestId:crypto.randomUUID(),quantity:10};assert.equal((await post('receipt',payload)).status,400);assert.equal((await post('count',payload)).status,200);
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),get=async()=>await(await handleBackstage(new Request('https://api.example.test/api/staff/stock?date='+date,{headers:{Authorization:'Bearer '+staffToken}}),db,config)).json();let p=(await get()).products.find(p=>p.id===id);assert.equal(p.opening,null);assert.equal(p.physical,10);assert.equal(p.available,10);
 const row=sql.prepare('SELECT * FROM inventory WHERE id=?').get(id),updated=await request('admin/products/'+id,{...JSON.parse(row.body),stock:12,price:40,orderPrice:40,orderVisible:true,customerVisible:true,revision:row.revision});assert.equal(updated.status,200);p=(await get()).products.find(p=>p.id===id);assert.equal(p.physical,12);assert.equal(p.adjusted,2);
});

test('出貨費用自動確認，不必揀貨租金電費且原貨款照常保留',async()=>{
 const posted=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),channel:'order',name:'費用免揀貨測試',rentAmount:200,rental:{name:'景美',date:'2026-12-02'},items:[{id:'fee-rent',name:'租金位子',custom:true,qty:1,price:200,unit:'筆'},{id:'fee-electricity',name:'電費',custom:true,qty:1,price:100,unit:'筆'}]})}),db,config);assert.equal(posted.status,201);const order=await posted.json();const shipped=await request('staff/orders/'+order.id,{action:'ship',revision:1,shipQuantities:[{id:'fee-rent',qty:0},{id:'fee-electricity',qty:0}]},staffToken);assert.equal(shipped.status,200);assert.equal(shipped.body.total,300);assert(shipped.body.items.every(i=>i.shippedQty===1));
});
test('每日叫貨自動全數出貨；員工只准退麵腸，混入禁退商品整筆拒絕且不改庫存',async()=>{
 for(const [id,name,category]of [['p9100','麵腸5斤','兩天一次'],['p9101','白豆腐','每日叫貨'],['p9102','肥腸','公司庫存']])sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(id,JSON.stringify({id,name,category,storage:'冷藏',orderUnit:'包',customerUnit:'包'}),20,40,1,1,1,40);
 const placed=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),channel:'order',name:'退貨規則測試',rentAmount:0,items:[{id:'p9100',qty:3,price:40,unit:'包'},{id:'p9101',qty:2,price:40,unit:'包'},{id:'p9102',qty:2,price:40,unit:'包'}]})}),db,config);
 assert.equal(placed.status,201);const order=await placed.json(),path='staff/orders/'+order.id;
 const shipped=await request(path,{action:'ship',revision:1,shipQuantities:[{id:'p9100',qty:3},{id:'p9101',qty:0},{id:'p9102',qty:2}]},staffToken);assert.equal(shipped.status,200);assert.equal(shipped.body.items.find(i=>i.id==='p9101').shippedQty,2);assert.equal(shipped.body.total,280);assert(shipped.body.items.every(i=>i.shippedQty===i.qty));
 for(const items of [[{id:'p9100',qty:1},{id:'p9102',qty:1}],[{id:'p9101',qty:1}]]){const denied=await request(path,{action:'return',revision:2,items},staffToken);assert.equal(denied.status,403);assert.equal(sql.prepare('SELECT revision FROM order_records WHERE id=?').get(order.id).revision,2);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9100').stock,17);}
 const returned=await request(path,{action:'return',revision:2,items:[{id:'p9100',qty:1}]},staffToken);assert.equal(returned.status,200);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9100').stock,18);assert.equal(returned.body.returns.length,1);
 const completed=await request(path,{action:'return',revision:3,items:[{id:'p9100',qty:2}]},staffToken);assert.equal(completed.status,200);assert(completed.body.returnClosedAt);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9100').stock,20);
});

test('取消訂單限管理員還原，重新預留庫存且不重複扣，庫存不足整筆還原失敗',async()=>{
 const id='p9200';sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(id,JSON.stringify({id,name:'還原測試',category:'公司庫存',orderUnit:'包',customerUnit:'包'}),5,40,1,1,1,40);
 const original={id:'FY-restore-cancel',channel:'order',name:'還原測試',phone:'',createdAt:new Date().toISOString(),status:'cancelled',archivedAt:'earlier',paymentConfirmedAt:'paid-before-cancel',items:[{id,name:'還原測試',qty:3,unit:'包',price:30,picked:true,pickQty:2}],returns:[],total:90,revision:1};
 sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(original.id,'restore-cancel-request',JSON.stringify(original),1);
 const path='admin/orders/'+original.id;
 assert.equal((await request('staff/orders/'+original.id,{action:'restoreCancelled',revision:1},staffToken)).status,403);
 const restored=await request(path,{action:'restoreCancelled',revision:1});assert.equal(restored.status,200);assert.equal(restored.body.status,'new');assert.equal(restored.body.archivedAt,undefined);assert.equal(restored.body.items[0].picked,false);assert.equal(restored.body.items[0].pickQty,3);assert.equal(restored.body.total,90);assert.equal(restored.body.paymentConfirmedAt,original.paymentConfirmedAt);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(id).stock,2);
 assert.equal((await request(path,{action:'restoreCancelled',revision:1})).status,409);assert.equal((await request(path,{action:'restoreCancelled',revision:2})).status,400);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(id).stock,2);
 assert.equal((await request(path,{action:'cancel',revision:2})).status,200);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(id).stock,5);
 sql.prepare('UPDATE inventory SET stock=1 WHERE id=?').run(id);
 const blocked=await request(path,{action:'restoreCancelled',revision:3});assert.equal(blocked.status,409);assert.match(blocked.body.error,/庫存不足/);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(id).stock,1);assert.equal(sql.prepare('SELECT revision FROM order_records WHERE id=?').get(original.id).revision,3);
 assert.equal(JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(original.id).body).status,'cancelled');
});
test('每日叫貨專單送出即已出貨，含費用也適用，混單與顧客單維持待出貨，重送不重扣',async()=>{
 for(const [id,category]of [['p9300','每日叫貨'],['p9301','公司庫存']])sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(id,JSON.stringify({id,name:'自動出貨測試',category,orderUnit:'包',customerUnit:'包'}),30,40,1,1,1,40);
 const post=async body=>{const response=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);assert.equal(response.status,201);const result=await response.json();return JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(result.id).body);};
 const base={requestId:crypto.randomUUID(),channel:'order',rentAmount:0,name:'每日專單測試',items:[{id:'p9300',qty:2,price:40,unit:'包'}]};
 const daily=await post(base);assert.equal(daily.status,'shipped');assert(daily.shippedAt);assert.equal(daily.items[0].shippedQty,2);assert.equal(daily.total,80);assert.equal(daily.paymentConfirmedAt,undefined);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9300').stock,28);
 const retried=await post(base);assert.equal(retried.id,daily.id);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9300').stock,28);
 const fees=await post({...base,requestId:crypto.randomUUID(),items:[...base.items,{id:'fee-electricity',name:'電費',custom:true,price:100,qty:1,unit:'筆'}]});assert.equal(fees.status,'shipped');assert.equal(fees.total,180);assert(fees.items.every(i=>i.shippedQty===i.qty));
 const mixed=await post({...base,requestId:crypto.randomUUID(),items:[...base.items,{id:'p9301',qty:1,price:40,unit:'包'}]});assert.equal(mixed.status,'new');
 const custom=await post({...base,requestId:crypto.randomUUID(),items:[...base.items,{id:'custom-daily',name:'其他商品',custom:true,qty:1,price:20,unit:'包'}]});assert.equal(custom.status,'new');
 assert.equal((await post({...base,requestId:crypto.randomUUID(),channel:'customer',phone:'0912345678'})).status,'new');
 const legacy={...daily,id:'legacy-daily',status:'picking',shippedAt:undefined,items:daily.items.map(i=>({...i,shippedQty:undefined,picked:false}))};sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(legacy.id,'legacy-daily-request',JSON.stringify(legacy),1);
 const stock=sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9300').stock;sql.exec(readFileSync('auto-ship-daily.sql','utf8'));
 const migrated=JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(legacy.id).body);assert.equal(migrated.status,'shipped');assert.equal(migrated.items[0].shippedQty,2);assert.equal(migrated.total,80);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9300').stock,stock);assert.equal(sql.prepare('SELECT revision FROM order_records WHERE id=?').get(legacy.id).revision,2);
 sql.exec(readFileSync('auto-ship-daily.sql','utf8'));assert.equal(sql.prepare('SELECT revision FROM order_records WHERE id=?').get(legacy.id).revision,2);assert.equal(JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(mixed.id).body).status,'new');
});
test('公司庫存與兩天一次獨立出貨，只釋放完成分單預留，缺貨可補齊且原帳款不變',async()=>{
 for(const [id,name,category,storage,stock]of [['p9400','公司冷藏','公司庫存','冷藏',20],['p9401','公司乾貨','公司庫存','乾貨',10],['p9402','麵腸','兩天一次','冷凍',20],['p9403','豆腐','每日叫貨','冷藏',20]])sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(id,JSON.stringify({id,name,category,storage,orderUnit:'包',customerUnit:'包'}),stock,40,1,1,1,40);
 const response=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),channel:'order',name:'分單測試',rentAmount:0,items:[{id:'p9400',qty:5,price:40,unit:'包'},{id:'p9401',qty:2,price:40,unit:'包'},{id:'p9402',qty:4,price:40,unit:'包'},{id:'p9403',qty:1,price:40,unit:'包'},{id:'fee-electricity',name:'電費',custom:true,qty:1,price:100,unit:'筆'}]})}),db,config);
 assert.equal(response.status,201);const placed=await response.json(),path='staff/orders/'+placed.id,stock=id=>sql.prepare('SELECT stock FROM inventory WHERE id=?').get(id).stock;
 assert.equal(stock('p9400'),15);assert.equal(stock('p9402'),16);
 const first=await request(path,{action:'shipGroup',groupKey:'company',revision:1,shipQuantities:[{id:'p9400',qty:3},{id:'p9401',qty:2}]},staffToken);assert.equal(first.status,200);assert.equal(first.body.status,'picking');assert.equal(first.body.total,580);assert(first.body.items.find(i=>i.id==='p9400').shipmentConfirmedAt);assert.equal(first.body.items.find(i=>i.id==='p9402').shipmentConfirmedAt,undefined);assert.equal(first.body.items.find(i=>i.id==='p9402').shippedQty,0);assert.equal(first.body.items.find(i=>i.id==='p9403').shippedQty,1);assert.equal(stock('p9400'),17);assert.equal(stock('p9402'),16);
 const shortage=(await import('../dist/test/stock.mjs'));const overview=await shortage.stockOverview(db,new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}));const product=overview.products.find(p=>p.id==='p9400');assert.equal(product.reserved,0);assert.equal(product.physical,17);assert.equal(product.shipped,3);assert.equal(product.consistent,true);
 const model=await import('../../assets/fulfillment.js');assert.deepEqual(model.shortageItems(first.body).map(i=>[i.id,i.qty]),[['p9400',2]]);
 assert.equal((await request(path,{action:'pick',revision:2,itemId:'p9400',qty:1,picked:true},staffToken)).status,409);
 assert.equal((await request(path,{action:'cancel',revision:2},staffToken)).status,409);
 assert.equal((await request(path,{action:'shipGroup',groupKey:'company',revision:2,shipQuantities:[{id:'p9400',qty:3},{id:'p9401',qty:2}]},staffToken)).status,409);assert.equal(stock('p9400'),17);
 const invalid=await request(path,{action:'shipGroup',groupKey:'two-day',revision:2,shipQuantities:[{id:'p9400',qty:1}]},staffToken);assert.equal(invalid.status,400);assert.equal(stock('p9402'),16);
 const filled=await request(path,{action:'fulfillShortage',revision:2},staffToken);assert.equal(filled.status,200);assert.equal(filled.body.status,'picking');assert.equal(stock('p9400'),15);assert.equal(stock('p9402'),16);
 const last=await request(path,{action:'shipGroup',groupKey:'two-day',revision:3,shipQuantities:[{id:'p9402',qty:4}]},staffToken);assert.equal(last.status,200);assert.equal(last.body.status,'shipped');assert(last.body.shippedAt);assert.equal(last.body.total,580);assert.equal(stock('p9400'),15);assert.equal(stock('p9402'),16);assert(last.body.items.every(i=>i.shipmentConfirmedAt));assert.equal(model.shortageItems(last.body).length,0);
 const returned=await request(path,{action:'return',revision:4,items:[{id:'p9402',qty:1}]},staffToken);assert.equal(returned.status,200);assert.equal(stock('p9402'),17);
 const {buildBill}=await import('../../assets/billing-model.js');const bill=buildBill({person:{name:'分單測試',phone:''},date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),marketPrices:{},manualItems:[],rent:0,utilities:0},[last.body],[],[],[]);assert.equal(bill.goodsCents,58000);assert.equal(bill.orders.length,1);
});
test('先出兩天一次可先退麵腸，公司庫存預留仍保留，完成後不重複出貨或退款',async()=>{
 for(const [id,name,category]of [['p9410','公司商品','公司庫存'],['p9411','麵腸','兩天一次']])sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(id,JSON.stringify({id,name,category,storage:'乾貨',orderUnit:'包',customerUnit:'包'}),20,100,1,1,1,100);
 const response=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),channel:'order',name:'先出兩天測試',rentAmount:0,items:[{id:'p9410',qty:5,price:100,unit:'包'},{id:'p9411',qty:2,price:100,unit:'包'}]})}),db,config);assert.equal(response.status,201);const placed=await response.json(),path='staff/orders/'+placed.id;
 const first=await request(path,{action:'shipGroup',groupKey:'two-day',revision:1,shipQuantities:[{id:'p9411',qty:2}]},staffToken);assert.equal(first.status,200);assert.equal(first.body.status,'picking');
 const {stockOverview}=await import('../dist/test/stock.mjs'),overview=await stockOverview(db,new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}));const company=overview.products.find(p=>p.id==='p9410');assert.equal(company.reserved,5);assert.equal(company.available,15);assert.equal(company.physical,20);
 const ret=await request(path,{action:'return',revision:2,items:[{id:'p9411',qty:1}]},staffToken);assert.equal(ret.status,200);assert.equal(ret.body.status,'picking');assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9411').stock,19);
 assert.equal((await request(path,{action:'closeReturn',revision:3},staffToken)).status,200);
 const final=await request(path,{action:'shipGroup',groupKey:'company',revision:4,shipQuantities:[{id:'p9410',qty:5}]},staffToken);assert.equal(final.status,200);assert.equal(final.body.status,'shipped');assert.equal(final.body.total,700);assert.equal(final.body.returns[0].qty,1);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9411').stock,19);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9410').stock,15);
 const {buildBill}=await import('../../assets/billing-model.js');const bill=buildBill({person:{name:'先出兩天測試',phone:''},date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),marketPrices:{},manualItems:[],rent:0,utilities:0},[final.body],[],[],[]);assert.equal(bill.goodsCents,70000);assert.equal(bill.creditCents,10000);assert.equal(bill.payableCents,60000);
});


test('出貨超過七日仍可退，但未確認分單不能借用其他分單出貨狀態且不得超退',async()=>{
 const item={id:'p1',name:'麵腸',qty:3,price:40,unit:'包',shippedQty:3},now=new Date().toISOString(),expired=new Date(Date.now()-8*86400000).toISOString(),base={id:'return-window-expired',channel:'order',name:'期限測試',phone:'',createdAt:now,status:'shipped',shippedAt:expired,items:[item],returns:[],total:120,revision:1};
 sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(base.id,base.id,JSON.stringify(base),1);const stock=sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p1').stock;
 let revision=1;for(const [route,auth]of [['staff',staffToken],['admin',token]]){const result=await request(route+'/orders/'+base.id,{action:'return',revision,items:[{id:'p1',qty:1}]},auth);assert.equal(result.status,200);revision=result.body.revision;}
 assert.equal(sql.prepare('SELECT revision FROM order_records WHERE id=?').get(base.id).revision,3);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p1').stock,stock+2);
 const partial={...base,id:'return-unshipped-sibling',status:'picking',shippedAt:undefined,items:[{...item,shippedQty:undefined,picked:true},{id:'sibling',name:'其他貨',qty:1,shippedQty:1,shipmentConfirmedAt:now}]};sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(partial.id,partial.id,JSON.stringify(partial),1);const result=await request('staff/orders/'+partial.id,{action:'return',revision:1,items:[{id:'p1',qty:1}]},staffToken);assert.equal(result.status,400);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p1').stock,stock+2);
});


async function batchShip(groupKey,orders,adapter=db){const response=await handleBackstage(new Request('https://api.example.test/api/staff/shipping-batch',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify({groupKey,orders})}),adapter,config);return {status:response.status,body:await response.json()};}
async function placeBatchOrder(name,qty,ids=['p9500','p9501']){const response=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),channel:'order',name,rentAmount:0,items:ids.map(id=>({id,qty,price:40,unit:'包'}))})}),db,config);assert.equal(response.status,201);const result=await response.json(),row=sql.prepare('SELECT body,revision FROM order_records WHERE id=?').get(result.id);return {...JSON.parse(row.body),revision:row.revision};}
test('同批發人同日三單分類合併一次完成，少出回原單、先出一類後不吸收新補單且不重扣庫存',async()=>{
 for(const [id,name,category]of [['p9500','合併公司商品','公司庫存'],['p9501','合併麵腸','兩天一次']])sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(id,JSON.stringify({id,name,category,storage:'冷藏',orderUnit:'包',customerUnit:'包'}),100,40,1,1,1,40);
 const originals=[];for(const qty of [1,2,3])originals.push(await placeBatchOrder('合併三單',qty));const refs=quantities=>originals.map((order,index)=>({id:order.id,revision:order.revision,shipQuantities:[{id:'p9500',qty:quantities[index]}]})),stock=id=>sql.prepare('SELECT stock FROM inventory WHERE id=?').get(id).stock;
 assert.equal(stock('p9500'),94);const zero=await batchShip('company',refs([0,0,0]));assert.equal(zero.status,400,JSON.stringify(zero.body));assert.equal(stock('p9500'),94);const claims=sql.prepare('SELECT COUNT(*) n FROM billing_claims').get().n;
 const company=await batchShip('company',refs([1,1,0]));assert.equal(company.status,200);assert.equal(new Set(company.body.orders.map(order=>order.shippingBatchId)).size,1);assert(company.body.orders[0].shippingBatchId);assert(company.body.orders.every(order=>order.status==='picking'));assert.deepEqual(company.body.orders.map(order=>order.items[0].shippedQty),[1,1,0]);assert.equal(stock('p9500'),98);assert.equal(stock('p9501'),94);const overview=await stockOverview(db,new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'})),co=overview.products.find(p=>p.id==='p9500');assert.equal(co.physical,98);assert.equal(co.reserved,0);assert.equal(company.body.orders.reduce((sum,order)=>sum+order.items.filter(i=>i.id==='p9501'&&!i.shipmentConfirmedAt).reduce((n,i)=>n+i.qty,0),0),6);assert.deepEqual(company.body.orders.map(order=>order.total),[80,160,240]);assert.equal(sql.prepare('SELECT COUNT(*) n FROM billing_claims').get().n,claims);
 const late=await placeBatchOrder('合併三單',1),mixed=await batchShip('two-day',[{id:company.body.orders[0].id,revision:2,shipQuantities:[{id:'p9501',qty:1}]},{id:late.id,revision:1,shipQuantities:[{id:'p9501',qty:1}]}]);assert.equal(mixed.status,409);assert.equal(stock('p9501'),93);
 const other=await batchShip('two-day',company.body.orders.map((order,index)=>({id:order.id,revision:order.revision,shipQuantities:[{id:'p9501',qty:index+1}]})));assert.equal(other.status,200);assert(other.body.orders.every(order=>order.status==='shipped'));assert.equal(stock('p9501'),93);assert.equal((await batchShip('two-day',company.body.orders.map((order,index)=>({id:order.id,revision:order.revision,shipQuantities:[{id:'p9501',qty:index+1}]})))).status,409);assert.equal(stock('p9501'),93);
 const returned=await request('staff/orders/'+other.body.orders[1].id,{action:'return',revision:other.body.orders[1].revision,items:[{id:'p9501',qty:1}]},staffToken);assert.equal(returned.status,200);assert.equal(stock('p9501'),94);assert.equal(returned.body.items[0].shippedQty,1);assert.equal(returned.body.returns.length,1);
});
test('合併出貨拒絕跨人跨日重複單，任何一單在寫入前衝突時全部回滾，不會部分完成',async()=>{
 const first=await placeBatchOrder('合併衝突',2,['p9500']),second=await placeBatchOrder('合併衝突',2,['p9500']),stranger=await placeBatchOrder('其他批發人',1,['p9500']),entry=order=>({id:order.id,revision:1,shipQuantities:[{id:'p9500',qty:1}]}),before=sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9500').stock;
 assert.equal((await batchShip('company',[entry(first),entry(first)])).status,400);assert.equal((await batchShip('company',[entry(first),entry(stranger)])).status,400);
 const old={...second,id:'batch-other-day',createdAt:new Date(Date.now()-2*86400000).toISOString()};sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(old.id,old.id,JSON.stringify(old),1);const crossDate=await batchShip('company',[entry(first),entry(old)]);assert.equal(crossDate.status,400,JSON.stringify(crossDate.body));
 let injected=false;const conflicting={...db,async batch(statements){if(!injected){injected=true;sql.prepare('UPDATE order_records SET revision=revision+1 WHERE id=?').run(second.id);}return db.batch(statements);}};
 const result=await batchShip('company',[entry(first),entry(second)],conflicting);assert.equal(result.status,409);assert(injected);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9500').stock,before);assert.equal(sql.prepare('SELECT revision FROM order_records WHERE id=?').get(first.id).revision,1);assert.equal(JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(first.id).body).status,'new');assert.equal(JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(second.id).body).status,'new');
});


test('每單後台備註只允許後台管理員儲存，員工所有讀取與出貨回應均不洩漏，備份可保存',async()=>{
 sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run('p9700',JSON.stringify({id:'p9700',name:'備註測試商品',category:'公司庫存',storage:'乾貨',orderUnit:'包',customerUnit:'包'}),30,40,1,1,1,40);
 const order=await placeBatchOrder('備註隱私測試',2,['p9700']),path='admin/orders/'+order.id,secret='只有後台看得到的內部文字',body={action:'saveAdminNote',revision:1,previousNote:'',note:secret},stock=sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9700').stock;
 assert.equal((await request('staff/orders/'+order.id,body,staffToken)).status,403);assert.equal((await request('staff/orders/'+order.id,body,token)).status,403);assert.equal((await request(path,{...body,note:'x'.repeat(2001)},token)).status,400);const saved=await request(path,body,token);assert.equal(saved.status,200);assert.equal(saved.body.adminNote,secret);assert.equal(saved.body.note,order.note||'');assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9700').stock,stock);
 const get=async(path,auth)=>{const response=await handleBackstage(new Request('https://api.example.test/api/'+path,{headers:{Authorization:'Bearer '+auth}}),db,config);return {status:response.status,body:await response.json()};};
 const admin=await get('admin/orders',token);assert.equal(admin.body.find(o=>o.id===order.id).adminNote,secret);assert.equal((await get('admin/orders',staffToken)).status,401);
 for(const [route,auth]of [['staff/orders',staffToken],['staff/my-orders',staffToken],['staff/orders',token]]){const result=await get(route,auth);assert.equal(result.status,200);assert(!JSON.stringify(result.body).includes('adminNote'));assert(!JSON.stringify(result.body).includes(secret));}
 const picked=await request('staff/orders/'+order.id,{action:'pick',revision:2,itemId:'p9700',qty:2,picked:true},staffToken);assert.equal(picked.status,200);assert(!('adminNote' in picked.body));
 const changed=await request(path,{action:'saveAdminNote',revision:2,previousNote:secret,note:secret+'更新'},token);assert.equal(changed.status,200);assert.equal(changed.body.revision,4);const stale=await request(path,{action:'saveAdminNote',revision:2,previousNote:secret,note:'覆蓋別人的備註'},token);assert.equal(stale.status,409);assert.equal(JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(order.id).body).adminNote,secret+'更新');
 const snapshot=await snapshotDatabase(db);assert(snapshot.tables.order_records.rows.some(row=>row.id===order.id&&JSON.parse(row.body).adminNote===secret+'更新'));
 const another=await placeBatchOrder('備註隱私測試',1,['p9700']),shipped=await batchShip('company',[{id:order.id,revision:4,shipQuantities:[{id:'p9700',qty:2}]},{id:another.id,revision:1,shipQuantities:[{id:'p9700',qty:1}]}]);assert.equal(shipped.status,200);assert(!JSON.stringify(shipped.body).includes('adminNote'));assert(!JSON.stringify(shipped.body).includes(secret));assert.equal(JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(order.id).body).adminNote,secret+'更新');
 const cleared=await request(path,{action:'saveAdminNote',revision:5,previousNote:secret+'更新',note:''},token);assert.equal(cleared.status,200);assert.equal(cleared.body.adminNote,'');assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get('p9700').stock,27);
});


test('布雞送單即自動出貨且混單只扣一次；麻辣臭豆腐獨立手動確認，不被每日叫貨自動帶出',async()=>{
 for(const [id,name,category,unit]of [['p218','布雞','兩天一次','條'],['p222','麻辣臭豆腐','每日叫貨','籃(18包)'],['p9800','混單公司商品','公司庫存','包'],['p9801','白豆腐','每日叫貨','板']])sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(id,JSON.stringify({id,name,category,storage:'冷藏',orderUnit:unit,customerUnit:unit}),100,40,1,1,1,40);
 const post=async(name,items)=>{const response=await handleBackstage(new Request('https://api.example.test/api/orders',{method:'POST',headers:{Authorization:'Bearer '+staffToken,'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),channel:'order',name,rentAmount:0,items})}),db,config);assert.equal(response.status,201);const data=await response.json(),row=sql.prepare('SELECT body,revision FROM order_records WHERE id=?').get(data.id);return {...JSON.parse(row.body),revision:row.revision};},entry=(id,qty,unit)=>({id,qty,unit,price:40}),stock=id=>sql.prepare('SELECT stock FROM inventory WHERE id=?').get(id).stock;
 const only=await post('布雞專單',[entry('p218',4,'條')]);assert.equal(only.status,'shipped');assert.equal(only.items[0].shippedQty,4);assert(only.items[0].automaticShipment);assert.equal(stock('p218'),96);
 const mixed=await post('布雞混單',[entry('p218',3,'條'),entry('p9800',2,'包')]),second=await post('布雞混單',[entry('p218',1,'條'),entry('p9800',1,'包')]);assert.equal(mixed.status,'new');assert.equal(mixed.items[0].shippedQty,3);assert.equal(mixed.items[1].picked,false);assert.equal(stock('p218'),92);const merged=await batchShip('company',[{id:mixed.id,revision:1,shipQuantities:[{id:'p9800',qty:2}]},{id:second.id,revision:1,shipQuantities:[{id:'p9800',qty:1}]}]);assert.equal(merged.status,200);assert(merged.body.orders.every(order=>order.status==='shipped'));assert.equal(stock('p218'),92);assert.equal(stock('p9800'),97);
 const tofu=await post('麻辣專單',[entry('p222',2,'籃(18包)')]);assert.equal(tofu.status,'new');assert.equal(tofu.items[0].picked,false);assert.equal(tofu.items[0].shippedQty,undefined);const shipped=await request('staff/orders/'+tofu.id,{action:'shipGroup',groupKey:'spicy-tofu',revision:1,shipQuantities:[{id:'p222',qty:2}]},staffToken);assert.equal(shipped.status,200);assert.equal(shipped.body.status,'shipped');assert.equal(shipped.body.items[0].shippedQty,2);assert.equal(stock('p222'),98);
 const daily=await post('每日與麻辣混單',[entry('p222',1,'籃(18包)'),entry('p9801',2,'板')]);assert.equal(daily.status,'new');const confirmed=await request('staff/orders/'+daily.id,{action:'shipGroup',groupKey:'spicy-tofu',revision:1,shipQuantities:[{id:'p222',qty:1}]},staffToken);assert.equal(confirmed.status,200);assert.equal(confirmed.body.status,'shipped');assert(confirmed.body.items.every(item=>item.shippedQty===item.qty));assert.equal(stock('p222'),97);assert.equal(stock('p9801'),98);
});


test('同人當日三張訂單只收指定原單，抵扣不重複、電費與員工付款狀態各自獨立',async()=>{
 const date='2026-12-06',person={name:'逐單收款測試',phone:''},records=Array.from({length:3},(_,i)=>({id:'per-order-'+i,...person,orderedBy:'staff@example.test',channel:'order',createdAt:date+'T01:00:00+08:00',status:'new',revision:1,total:2000,items:[{id:'fee-electricity',name:'電費',category:'額外費用',custom:true,qty:1,price:2000,unit:'筆'}],returns:i===0?[{id:'fee-electricity',name:'電費',qty:0.25,price:2000,unit:'筆',returnedAt:date+'T02:00:00+08:00'}]:[]}));
 for(const o of records)sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(o.id,'request-'+o.id,JSON.stringify(o),1);
 const revision=()=>sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision;
 const post=body=>handleBackstage(new Request('https://api.example.test/api/admin/billing/collect',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({person,date,rent:0,utilities:0,manualItems:[],marketPrices:{},orderRevisions:records.map(o=>({id:o.id,revision:o.revision})),revision:revision(),requestId:crypto.randomUUID(),...body})}),db,config);
 assert.equal((await post({})).status,400);assert.equal((await post({orderIds:['per-order-0','per-order-1']})).status,400);assert.equal((await post({orderIds:['another-person']})).status,400);
 const first=await post({orderIds:['per-order-0']});assert.equal(first.status,200);const b=await first.json();assert.deepEqual(b.orders.map(o=>o.id),['per-order-0']);assert.equal(b.creditCents,50000);assert.equal(b.payableCents,150000);
 assert.equal((await post({orderIds:['per-order-0']})).status,400);
 const second=await post({orderIds:['per-order-1']});assert.equal(second.status,200);assert.equal((await second.json()).creditCents,0);assert.equal(sql.prepare('SELECT invoice_id FROM billing_claims WHERE order_id=?').get('per-order-2'),undefined);
 const mine=await handleBackstage(new Request('https://api.example.test/api/staff/my-orders',{headers:{Authorization:'Bearer '+staffToken}}),db,config),own=await mine.json();assert.equal(own.find(o=>o.id==='per-order-0').paymentStatus,'paid');assert.equal(own.find(o=>o.id==='per-order-1').paymentStatus,'paid');assert.notEqual(own.find(o=>o.id==='per-order-2').paymentStatus,'paid');
});


test('員工退貨未結帳也立即產生抵扣，跨原單收款與稍後收原退貨單不重複使用',async()=>{
 const {returnCredits}=await import('../../assets/billing-model.js'),person={name:'退貨立即抵扣測試',phone:''},date='2026-12-06',source={id:'return-before-bill',...person,channel:'order',orderedBy:'staff@example.test',createdAt:date+'T01:00:00+08:00',status:'shipped',revision:1,shortagePolicy:'backorder',total:720,items:[{id:'p1',name:'麵腸',qty:4,shippedQty:4,price:180,unit:'包',shipmentConfirmedAt:date+'T02:00:00+08:00'}],returns:[]},next={...source,id:'return-credit-next',status:'new',total:200,items:[{id:'fee-electricity',name:'電費',qty:2,price:100,unit:'筆',custom:true}],returns:[]};
 for(const o of [source,next])sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(o.id,'request-'+o.id,JSON.stringify(o),1);
 const post=async(path,body,auth=token)=>handleBackstage(new Request('https://api.example.test/api/'+path,{method:path.includes('/orders/')?'PATCH':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);
 const returned=await post('staff/orders/'+source.id,{action:'return',revision:1,items:[{id:'p1',qty:2}]},staffToken);assert.equal(returned.status,200);const updated=await returned.json();assert.equal(updated.returns.length,1);assert.equal(returnCredits([updated],[],person)[0].remainingCents,36000);
 const collect=orderId=>post('admin/billing/collect',{person,date,orderIds:[orderId],rent:0,utilities:0,manualItems:[],marketPrices:{},revision:sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision,orderRevisions:[{id:source.id,revision:updated.revision},{id:next.id,revision:1}],requestId:crypto.randomUUID()});
 const first=await collect(next.id);assert.equal(first.status,200);const a=await first.json();assert.equal(a.creditCents,0);assert.equal(a.payableCents,20000);
 const second=await collect(source.id);assert.equal(second.status,200);const b=await second.json();assert.equal(b.creditCents,36000);assert.equal(b.payableCents,36000);assert.equal(returnCredits([updated,next],[a,b],person)[0].remainingCents,0);
});


test('員工獎金API分列原額與退貨淨額並依退貨月份扣除，顯示改動不影響原訂單或收款記錄',async()=>{
 const get=()=>handleBackstage(new Request('https://api.example.test/api/staff/account-summary?month=2026-11',{headers:{Authorization:'Bearer '+staffToken}}),db,config);const before=await(await get()).json();
 const o={id:'bonus-net-return',name:'獎金退貨測試',phone:'',orderedBy:'staff@example.test',channel:'order',createdAt:'2026-11-01T00:00:00Z',status:'returned',revision:1,total:180000,items:[{id:'n',name:'麵腸',qty:1000,price:180,category:'兩天一次',unit:'包'}],returns:[{id:'n',name:'麵腸',qty:10,price:180,returnedAt:'2026-12-06T00:00:00Z'}]};sql.prepare('INSERT INTO order_records VALUES(?,?,?,?)').run(o.id,'request-'+o.id,JSON.stringify(o),1);
 const response=await get();assert.equal(response.status,200);const after=await response.json();assert.equal(after.bonus.grossCents-before.bonus.grossCents,18000000);assert.equal(after.bonus.returnCents-before.bonus.returnCents,0);assert.equal(after.bonus.amountCents-before.bonus.amountCents,18000000);assert.equal(JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(o.id).body).total,180000);
});


test('跨日批次收款原子完成，退貨抵扣只用一次，重送與金額版本錯誤不重複收款',async()=>{
 const {planCollection}=await import('../../assets/billing-collection.js'),person={name:'批次收款測試',phone:''},records=[1,2,3].map((n)=>({id:'collect-many-'+n,...person,orderedBy:'staff@example.test',channel:'order',createdAt:`2026-12-0${n}T00:00:00+08:00`,status:'shipped',shortagePolicy:'backorder',revision:1,total:100,items:[{id:'n',name:'麵腸',qty:1,shippedQty:1,price:100,unit:'包'}],returns:n===1?[{id:'n',name:'麵腸',qty:.5,price:100,unit:'包',returnedAt:'2026-12-04T00:00:00Z'}]:[]}));
 for(const o of records)sql.prepare('INSERT INTO order_records VALUES(?,?,?,1)').run(o.id,'request-'+o.id,JSON.stringify(o));const orderIds=records.map(o=>o.id),preview=planCollection({orderIds},records,[],[]),revision=()=>sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision,body={orderIds,marketPrices:{},orderRevisions:records.map(o=>({id:o.id,revision:1})),expectedPayableCents:preview.payableCents,requestId:crypto.randomUUID(),revision:revision()};
 const post=(body,auth=token,adapter=db)=>handleBackstage(new Request('https://api.example.test/api/admin/billing/collect-batch',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),adapter,config);
 assert.equal((await post(body,staffToken)).status,401);assert.equal((await post({...body,expectedPayableCents:1})).status,409);
 const response=await post(body);assert.equal(response.status,200);const result=await response.json();assert.equal(result.bills.length,3);assert.equal(result.payableCents,25000);assert.equal(result.creditCents,5000);assert(result.bills.every(b=>b.paidAt&&b.orders.length===1));assert.equal(result.bills.reduce((s,b)=>s+b.credits.reduce((n,c)=>n+c.appliedCents,0),0),5000);assert.equal((await post(body)).status,409);assert.equal((await post({...body,revision:revision(),requestId:crypto.randomUUID()})).status,400);
 const fresh=records.map((o,i)=>({...o,id:'rollback-many-'+i,name:'批次回滾測試',returns:[]}));for(const o of fresh)sql.prepare('INSERT INTO order_records VALUES(?,?,?,1)').run(o.id,'request-'+o.id,JSON.stringify(o));
 const requestId=crypto.randomUUID(),collision={...result.bills[0],id:requestId+'-1',person:{name:'其他人',phone:''},orders:[],credits:[],lines:[]};sql.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(collision.id,JSON.stringify(collision));const before=revision();
 const failed=await post({orderIds:fresh.map(o=>o.id),orderRevisions:fresh.map(o=>({id:o.id,revision:1})),marketPrices:{},expectedPayableCents:30000,revision:before,requestId});assert.equal(failed.status,409);assert.equal(revision(),before);assert.equal(sql.prepare('SELECT id FROM billing_invoices WHERE id=?').get(requestId+'-0'),undefined);for(const o of fresh)assert.equal(sql.prepare('SELECT invoice_id FROM billing_claims WHERE order_id=?').get(o.id),undefined);
});

test('管理員手動補登歷史金額：原日期計獎金並待收款、無庫存與出貨影響、重送不重複、員工無權補登',async()=>{
 const post=(body,auth=token)=>handleBackstage(new Request('https://api.example.test/api/admin/manual-orders',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config),getPeople=()=>handleBackstage(new Request('https://api.example.test/api/admin/manual-orders/people',{headers:{Authorization:'Bearer '+token}}),db,config);
 const people=await(await getPeople()).json(),person=people.find(p=>p.email==='staff@example.test');assert(person);const inventory=JSON.stringify(sql.prepare('SELECT * FROM inventory ORDER BY id').all()),profiles=JSON.stringify(sql.prepare('SELECT * FROM staff_profiles ORDER BY email').all()),events=sql.prepare('SELECT COUNT(*) n FROM stock_events').get().n,body={person,date:'2026-10-12',amount:12345.67,requestId:crypto.randomUUID()};
 assert.equal((await post(body,staffToken)).status,401);assert.equal((await post({...body,date:'2026-02-30'})).status,400);assert.equal((await post({...body,date:'2099-01-01'})).status,400);assert.equal((await post({...body,amount:-1})).status,400);assert.equal((await post({...body,person:{...person,email:'spoof@example.test'}})).status,409);
 const response=await post(body);assert.equal(response.status,201);const o=await response.json();assert.equal(o.total,12345.67);assert.equal(o.manualAmountOnly,true);assert.equal(o.orderedBy,person.email);assert.equal(o.status,'shipped');assert.equal(o.createdAt,'2026-10-12T00:00:00+08:00');assert.equal(o.items.length,1);assert.equal(o.items[0].custom,true);assert.equal((await post(body)).status,200);assert.equal((await(await post(body)).json()).id,o.id);assert.equal((await post({...body,amount:999})).status,409);
 assert.equal(JSON.stringify(sql.prepare('SELECT * FROM inventory ORDER BY id').all()),inventory);assert.equal(JSON.stringify(sql.prepare('SELECT * FROM staff_profiles ORDER BY email').all()),profiles);assert.equal(sql.prepare('SELECT COUNT(*) n FROM stock_events').get().n,events);
 const {bonusSummary,defaultBonusSettings}=await import('../../assets/bonus-model.js'),{planCollection}=await import('../../assets/billing-collection.js');assert.equal(bonusSummary([o],[],defaultBonusSettings(),{from:'2026-10-01',to:'2026-10-31'}).amountCents,1234567);const plan=planCollection({orderIds:[o.id]},[o],[],[]);assert.equal(plan.payableCents,1234567);
 const own=await handleBackstage(new Request('https://api.example.test/api/staff/my-orders',{headers:{Authorization:'Bearer '+staffToken}}),db,config);assert.equal((await own.json()).find(i=>i.id===o.id).paymentStatus,'unpaid');
 const {analyze}=await import('../../assets/metrics.js');assert.equal(analyze([o]).revenue,12345.67);assert.equal(analyze([o]).qty,0);assert.equal(analyze([o],{excludeFees:true}).rows.length,0);
});


test('員工可自行輸入柱錢，固定額外費用一筆，可批次收款且不計商品叫貨量、補貨獎金與電費',async()=>{
 const post=(path,body,auth=token)=>handleBackstage(new Request('https://api.example.test/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config),item={id:'fee-pillar',name:'柱錢',custom:true,qty:1,price:800,unit:'筆'},payload={requestId:crypto.randomUUID(),channel:'order',name:'柱錢測試',rentAmount:0,items:[item]},inventory=JSON.stringify(sql.prepare('SELECT * FROM inventory ORDER BY id').all());
 for(const bad of [{price:-1},{price:1.5},{qty:2},{unit:'包'},{name:'錯誤費用'}])assert.equal((await post('orders',{...payload,requestId:crypto.randomUUID(),items:[{...item,...bad}]},staffToken)).status,400);
 const placed=await post('orders',payload,staffToken);assert.equal(placed.status,201);const receipt=await placed.json(),stored=JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(receipt.id).body);assert.equal(stored.items[0].fee,true);assert.equal(stored.items[0].category,'額外費用');assert.equal(stored.total,800);assert.equal(JSON.stringify(sql.prepare('SELECT * FROM inventory ORDER BY id').all()),inventory);
 const {pillarRows}=await import('../../assets/pillar-model.js'),{electricityRows}=await import('../../assets/electricity-model.js'),{bonusSummary,defaultBonusSettings}=await import('../../assets/bonus-model.js'),{summarizeDaily}=await import('../../assets/daily-summary-model.js'),{billingDay}=await import('../../assets/billing-model.js');const date=billingDay(stored.createdAt),month=date.slice(0,7);assert.equal(pillarRows([stored],[],month)[0].pendingCents,80000);assert.equal(bonusSummary([stored],[],defaultBonusSettings()).amountCents,0);assert.equal(summarizeDaily([stored],[],[],{date}).rows.length,0);
 const paid=await post('admin/billing/collect-batch',{revision:sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision,requestId:crypto.randomUUID(),orderIds:[stored.id],orderRevisions:[{id:stored.id,revision:1}],marketPrices:{},expectedPayableCents:80000});assert.equal(paid.status,200);const result=await paid.json(),summary=pillarRows([stored],result.bills,month)[0];assert.equal(summary.totalCents,80000);assert.equal(summary.paidCents,80000);assert.equal(summary.pendingCents,0);assert.equal(summary.records.length,1);assert.equal(electricityRows([stored],result.bills,month)[0].paidCents,0);
});

test('批發人獨立麵腸退貨無原單上限，重送不重複回補，立即抵扣與按退貨月份扣獎金',async()=>{
 const local=new DatabaseSync(':memory:');for(const name of readdirSync('../hosting/drizzle').filter(n=>n.endsWith('.sql')).sort())local.exec(readFileSync('../hosting/drizzle/'+name,'utf8'));const adapter=wrap(local);
 for(const row of sql.prepare('SELECT * FROM api_grants').all())local.prepare('INSERT INTO api_grants(hash,expires,provider,subject,email,audience) VALUES(?,?,?,?,?,?)').run(row.hash,row.expires,row.provider,row.subject,row.email,row.audience);
 local.prepare('INSERT INTO staff_members VALUES(?,?)').run('staff@example.test','2026-11-01');local.prepare('INSERT INTO staff_profiles VALUES(?,?,?)').run('staff@example.test','獨立退貨人','2026-11-01');
 local.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run('no-original-noodle',JSON.stringify({name:'麵腸',category:'公司庫存',orderUnit:'5斤'}),10,180,1,1,1,180);
 async function call(path,body,auth=staffToken,dbAdapter=adapter){const response=await handleBackstage(new Request('https://api.example.test/api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+auth,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),dbAdapter,config);return {status:response.status,body:await response.json()};}
 assert.equal((await call('staff/returns/form',null,'bad')).status,401);const form=await call('staff/returns/form');assert.equal(form.status,200);const person=form.body.people.find(p=>p.email==='staff@example.test');assert(person);assert.equal(form.body.product.unit,'包');assert.equal(form.body.product.inventoryUnit,'5斤');
 const body={requestId:crypto.randomUUID(),person,qty:25,date:'2026-11-10',expectedUnitPriceCents:18000};
 for(const invalid of [{qty:0},{qty:2.5},{date:'2099-01-01'},{date:'2026-02-30'}])assert.equal((await call('staff/returns',{...body,...invalid})).status,400);
 assert.equal((await call('staff/returns',{...body,expectedUnitPriceCents:1})).status,409);assert.equal((await call('staff/returns',{...body,person:{...person,email:'someone@example.test'}})).status,409);
 const created=await call('staff/returns',body);assert.equal(created.status,201);assert.equal(created.body.amountCents,450000);assert.equal(local.prepare('SELECT stock FROM inventory').get().stock,35);assert.equal(local.prepare('SELECT COUNT(*) n FROM order_records').get().n,0);
 assert.equal((await call('staff/returns',body)).status,200);assert.equal(local.prepare('SELECT stock FROM inventory').get().stock,35);assert.equal((await call('staff/returns',{...body,qty:26})).status,409);
 const own=await call('staff/returns');assert.equal(own.body.length,1);assert.equal(own.body[0].createdBy,undefined);assert.equal(own.body[0].requestFingerprint,undefined);assert.equal((await call('staff/returns',null,token)).body.length,0);
 const nov=await call('staff/account-summary?month=2026-11'),dec=await call('staff/account-summary?month=2026-12');assert.equal(nov.body.bonus.returnCents,450000);assert.equal(nov.body.bonus.grossCents,0);assert.equal(dec.body.bonus.returnCents,0);
 const {returnCredits}=await import('../../assets/billing-model.js');const credit=returnCredits([],[],person,[],[created.body]);assert.equal(credit.length,1);assert.equal(credit[0].remainingCents,450000);assert.equal(returnCredits([], [{person,lines:[],orders:[],credits:[{key:credit[0].key,appliedCents:450000}]}],person,[],[created.body])[0].remainingCents,0);
 const snapshot=await snapshotDatabase(adapter),restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(snapshot));assert.equal(restored.prepare('SELECT COUNT(*) n FROM billing_manual_returns').get().n,1);
 const conflictBody={...body,requestId:crypto.randomUUID(),qty:1};let injected=false;const conflicting={...adapter,async batch(statements){if(statements.length>3&&!injected){injected=true;local.prepare('UPDATE inventory SET revision=revision+1').run();}return adapter.batch(statements);}};assert.equal((await call('staff/returns',conflictBody,staffToken,conflicting)).status,409);assert.equal(local.prepare('SELECT stock FROM inventory').get().stock,35);assert.equal(local.prepare('SELECT COUNT(*) n FROM billing_manual_returns').get().n,1);
});

test('退貨可更正至零或增加，已抵扣原收款同步更正並保留實收與待核對差額，版本衝突不重扣庫存',async()=>{
 const p='correction-noodle';sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(p,JSON.stringify({name:'麵腸',category:'公司庫存',orderUnit:'包'}),10,180,1,1,1,180);
 const o={id:'return-correction-order',channel:'order',orderedBy:'staff@example.test',name:'更正退貨測試',phone:'',createdAt:'2026-11-01T00:00:00Z',status:'returned',archivedAt:'now',total:1800,revision:1,items:[{id:p,name:'麵腸',qty:10,shippedQty:10,price:180,unit:'包'}],returns:[{id:p,name:'麵腸',qty:3,price:180,unit:'包',returnedAt:'2026-12-05T00:00:00Z'}]};sql.prepare('INSERT INTO order_records VALUES(?,?,?,1)').run(o.id,'request-'+o.id,JSON.stringify(o));const key=o.id+':0',bill={id:'correction-invoice',person:o,date:'2026-11-01',createdAt:'2026-12-05T00:00:00Z',paidAt:'2026-12-05T00:00:00Z',orders:[{id:o.id}],lines:[{orderId:o.id,id:p,grossCents:180000,unitPriceCents:18000}],manualItems:[],chargesCents:180000,creditCents:54000,payableCents:126000,credits:[{key,orderId:o.id,qty:3,appliedCents:54000}],carryCents:0};sql.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(bill.id,JSON.stringify(bill));
 const post=(body,auth=token,adapter=db)=>handleBackstage(new Request('https://api.example.test/api/admin/returns/edit',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),adapter,config),body={orderId:o.id,index:0,revision:1,qty:1,adjustStock:true};
 assert.equal((await post(body,staffToken)).status,401);assert.equal((await post({...body,qty:-1})).status,400);assert.equal((await post(body)).status,200);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(p).stock,8);const updated=JSON.parse(sql.prepare('SELECT body FROM billing_invoices WHERE id=?').get(bill.id).body);assert.equal(updated.payableCents,162000);assert.equal(updated.collectedCents,126000);assert.equal(updated.paymentNeedsReview,true);assert.equal(updated.credits[0].appliedCents,18000);assert.equal((await post(body)).status,409);
 assert.equal((await post({...body,revision:2,qty:0})).status,200);const zero=JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(o.id).body);assert.equal(zero.returns[0].qty,0);assert.equal(zero.status,'shipped');assert.equal(zero.total,1800);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(p).stock,7);
 assert.equal((await post({...body,revision:3,qty:50,adjustStock:false})).status,200);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(p).stock,7);const large=JSON.parse(sql.prepare('SELECT body FROM billing_invoices WHERE id=?').get(bill.id).body);assert.equal(large.payableCents,0);assert.equal(large.creditCents,180000);
 const revision=sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision;const confirmation=await handleBackstage(new Request('https://api.example.test/api/admin/billing/confirm-correction',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({invoiceId:bill.id,revision,requestId:crypto.randomUUID()})}),db,config);assert.equal(confirmation.status,200);assert.equal((await confirmation.json()).paymentNeedsReview,false);
});

test('柱錢建立後不跟隨原單軟刪除或永久刪除，專區按鈕只刪除獨立柱錢紀錄',async()=>{
 const post=(path,body)=>handleBackstage(new Request('https://api.example.test/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);
 const placed=await post('orders',{requestId:crypto.randomUUID(),channel:'order',name:'獨立柱錢刪除測試',rentAmount:0,items:[{id:'fee-pillar',name:'柱錢',custom:true,qty:1,price:300,unit:'筆'}]});assert.equal(placed.status,201);const o=await placed.json(),id='order:'+o.id;assert.equal(JSON.parse(sql.prepare('SELECT body FROM pillar_records WHERE id=?').get(id).body).amountCents,30000);
 const deleted=await request('admin/orders/'+o.id,{action:'delete',revision:sql.prepare('SELECT revision FROM order_records WHERE id=?').get(o.id).revision});assert.equal(deleted.status,200);assert(sql.prepare('SELECT body FROM pillar_records WHERE id=? AND deleted_at IS NULL').get(id));
 const purged=await request('admin/orders/'+o.id,{action:'purge',revision:deleted.body.revision,confirmPermanent:true,billingRevision:sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision});assert.equal(purged.status,200);assert(sql.prepare('SELECT body FROM pillar_records WHERE id=?').get(id));
 const revision=sql.prepare("SELECT revision FROM billing_state WHERE id='main'").get().revision;assert.equal((await post('admin/billing/delete-pillar',{recordId:id,revision,requestId:crypto.randomUUID()})).status,200);assert(sql.prepare('SELECT deleted_at FROM pillar_records WHERE id=?').get(id).deleted_at);
});

test('財務費用限定管理員，可新增更正與刪除，拒絕無效金額日期及舊版本，備份可還原',async()=>{
 const call=async(method,body,auth=token)=>{const r=await handleBackstage(new Request('https://api.example.test/api/admin/finance?month=2026-12',{method,headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),db,config);return {status:r.status,body:await r.json()};};const body={id:crypto.randomUUID(),kind:'cost',name:'麵腸進貨成本',date:'2026-12-01',amount:1234.56};assert.equal((await call('POST',body,staffToken)).status,401);for(const bad of [{amount:0},{amount:-1},{amount:1.001},{kind:'income'},{date:'2026-02-30'}])assert.equal((await call('POST',{...body,...bad})).status,400);
 const created=await call('POST',body);assert.equal(created.status,200);assert.equal(created.body.amountCents,123456);assert.equal((await call('POST',body)).body.revision,1);assert.equal((await call('POST',{...body,revision:1,amount:2000})).body.revision,2);assert.equal((await call('POST',{...body,revision:1,amount:999})).status,409);assert((await call('GET')).body.some(e=>e.id===body.id));
 const snap=await snapshotDatabase(db),restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(snap));assert(restored.prepare('SELECT body FROM finance_entries WHERE id=?').get(body.id));assert(restored.prepare('SELECT COUNT(*) n FROM pillar_records').get().n>0);assert.equal((await call('POST',{id:body.id,action:'delete',revision:2})).status,200);assert((await call('GET')).body.find(e=>e.id===body.id).deletedAt);
});

test('舊柱錢回填為獨立紀錄，已收款優先且重跑不復活手動刪除的專區紀錄',()=>{
 const local=new DatabaseSync(':memory:');for(const name of readdirSync('../hosting/drizzle').filter(n=>n.endsWith('.sql')&&!n.startsWith('0014_')).sort())local.exec(readFileSync('../hosting/drizzle/'+name,'utf8'));
 const o={id:'old-pillar',name:'舊柱錢',phone:'',orderedBy:'a@example.test',createdAt:'2026-12-05T16:00:00Z',items:[{id:'fee-pillar',name:'柱錢',qty:1,price:500}],deletedAt:'now'};local.prepare('INSERT INTO order_records VALUES(?,?,?,1)').run(o.id,'old-request',JSON.stringify(o));const bill={id:'paid-pillar',person:{name:o.name,phone:''},date:'2026-12-06',paidAt:'2026-12-06T01:00:00Z',lines:[{id:'fee-pillar',orderId:o.id,grossCents:50000}]};local.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(bill.id,JSON.stringify(bill));const migration=readFileSync('../hosting/drizzle/0014_finance_pillar.sql','utf8');local.exec(migration);const entry=JSON.parse(local.prepare('SELECT body FROM pillar_records').get().body);assert.equal(entry.paid,1);assert.equal(entry.amountCents,50000);assert.equal(entry.person.name,o.name);assert.equal(entry.date,'2026-12-06');assert.equal(local.prepare('SELECT COUNT(*) n FROM pillar_records').get().n,1);local.prepare("UPDATE pillar_records SET deleted_at='hidden'").run();local.exec(migration);assert.equal(local.prepare('SELECT deleted_at FROM pillar_records').get().deleted_at,'hidden');
});

test('員工獨立麵腸退貨可由管理員改少或取消，金額庫存同步且舊版本不能重複調整',async()=>{
 const id='edit-independent-return',productId='independent-edit-noodle';sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(productId,JSON.stringify({name:'麵腸',category:'公司庫存',orderUnit:'包'}),100,180,1,1,1,180);const record={id,source:'staff-return',person:{name:'獨立退貨更正',phone:''},orderedBy:'staff@example.test',productId,qty:5,unit:'包',name:'麵腸',unitPriceCents:18000,amountCents:90000,date:'2026-12-05'};sql.prepare('INSERT INTO billing_manual_returns VALUES(?,?)').run(id,JSON.stringify(record));
 const post=async body=>{const r=await handleBackstage(new Request('https://api.example.test/api/admin/returns/edit',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);return {status:r.status,body:await r.json()};};const body={returnId:id,previousQty:5,previousEditedAt:null,qty:2,adjustStock:true};assert.equal((await post(body)).status,200);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(productId).stock,97);const edited=JSON.parse(sql.prepare('SELECT body FROM billing_manual_returns WHERE id=?').get(id).body);assert.equal(edited.amountCents,36000);assert.equal((await post(body)).status,409);assert.equal((await post({...body,previousQty:2,previousEditedAt:edited.editedAt,qty:0})).status,200);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(productId).stock,95);assert.equal(JSON.parse(sql.prepare('SELECT body FROM billing_manual_returns WHERE id=?').get(id).body).amountCents,0);
});

test('商品成本允許分錢與零成本，舊客戶端不清掉成本，成本僅管理員可讀且備份可還原',async()=>{
 const call=async(path,method,body,auth=token)=>{const r=await handleBackstage(new Request('https://api.example.test/api/'+path,{method,headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),db,config);return {status:r.status,body:await r.json()};};const product={name:'私有成本商品',category:'公司庫存',type:'其他',storage:'乾貨',image:'',price:100,orderPrice:90,orderUnit:'包',customerUnit:'包',stock:10,orderVisible:true,customerVisible:true,costCents:1234};
 for(const costCents of [-1,1.5,1e10+1,'1234'])assert.equal((await call('admin/products','POST',{...product,costCents})).status,400);assert.equal((await call('admin/products','POST',product,staffToken)).status,401);const created=await call('admin/products','POST',product);assert.equal(created.status,201);const id=created.body.id;assert.equal(created.body.costCents,1234);
 const old={...created.body};delete old.costCents;const updated=await call('admin/products/'+id,'PATCH',old);assert.equal(updated.status,200);assert.equal(updated.body.costCents,1234);assert.equal((await call('admin/products/'+id,'PATCH',{...updated.body,costCents:0})).body.costCents,0);
 for(const channel of ['order','customer']){const publicList=await call('products?channel='+channel,'GET',null,staffToken);assert.equal(publicList.status,200);const own=publicList.body.find(p=>p.id===id);assert(own);assert.equal(own.costCents,undefined);assert(!JSON.stringify(publicList.body).includes('costCents'));}
 const stock=await call('staff/stock?date=2026-12-06','GET',null,staffToken);assert.equal(stock.status,200);assert(!JSON.stringify(stock.body).includes('costCents'));
 const snap=await snapshotDatabase(db),restored=new DatabaseSync(':memory:');restored.exec(snapshotToSql(snap));assert.equal(JSON.parse(restored.prepare('SELECT body FROM inventory WHERE id=?').get(id).body).costCents,0);
});

test('管理員可替批發人補登指定日期的麵腸退貨，抵扣與獎金月份連動且重送不重複',async()=>{
 const call=async(path,body,auth=token)=>{const r=await handleBackstage(new Request('https://api.example.test/api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+auth,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),db,config);return {status:r.status,body:await r.json()};};assert.equal((await call('admin/returns/form',null,staffToken)).status,401);const form=await call('admin/returns/form');assert.equal(form.status,200);const p=form.body.people.find(p=>p.email==='staff@example.test');assert(p);const person={name:p.name,phone:p.phone||'',email:p.email},payload={requestId:crypto.randomUUID(),person,qty:4,date:'2026-11-15',expectedUnitPriceCents:form.body.product.unitPriceCents},beforeStock=sql.prepare('SELECT stock FROM inventory WHERE id=?').get(form.body.product.id).stock,before=(await call('staff/account-summary?month=2026-11',null,staffToken)).body.bonus.returnCents;
 assert.equal((await call('admin/returns',payload,staffToken)).status,401);assert.equal((await call('admin/returns',{...payload,qty:0})).status,400);assert.equal((await call('admin/returns',{...payload,date:'2099-01-01'})).status,400);assert.equal((await call('admin/returns',{...payload,expectedUnitPriceCents:1})).status,409);const response=await call('admin/returns',payload);assert.equal(response.status,201);assert.equal(response.body.date,'2026-11-15');assert.equal(response.body.qty,4);assert.equal(response.body.orderedBy,'staff@example.test');assert.equal(response.body.amountCents,4*payload.expectedUnitPriceCents);assert.equal((await call('admin/returns',payload)).status,200);assert.equal((await call('admin/returns',{...payload,qty:5})).status,409);
 const stock=sql.prepare('SELECT stock FROM inventory WHERE id=?').get(form.body.product.id).stock;assert.equal(stock,beforeStock===null?null:beforeStock+4);const data=await call('admin/billing');assert.equal(data.body.manualReturns.filter(r=>r.id===payload.requestId).length,1);const {returnCredits}=await import('../../assets/billing-model.js');const credits=returnCredits([],[],person,[],data.body.manualReturns);assert.equal(credits.find(c=>c.key==='manual:'+payload.requestId).remainingCents,4*payload.expectedUnitPriceCents);const after=(await call('staff/account-summary?month=2026-11',null,staffToken)).body.bonus.returnCents;assert.equal(after-before,4*payload.expectedUnitPriceCents);
});

test('員工核對金額與批發收款一致：最早先抵扣、時價先存後同步、原額不變且只回傳本人訂單，查詢使用索引',async()=>{
 const local=new DatabaseSync(':memory:');for(const name of readdirSync('../hosting/drizzle').filter(n=>n.endsWith('.sql')).sort())local.exec(readFileSync('../hosting/drizzle/'+name,'utf8'));for(const row of sql.prepare('SELECT * FROM api_grants').all())local.prepare('INSERT INTO api_grants(hash,expires,provider,subject,email,audience) VALUES(?,?,?,?,?,?)').run(row.hash,row.expires,row.provider,row.subject,row.email,row.audience);local.prepare('INSERT INTO staff_members VALUES(?,?)').run('staff@example.test','2026-11-01');const adapter=wrap(local),queries=[];const observed={...adapter,prepare(q){queries.push(q);return adapter.prepare(q);}};
 const orders=Array.from({length:3},(_,i)=>({id:'consistent-'+i,channel:'order',name:'一致核對',phone:'',orderedBy:'staff@example.test',createdAt:`2026-12-0${i+1}T00:00:00+08:00`,status:'new',total:i?100:0,market:!i,revision:1,items:[{id:'custom-'+i,custom:true,name:'核對商品',qty:1,price:i?100:0,market:!i,unit:'包'}],returns:[]}));const privateOrder={...orders[2],id:'private-other',phone:'123',orderedBy:'other@example.test'};for(const o of [...orders,privateOrder])local.prepare('INSERT INTO order_records VALUES(?,?,?,1)').run(o.id,'req-'+o.id,JSON.stringify(o));local.prepare('INSERT INTO billing_manual_returns VALUES(?,?)').run('consistent-return',JSON.stringify({id:'consistent-return',source:'staff-return',person:{name:'一致核對',phone:''},qty:1,amountCents:15000,date:'2026-12-03'}));
 const call=async(path,body,auth=token)=>{const r=await handleBackstage(new Request('https://api.example.test/api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+auth,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),observed,config);return {status:r.status,body:await r.json()};};const own=()=>call('staff/my-orders',null,staffToken),rev=()=>local.prepare("SELECT revision FROM billing_state WHERE id='main'").get()?.revision||0;
 let list=(await own()).body;assert.equal(list.length,3);assert(!JSON.stringify(list).includes('private-other'));assert.equal(list.find(o=>o.id===orders[0].id).settlement.unpricedCount,1);assert.equal(list.find(o=>o.id===orders[1].id).settlement.creditPending,true);
 const prices={orderId:orders[0].id,orderRevision:1,prices:[{id:'custom-0',price:120}],revision:rev(),requestId:crypto.randomUUID()};assert.equal((await call('admin/billing/market-prices',prices,staffToken)).status,401);assert.equal((await call('admin/billing/market-prices',{...prices,prices:[{id:'custom-0',price:-1}]})).status,400);assert.equal((await call('admin/billing/market-prices',prices)).status,200);assert.equal((await call('admin/billing/market-prices',{...prices,revision:rev()})).status,409);
 list=(await own()).body;assert.deepEqual(orders.map(o=>list.find(x=>x.id===o.id).settlement.creditCents),[12000,3000,0]);assert.deepEqual(orders.map(o=>list.find(x=>x.id===o.id).settlement.payableCents),[0,7000,10000]);assert.equal(list.find(o=>o.id===orders[0].id).total,0);assert.equal(list.find(o=>o.id===orders[0].id).items[0].price,0);assert.equal(list.find(o=>o.id===orders[0].id).items[0].settlementPriceCents,12000);
 const ids=[orders[2].id,orders[0].id],response=await call('admin/billing/collect-batch',{revision:rev(),requestId:crypto.randomUUID(),orderIds:ids,orderRevisions:orders.map(o=>({id:o.id,revision:o.id===orders[0].id?2:1})),expectedPayableCents:10000});assert.equal(response.status,200,JSON.stringify(response.body));const after=(await own()).body;for(const invoice of response.body.bills){const employee=after.find(o=>o.id===invoice.orders[0].id);assert.equal(employee.settlement.payableCents,invoice.payableCents);assert.equal(employee.settlement.creditCents,invoice.creditCents);assert.equal(employee.paymentStatus,'paid');}assert.equal(after.find(o=>o.id===orders[1].id).settlement.payableCents,7000);
 for(const q of queries.filter(q=>q.startsWith('SELECT body')&&/order_records|billing_invoices|billing_manual_returns/.test(q)&&q.includes('WHERE'))){const bindings=q.includes('orderedBy')?['staff@example.test']:q.includes('json_each')?['["一致核對"]']:null;if(!bindings)continue;const plan=local.prepare('EXPLAIN QUERY PLAN '+q).all(...bindings).map(r=>r.detail).join(' ');assert.match(plan,/USING INDEX/,plan);}
});

test('刪除原單與獨立退貨取消抵扣、回扣庫存、已收款差額待核對且重送不能重複扣庫存',async()=>{
 const productId='delete-return-product';sql.prepare('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?)').run(productId,JSON.stringify({name:'麵腸',category:'公司庫存',orderUnit:'包'}),100,180,1,1,1,180);const o={id:'delete-return-order',channel:'order',name:'刪退貨',phone:'',createdAt:'2026-12-01T00:00:00Z',status:'returned',total:1800,items:[{id:productId,name:'麵腸',qty:10,price:180,unit:'包'}],returns:[{id:productId,name:'麵腸',qty:2,price:180,unit:'包',returnedAt:'2026-12-02T00:00:00Z'}]};sql.prepare('INSERT INTO order_records VALUES(?,?,?,1)').run(o.id,'req-'+o.id,JSON.stringify(o));const independent={id:'delete-independent',source:'staff-return',person:o,productId,name:'麵腸',qty:3,unit:'包',unitPriceCents:18000,amountCents:54000,date:'2026-12-02'};sql.prepare('INSERT INTO billing_manual_returns VALUES(?,?)').run(independent.id,JSON.stringify(independent));const bill={id:'delete-credit-bill',person:o,paidAt:'2026-12-03T00:00:00Z',orders:[{id:o.id}],lines:[],chargesCents:180000,creditCents:90000,payableCents:90000,credits:[{key:o.id+':0',appliedCents:36000},{key:'manual:'+independent.id,appliedCents:54000}]};sql.prepare('INSERT INTO billing_invoices VALUES(?,?)').run(bill.id,JSON.stringify(bill));const post=async(body,auth=token)=>{const r=await handleBackstage(new Request('https://api.example.test/api/admin/returns/delete',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}),db,config);return {status:r.status,body:await r.json()};};const body={orderId:o.id,index:0,revision:1,adjustStock:true};assert.equal((await post(body,staffToken)).status,401);assert.equal((await post(body)).status,200);assert.equal((await post(body)).status,409);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(productId).stock,98);let updated=JSON.parse(sql.prepare('SELECT body FROM order_records WHERE id=?').get(o.id).body);assert(updated.returns[0].deletedAt);assert.equal(updated.returns[0].qty,0);assert.equal(updated.total,1800);assert.equal((await post({returnId:independent.id,previousQty:3,previousEditedAt:null,adjustStock:true})).status,200);assert.equal(sql.prepare('SELECT stock FROM inventory WHERE id=?').get(productId).stock,95);const deleted=JSON.parse(sql.prepare('SELECT body FROM billing_manual_returns WHERE id=?').get(independent.id).body);assert(deleted.deletedAt);assert.equal(deleted.amountCents,0);const corrected=JSON.parse(sql.prepare('SELECT body FROM billing_invoices WHERE id=?').get(bill.id).body);assert.equal(corrected.creditCents,0);assert.equal(corrected.payableCents,180000);assert.equal(corrected.collectedCents,90000);assert.equal(corrected.paymentNeedsReview,true);
});
