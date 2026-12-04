const fail=(status:number,message:string):never=>{throw Object.assign(Error(message),{status});};
const day=(value:string)=>new Date(value).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
const reservedSql=`(SELECT COALESCE(SUM(CAST(json_extract(j.value,'$.qty') AS INTEGER)),0) FROM order_records o,json_each(o.body,'$.items') j WHERE json_extract(j.value,'$.id')=i.id AND json_extract(j.value,'$.shipmentConfirmedAt') IS NULL AND COALESCE(json_extract(j.value,'$.custom'),0)=0 AND json_extract(o.body,'$.status') IN ('new','picking') AND json_extract(o.body,'$.deletedAt') IS NULL)`;
const physicalSql=`CASE WHEN i.stock IS NULL THEN NULL ELSE i.stock+${reservedSql} END`;
// Materialize once per request, rather than scan every order again for every product.
const reservesCte=`WITH totals AS MATERIALIZED (SELECT json_extract(j.value,'$.id') AS product_id,SUM(CAST(json_extract(j.value,'$.qty') AS INTEGER)) AS qty FROM order_records o,json_each(o.body,'$.items') j WHERE json_extract(o.body,'$.status') IN ('new','picking') AND json_extract(o.body,'$.deletedAt') IS NULL AND json_extract(j.value,'$.shipmentConfirmedAt') IS NULL AND COALESCE(json_extract(j.value,'$.custom'),0)=0 GROUP BY json_extract(j.value,'$.id')), reserves AS MATERIALIZED (SELECT json_group_object(product_id,qty) AS quantities FROM totals)`;
const reserveJoin=`CROSS JOIN reserves r`;
const aggregateReserved=`COALESCE(json_extract(r.quantities,'$."'||i.id||'"'),0)`;
export function stockEvents(db:D1Database,changes:any[],kind:string,actor='',requestId='',fingerprint=''){
 const statements:D1PreparedStatement[]=[],now=new Date().toISOString();
 for(const change of changes){
  const eventId=crypto.randomUUID(),requestKey=requestId||eventId;
  // The first observed physical balance becomes the opening balance; historical movements are not invented.
  statements.push(db.prepare(`INSERT OR IGNORE INTO stock_events(id,request_id,product_id,created_at,kind,body) SELECT 'opening:'||i.id,'opening:'||i.id,i.id,?,'opening',json_object('unit',COALESCE(json_extract(i.body,'$.orderUnit'),'件'),'physicalAfter',${physicalSql}-?,'availableAfter',i.stock-?,'physicalDelta',0,'reservedAfter',${reservedSql}-?) FROM inventory i WHERE i.id=? AND instr(COALESCE(json_extract(i.body,'$.category'),''),'公司庫存')>0 AND NOT EXISTS(SELECT 1 FROM stock_events s WHERE s.id='opening:'||i.id)`).bind(now,change.physicalDelta,change.availableDelta,change.reservedDelta||0,change.id));
  if(kind==='opening')continue;
  statements.push(db.prepare(`INSERT INTO stock_events(id,request_id,product_id,created_at,kind,body) SELECT ?,?,i.id,?,?,json_object('unit',COALESCE(json_extract(i.body,'$.orderUnit'),'件'),'physicalAfter',${physicalSql},'availableAfter',i.stock,'reservedAfter',${reservedSql},'physicalDelta',?,'availableDelta',?,'actor',?,'fingerprint',?,'revision',i.revision) FROM inventory i WHERE i.id=? AND instr(COALESCE(json_extract(i.body,'$.category'),''),'公司庫存')>0`).bind(eventId,requestKey,now,kind,change.physicalDelta,change.availableDelta,actor,fingerprint,change.id));
 }
 return statements;
}
export async function stockOverview(db:D1Database,date:string){
 if(!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)fail(400,'請選擇有效日期');

 await db.prepare(`${reservesCte} INSERT OR IGNORE INTO stock_events(id,request_id,product_id,created_at,kind,body) SELECT 'opening:'||i.id,'opening:'||i.id,i.id,?,'opening',json_object('unit',COALESCE(json_extract(i.body,'$.orderUnit'),'件'),'physicalAfter',CASE WHEN i.stock IS NULL THEN NULL ELSE i.stock+${aggregateReserved} END,'availableAfter',i.stock,'physicalDelta',0,'reservedAfter',${aggregateReserved}) FROM inventory i ${reserveJoin} WHERE instr(COALESCE(json_extract(i.body,'$.category'),''),'公司庫存')>0 AND json_extract(i.body,'$.deletedAt') IS NULL AND NOT EXISTS(SELECT 1 FROM stock_events s WHERE s.id='opening:'||i.id)`).bind(new Date().toISOString()).run();
 // Only balances at the beginning of the day and events within that day are needed.
 const start=new Date(date+'T00:00:00+08:00').toISOString(),end=new Date(Date.parse(start)+86400000).toISOString();
 const snapshot=await db.batch([
  db.prepare(`${reservesCte} SELECT i.*,${aggregateReserved} AS reserved FROM inventory i ${reserveJoin} WHERE instr(COALESCE(json_extract(i.body,'$.category'),''),'公司庫存')>0 AND json_extract(i.body,'$.deletedAt') IS NULL ORDER BY CAST(json_extract(i.body,'$.displayNumber') AS INTEGER),i.id`),
  db.prepare(`SELECT * FROM stock_events WHERE created_at>=? AND created_at<? ORDER BY created_at,rowid`).bind(start,end),
  db.prepare(`SELECT s.* FROM inventory i JOIN stock_events s ON s.rowid=(SELECT p.rowid FROM stock_events p WHERE p.product_id=i.id AND p.created_at<? ORDER BY p.created_at DESC,p.rowid DESC LIMIT 1) WHERE instr(COALESCE(json_extract(i.body,'$.category'),''),'公司庫存')>0`).bind(start)
 ]);const rows=snapshot[0].results as any[],events=snapshot[1].results as any[],previous=snapshot[2].results as any[];
 const products=rows.map(r=>{const p=JSON.parse(r.body),list=events.filter(e=>e.product_id===r.id).map(e=>({...e,body:JSON.parse(e.body)})),prior=previous.find(e=>e.product_id===r.id),opening=list.find(e=>e.kind==='opening');
  const first=list[0],initial=prior?JSON.parse(prior.body).physicalAfter:opening?opening.body.physicalAfter:(first&&first.body.physicalAfter!==null&&first.body.physicalDelta!==null?first.body.physicalAfter-first.body.physicalDelta:null),last=list.at(-1),closing=last?last.body.physicalAfter:initial;
  const sum=(kinds:string[])=>list.filter(e=>kinds.includes(e.kind)).reduce((sum,e)=>sum+(e.body.physicalDelta||0),0);
  const received=sum(['receipt']),shipped=-sum(['shipment','backorder']),returned=sum(['return']),adjusted=sum(['count','adjustment']);
  return {id:r.id,name:p.name,code:p.displayNumber?'P'+p.displayNumber:r.id,unit:p.orderUnit||'件',available:r.stock,reserved:r.reserved,physical:r.stock===null?null:r.stock+r.reserved,revision:r.revision,opening:initial,received,shipped,returned,adjusted,closing,consistent:initial!==null&&closing!==null&&initial+received-shipped+returned+adjusted===closing,unitChanged:!!(prior&&JSON.parse(prior.body).unit!==(p.orderUnit||'件'))||list.some(e=>e.body.unit!==(p.orderUnit||'件'))};
 });
 return {date,products,events:events.map(e=>{const {actor,fingerprint,...body}=JSON.parse(e.body);return {id:e.id,productId:e.product_id,createdAt:e.created_at,kind:e.kind,...body};})};
}
export async function changeStock(db:D1Database,body:any,kind:'receipt'|'count',actor:string){
 if(typeof body.requestId!=='string'||!/^[a-zA-Z0-9-]{8,100}$/.test(body.requestId))fail(400,'請提供有效操作編號');
 if(typeof body.productId!=='string'||!Number.isSafeInteger(body.revision)||body.revision<0||!Number.isSafeInteger(body.quantity)||body.quantity<0||body.quantity>1000000||(kind==='receipt'&&body.quantity===0))fail(400,'請填寫有效整數數量');
 const fingerprint=JSON.stringify([kind,body.productId,body.quantity,body.revision,body.unit]),existing=await db.prepare('SELECT body FROM stock_events WHERE request_id=?').bind(body.requestId).first<any>();
 if(existing){const saved=JSON.parse(existing.body);if(saved.fingerprint!==fingerprint||saved.actor!==actor)fail(409,'此操作編號已使用，請重新整理');return {ok:true,event:saved};}
 const row=await db.prepare(`SELECT i.*,${reservedSql} AS reserved FROM inventory i WHERE i.id=?`).bind(body.productId).first<any>();if(!row)fail(404,'找不到商品');
 const p=JSON.parse(row.body);if(p.deletedAt||!String(p.category).includes('公司庫存'))fail(400,'只能處理公司庫存商品');if(body.unit!==(p.orderUnit||'件'))fail(409,'販售單位已更改，請重新載入');if(row.revision!==body.revision)fail(409,'庫存已異動，請重新載入後再盤點');
 if(kind==='receipt'&&row.stock===null)fail(400,'請先盤點設定實際庫存，再登記進貨');
 const physical=row.stock===null?null:row.stock+row.reserved,target=kind==='receipt'?physical+body.quantity:body.quantity;if(target>100000000)fail(400,'庫存數量超過上限');if(target<row.reserved)fail(400,`實際庫存少於待出貨預留 ${row.reserved}，請先核對待出貨訂單`);
 const available=target-row.reserved,delta=physical===null?null:target-physical,availableDelta=row.stock===null?null:available-row.stock,id=crypto.randomUUID();
 const statements=[db.prepare('UPDATE inventory SET stock=?,revision=revision+1 WHERE id=? AND revision=?').bind(available,row.id,row.revision),db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(id),...stockEvents(db,[{id:row.id,physicalDelta:delta,availableDelta,reservedDelta:0}],kind,actor,body.requestId,fingerprint),db.prepare('DELETE FROM mutation_guards WHERE id=?').bind(id)];
 try{await db.batch(statements);}catch{fail(409,'庫存已異動或操作已完成，請重新載入確認');}
 return {ok:true,event:JSON.parse((await db.prepare('SELECT body FROM stock_events WHERE request_id=?').bind(body.requestId).first<any>()).body)};
}
