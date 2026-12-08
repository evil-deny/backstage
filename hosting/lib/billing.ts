import {invoicePurgePreview,purgeInvoice} from './invoice-purge';
import {receivePayment} from './receive-payment';
import {planSettlements} from '../public/settlement-model.js';
import {pillarBillStatements} from './pillar';
import {planCollection} from '../public/billing-collection.js';
import {billAccountEmails} from '../public/staff-account-model.js';
import {buildBill,personKey,cents} from '../public/billing-model.js';
const fail=(status:number,message:string):never=>{throw Object.assign(new Error(message),{status});};
export async function billingData(db:D1Database){
 await db.prepare("INSERT OR IGNORE INTO billing_state(id,revision) VALUES('main',0)").run();
 const result=await db.batch([db.prepare("SELECT revision FROM billing_state WHERE id='main'"),db.prepare('SELECT body FROM billing_invoices ORDER BY rowid DESC'),db.prepare('SELECT body FROM billing_manual_returns ORDER BY rowid'),db.prepare('SELECT body FROM billing_people ORDER BY rowid'),db.prepare('SELECT body FROM pillar_records WHERE deleted_at IS NULL ORDER BY rowid')]);
 const people=result[3].results.map((r:any)=>JSON.parse(r.body));
 return {pillarRecords:result[4].results.map((r:any)=>JSON.parse(r.body)),revision:Number((result[0].results[0] as any)?.revision??0),bills:result[1].results.map((r:any)=>JSON.parse(r.body)),manualReturns:result[2].results.map((r:any)=>JSON.parse(r.body)),deletedPeople:people.filter((p:any)=>!p.purgedAt),removedPersonKeys:people.filter((p:any)=>p.purgedAt).map((p:any)=>p.key)};
}
export async function billingAction(db:D1Database,path:string,method:string,b:any,orders:any[],products:any[],memberEmails:string[]=[],actor:string='admin'){
 const data=await billingData(db);
 if(method==='GET'&&path==='/api/admin/billing')return data;
 if(method!=='POST')fail(405,'不支援的結帳操作');
 if(path==='/api/admin/billing/receive')return receivePayment(db,b,orders,products,data,memberEmails,actor);
 if(b.receipt&&['/api/admin/billing/collect','/api/admin/billing/collect-batch','/api/admin/billing/paid'].includes(path)){const result=await receivePayment(db,b,orders,products,data,memberEmails,actor);return path.endsWith('/collect-batch')?result:result.bills[0];}
 if(!b.receipt&&['/api/admin/billing/collect','/api/admin/billing/collect-batch','/api/admin/billing/paid'].includes(path)&&data.bills.some(i=>i.payments?.length&&(i.id===b.invoiceId||i.orders.some(o=>b.orderIds?.includes(o.id)))))fail(400,'此單已有簽名收款，請更新頁面並輸入實收金額與簽名');
 if(b.revision!==data.revision)fail(409,'結帳資料已更新，請重新整理後再操作');
 const id=typeof b.requestId==='string'&&/^[a-zA-Z0-9-]{8,100}$/.test(b.requestId)?b.requestId:fail(400,'請提供有效結帳操作編號');
 if(path==='/api/admin/billing/purge-invoice-preview')return invoicePurgePreview(db,b.invoiceId,data);
 if(path==='/api/admin/billing/purge-invoice')return purgeInvoice(db,b,data,actor);
 const guard=crypto.randomUUID(),statements=[db.prepare("UPDATE billing_state SET revision=revision+1 WHERE id='main' AND revision=?").bind(data.revision),db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard)];
 let bill:any;
 if(path==='/api/admin/billing/delete-pillar'){
  const row=await db.prepare('SELECT body FROM pillar_records WHERE id=? AND deleted_at IS NULL').bind(b.recordId).first<any>();if(!row)fail(404,'找不到柱錢紀錄');statements.push(db.prepare('UPDATE pillar_records SET deleted_at=?,revision=revision+1 WHERE id=?').bind(new Date().toISOString(),b.recordId));bill={ok:true};
 }else if(path==='/api/admin/billing/confirm-correction'){
  bill=data.bills.find(i=>i.id===b.invoiceId)??fail(404,'找不到收款紀錄');if(!bill.paidAt||!bill.paymentNeedsReview)fail(409,'此收款沒有待核對差額');bill={...bill,collectedCents:bill.payableCents,paymentNeedsReview:false,correctionConfirmedAt:new Date().toISOString()};statements.push(db.prepare('UPDATE billing_invoices SET body=? WHERE id=?').bind(JSON.stringify(bill),bill.id));
 }else if(path==='/api/admin/billing/market-prices'){
  const order=orders.find(o=>o.id===b.orderId)??fail(404,'找不到訂單');if(order.revision!==b.orderRevision||data.bills.some(i=>i.orders.some(ref=>ref.id===order.id)))fail(409,'訂單已結帳或更新，請重新整理');if(order.deletedAt||order.status==='cancelled')fail(400,'訂單不能設定時價');if(!Array.isArray(b.prices)||!b.prices.length)fail(400,'請填寫時價單價');const seen=new Set();for(const price of b.prices){const item=order.items.find(i=>i.id===price.id&&i.market);if(!item||seen.has(price.id))fail(400,'時價品項錯誤');seen.add(price.id);item.settlementPriceCents=cents(price.price);}
  statements.push(db.prepare('UPDATE order_records SET body=?,revision=revision+1 WHERE id=? AND revision=?').bind(JSON.stringify(order),order.id,b.orderRevision),db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard+'-prices'));bill={...order,revision:order.revision+1};
 }else if(path==='/api/admin/billing/collect-batch'){
  const plan=planCollection(b,orders,products,data.bills,data.manualReturns),keys=new Set(plan.personKeys);
  if([...keys].some(key=>data.removedPersonKeys.includes(key)||data.deletedPeople.some(p=>p.key===key)))fail(409,'勾選的批發人已刪除，請先還原');
  const current=orders.filter(o=>o.channel==='order'&&keys.has(personKey(o))).map(o=>({id:o.id,revision:o.revision})).sort((a,b)=>a.id.localeCompare(b.id));
  if(!Array.isArray(b.orderRevisions)||JSON.stringify([...b.orderRevisions].sort((a,b)=>String(a.id).localeCompare(String(b.id))))!==JSON.stringify(current))fail(409,'勾選批發人的訂單或退貨已更新，請重新整理後再核對');
  if(b.expectedPayableCents!==plan.payableCents)fail(409,'應收總額已更新，請重新核對後收款');
  for(const o of current)statements.push(db.prepare('INSERT INTO mutation_guards(id,ok) SELECT ?,COUNT(*) FROM order_records WHERE id=? AND revision=?').bind(guard+o.id,o.id,o.revision));
  const now=new Date().toISOString(),collected=plan.entries.map((entry:any,index:number)=>{
   const invoice={...entry.bill,paidAt:now,collectionId:id};
   if(entry.type==='create'){invoice.id=id+'-'+index;invoice.createdAt=now;invoice.accountEmails=billAccountEmails(invoice,orders,memberEmails);statements.push(db.prepare('INSERT INTO billing_invoices(id,body) VALUES(?,?)').bind(invoice.id,JSON.stringify(invoice)));for(const o of invoice.orders)statements.push(db.prepare('INSERT INTO billing_claims(order_id,invoice_id) VALUES(?,?)').bind(o.id,invoice.id));}
   else statements.push(db.prepare('UPDATE billing_invoices SET body=? WHERE id=?').bind(JSON.stringify(invoice),invoice.id));
   statements.push(...pillarBillStatements(db,invoice));return invoice;
  });
  bill={bills:collected,orderCount:plan.orderCount,chargesCents:plan.chargesCents,creditCents:plan.creditCents,payableCents:plan.payableCents};
 }else if(path==='/api/admin/billing'||path==='/api/admin/billing/collect'){
  if(data.removedPersonKeys.includes(personKey(b.person)))fail(409,'這位批發人已永久從名單移除');
  if(data.deletedPeople.some(p=>p.key===personKey(b.person)))fail(409,'這位批發人已刪除，請先還原');
  if(data.bills.some(i=>i.id===id))fail(409,'此結帳單已建立，請重新整理查看');
  const current=orders.filter(o=>o.channel==='order'&&personKey(o)===personKey(b.person)).map(o=>({id:o.id,revision:o.revision})).sort((a,b)=>a.id.localeCompare(b.id));
  if(!Array.isArray(b.orderRevisions)||b.orderRevisions.some((o:any)=>!o||typeof o.id!=='string'||!Number.isSafeInteger(o.revision))||JSON.stringify([...b.orderRevisions].sort((a,b)=>String(a.id).localeCompare(String(b.id))))!==JSON.stringify(current))fail(409,'這位批發人的訂單或退貨已更新，請重新整理再確認金額');
  const computed=path.endsWith('/collect')&&b.orderIds?.length===1?planCollection(b,orders,products,data.bills,data.manualReturns).entries[0].bill:buildBill(b,orders,products,data.bills,data.manualReturns);bill={...computed,id,createdAt:new Date().toISOString(),paidAt:path.endsWith('/collect')?new Date().toISOString():null};bill.accountEmails=billAccountEmails(bill,orders,memberEmails);
  if(path.endsWith('/collect')&&bill.orders.length!==1)fail(400,'請逐張原訂單核對收款');
  // Check every relevant order snapshot: returns and shipping can race with checkout.
  for(const o of orders.filter(o=>o.channel==='order'&&personKey(o)===personKey(bill.person))){
   statements.push(db.prepare('INSERT INTO mutation_guards(id,ok) SELECT ?,COUNT(*) FROM order_records WHERE id=? AND revision=?').bind(guard+o.id,o.id,o.revision));
  }
  statements.push(db.prepare('INSERT INTO billing_invoices(id,body) VALUES(?,?)').bind(id,JSON.stringify(bill)));
  for(const o of bill.orders)statements.push(db.prepare('INSERT INTO billing_claims(order_id,invoice_id) VALUES(?,?)').bind(o.id,id));
 }else if(['/api/admin/billing/delete-person','/api/admin/billing/restore-person','/api/admin/billing/purge-person'].includes(path)){
  if(typeof b.person?.name!=='string'||!b.person.name.trim()||b.person.name.length>80||typeof b.person.phone!=='string'||b.person.phone.length>40)fail(400,'請選擇有效批發人');
  const key=personKey(b.person),existing=data.deletedPeople.find(p=>p.key===key);
  if(data.removedPersonKeys.includes(key))fail(409,'這位批發人已永久從名單移除，無法還原');
  if(path.endsWith('/purge-person')){
   if(b.confirmPermanent!==true)fail(400,'請確認永久刪除批發人');
   if(!existing)fail(404,'只能永久刪除已刪除的批發人');
   // Keep only a suppression key so immutable accounting snapshots cannot recreate the person.
   bill={key,purgedAt:new Date().toISOString()};
   statements.push(db.prepare('UPDATE billing_people SET body=? WHERE key=?').bind(JSON.stringify(bill),key));
  }else if(path.endsWith('/delete-person')){
   if(existing)fail(409,'這位批發人已刪除');
   if(![...orders.filter(o=>o.channel==='order'),...data.bills.map(i=>i.person)].some(p=>personKey(p)===key))fail(404,'找不到批發人');
   bill={key,person:{name:b.person.name.trim(),phone:b.person.phone.trim()},deletedAt:new Date().toISOString()};
   statements.push(db.prepare('INSERT INTO billing_people(key,body) VALUES(?,?)').bind(key,JSON.stringify(bill)));
  }else{if(!existing)fail(404,'找不到已刪除批發人');bill=existing;statements.push(db.prepare('DELETE FROM billing_people WHERE key=?').bind(key));}
 }else if(['/api/admin/billing/delete-invoice','/api/admin/billing/restore-invoice'].includes(path)){
  bill=data.bills.find(i=>i.id===b.invoiceId)??fail(404,'找不到結帳單');
  if(path.endsWith('/delete-invoice')){if(bill.deletedAt)fail(409,'這筆結帳紀錄已刪除');bill={...bill,deletedAt:new Date().toISOString()};}
  else{if(!bill.deletedAt)fail(409,'這筆結帳紀錄未刪除');bill={...bill};delete bill.deletedAt;}
  statements.push(db.prepare('UPDATE billing_invoices SET body=? WHERE id=?').bind(JSON.stringify(bill),bill.id));
 }else if(path==='/api/admin/billing/manual-return'){
  const original=data.bills.find(i=>i.id===b.invoiceId)??fail(404,'找不到原結帳單');
  if(!Number.isSafeInteger(b.lineIndex)||!original.manualItems[b.lineIndex])fail(400,'請選擇原手填品項');
  const line=original.manualItems[b.lineIndex],returned=data.manualReturns.filter(r=>r.invoiceId===original.id&&r.lineIndex===b.lineIndex).reduce((sum,r)=>sum+r.qty,0);
  if(typeof b.qty!=='number'||!Number.isFinite(b.qty)||b.qty<=0||Math.abs(b.qty*1000-Math.round(b.qty*1000))>.00001||Math.round((b.qty+returned)*1000)>Math.round(line.qty*1000))fail(400,'退貨數量超過原結帳數量');
  if(typeof b.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||Number.isNaN(Date.parse(b.date))||new Date(b.date+'T00:00:00Z').toISOString().slice(0,10)!==b.date)fail(400,'請選擇有效退貨日期');
  bill={id,invoiceId:original.id,lineIndex:b.lineIndex,person:original.person,name:line.name,unit:line.unit,unitPriceCents:line.unitPriceCents,qty:b.qty,amountCents:Math.round((returned+b.qty)*line.unitPriceCents)-Math.round(returned*line.unitPriceCents),date:b.date,createdAt:new Date().toISOString()};
  statements.push(db.prepare('INSERT INTO billing_manual_returns(id,body) VALUES(?,?)').bind(id,JSON.stringify(bill)));
 }else if(path==='/api/admin/billing/order-payment'){
  const order=orders.find(o=>o.id===b.orderId&&o.channel==='order')??fail(404,'找不到批發訂單');if(order.deletedAt||order.status==='cancelled')fail(409,'已刪除或取消的訂單不能標記收款');
  if(b.orderRevision!==order.revision)fail(409,'訂單已更新，請重新整理後核對');if(!['confirm','clear'].includes(b.paymentAction))fail(400,'收款操作錯誤');
  const linked=data.bills.find(i=>i.orders.some((o:any)=>o.id===order.id));if(linked)fail(409,'此訂單已建立結帳單，請從結帳單核對及標記收款');
  const updated={...order};if(b.paymentAction==='confirm'){if(updated.paymentConfirmedAt)fail(409,'這筆訂單已記錄先收款');updated.paymentConfirmedAt=new Date().toISOString();}else{if(!updated.paymentConfirmedAt)fail(409,'這筆訂單尚未記錄先收款');delete updated.paymentConfirmedAt;}
  statements.push(db.prepare('UPDATE order_records SET body=?,revision=revision+1 WHERE id=? AND revision=?').bind(JSON.stringify(updated),order.id,order.revision),db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard+'-order-payment'));
  bill={...updated,revision:order.revision+1};
 }else if(path==='/api/admin/billing/paid'){
  bill=data.bills.find(i=>i.id===b.invoiceId)??fail(404,'找不到結帳單');if(bill.deletedAt)fail(409,'請先還原結帳紀錄');if(bill.paidAt)fail(409,'此結帳單已收款');const updated=planSettlements(orders.filter(o=>personKey(o)===personKey(bill.person)),products,data.bills.filter(i=>personKey(i.person)===personKey(bill.person)),data.manualReturns.filter(r=>personKey(r.person)===personKey(bill.person))).find(e=>e.bill.id===bill.id);if(updated)bill=updated.bill;for(const order of orders.filter(o=>personKey(o)===personKey(bill.person)))statements.push(db.prepare('INSERT INTO mutation_guards(id,ok) SELECT ?,COUNT(*) FROM order_records WHERE id=? AND revision=?').bind(guard+'-paid-'+order.id,order.id,order.revision));bill={...bill,paidAt:new Date().toISOString()};
  statements.push(db.prepare('UPDATE billing_invoices SET body=? WHERE id=?').bind(JSON.stringify(bill),bill.id));
 }else fail(404,'找不到結帳操作');
 if(bill?.id&&bill?.lines)statements.push(...pillarBillStatements(db,bill));
 statements.push(db.prepare('DELETE FROM mutation_guards WHERE id LIKE ?').bind(guard+'%'));
 try{await db.batch(statements);}catch{fail(409,'訂單或結帳資料已更新，請重新整理後再結帳');}return bill;
}
