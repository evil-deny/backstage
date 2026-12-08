import {erasurePlan,hashId} from './order-erasure.mjs';
import {reservedQuantity} from '../public/fulfillment.js';
import {stockEvents} from './stock';
const fail=(status:number,message:string):never=>{throw Object.assign(Error(message),{status});};
async function context(db:D1Database,invoiceId:string,data:any){
 const bill=data.bills.find(b=>b.id===invoiceId)??fail(404,'找不到收款紀錄');if(!bill.deletedAt)fail(409,'只能永久刪除已刪除的收款紀錄');
 const claims=(await db.prepare('SELECT order_id,invoice_id FROM billing_claims').all<any>()).results;
 const orderIds=[...new Set([...(bill.orders||[]).map(o=>o.id),...(bill.lines||[]).map(l=>l.orderId),...claims.filter(c=>c.invoice_id===invoiceId).map(c=>c.order_id)].filter(Boolean))] as string[];
 const plan=erasurePlan(orderIds,data.bills,data.manualReturns,claims,[invoiceId]);
 const rows=(await db.prepare('SELECT id,request_id,body,revision FROM order_records WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id').bind(JSON.stringify(orderIds)).all<any>()).results;
 return {bill,rows,orderIds,plan};
}
export async function invoicePurgePreview(db:D1Database,invoiceId:string,data:any){const c=await context(db,invoiceId,data);return {invoiceId,person:c.bill.person,orderIds:c.orderIds,orderRevisions:c.rows.map(o=>({id:o.id,revision:o.revision})),deletedOrders:c.rows.length,deletedInvoices:c.plan.invoiceIds.length,deletedManualReturns:c.plan.manualReturnIds.length,releasedOrders:c.plan.releasedOrderIds.length,revision:data.revision};}
export async function purgeInvoice(db:D1Database,b:any,data:any,actor:string){
 if(b.confirmPermanent!==true)fail(400,'請確認永久刪除收款紀錄與原訂單');const {rows,plan,orderIds}=await context(db,b.invoiceId,data);
 const expected=rows.map(o=>({id:o.id,revision:o.revision}));if(!Array.isArray(b.orderRevisions)||JSON.stringify([...b.orderRevisions].sort((a,c)=>String(a.id).localeCompare(String(c.id))))!==JSON.stringify(expected))fail(409,'原訂單已更新，請重新確認永久刪除的範圍');
 const now=new Date().toISOString(),guard=crypto.randomUUID(),statements=[db.prepare("UPDATE billing_state SET revision=revision+1 WHERE id='main' AND revision=?").bind(data.revision),db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard)],releases=new Map<string,number>();
 for(const row of rows){const order=JSON.parse(row.body);for(const item of order.items||[])if(!item.custom){const qty=reservedQuantity(order,item);if(qty>0)releases.set(item.id,(releases.get(item.id)||0)+qty);}
 statements.push(db.prepare('INSERT INTO order_tombstones(request_id,order_id,purged_at) SELECT ?,?,? FROM order_records WHERE id=? AND revision=?').bind(await hashId(row.request_id),await hashId(row.id),now,row.id,row.revision),db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard+'-marker-'+row.id),db.prepare('DELETE FROM order_records WHERE id=? AND revision=?').bind(row.id,row.revision),db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard+'-order-'+row.id));}
 for(const id of orderIds.filter(id=>!rows.some(r=>r.id===id))){statements.push(db.prepare('INSERT OR IGNORE INTO order_tombstones(request_id,order_id,purged_at) VALUES(?,?,?)').bind(await hashId('missing-order:'+id),await hashId(id),now));}
 for(const id of plan.invoiceIds){const hash=await hashId('invoice:'+id);statements.push(db.prepare('INSERT INTO order_tombstones(request_id,order_id,purged_at) VALUES(?,?,?)').bind(hash,hash,now));}
 for(const [productId,qty]of releases){const product=await db.prepare('SELECT revision FROM inventory WHERE id=?').bind(productId).first<any>();if(!product)fail(409,'待出貨商品已不存在，請先核對庫存再永久刪除');statements.push(db.prepare('UPDATE inventory SET stock=CASE WHEN stock IS NULL THEN NULL ELSE stock+? END,revision=revision+1 WHERE id=? AND revision=?').bind(qty,productId,product.revision),db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard+'-stock-'+productId),...stockEvents(db,[{id:productId,physicalDelta:0,availableDelta:qty,reservedDelta:-qty}],'release',actor,guard+'-'+productId));}
 statements.push(db.prepare('DELETE FROM billing_claims WHERE invoice_id IN (SELECT value FROM json_each(?)) OR order_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(plan.invoiceIds),JSON.stringify(orderIds)),db.prepare('DELETE FROM billing_invoices WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(plan.invoiceIds)),db.prepare('DELETE FROM billing_manual_returns WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(plan.manualReturnIds)),db.prepare('DELETE FROM mutation_guards WHERE id LIKE ?').bind(guard+'%'));
 try{await db.batch(statements);}catch{fail(409,'訂單、庫存或收款資料已更新，請重新整理後重試');}return {ok:true,deletedOrders:rows.length,deletedInvoices:plan.invoiceIds.length,deletedManualReturns:plan.manualReturnIds.length,releasedOrders:plan.releasedOrderIds.length};
}
