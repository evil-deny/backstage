import {normalizePicking} from '../public/fulfillment.js';

// Bound JSON parsing/serialization per invocation to fit the free Worker CPU budget.
const pageSize=20;
export async function readAdminPage(db:D1Database,url:URL){
 const raw=url.searchParams.get('cursor');
 if(raw!==null&&(!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)<=0))throw Object.assign(Error('資料分頁無效，請重新整理'),{status:400});
 const cursor=raw===null?Number.MAX_SAFE_INTEGER:Number(raw),orders=url.pathname==='/api/admin/orders/page',section=url.searchParams.get('section')||'bills';
 const tables:Record<string,string>={bills:'billing_invoices',manualReturns:'billing_manual_returns',people:'billing_people',pillarRecords:'pillar_records'};
 if(!orders&&!tables[section])throw Object.assign(Error('資料分類無效'),{status:400});
 const table=orders?'order_records':tables[section],revision=orders?null:Number((await db.prepare("SELECT revision FROM billing_state WHERE id='main'").first<any>())?.revision??0);
 const records=(await db.prepare(`SELECT rowid AS cursor,body${orders?',revision':''} FROM ${table} WHERE rowid<?${section==='pillarRecords'&&!orders?' AND deleted_at IS NULL':''} ORDER BY rowid DESC LIMIT ?`).bind(cursor,pageSize+1).all<any>()).results;
 const page=records.slice(0,pageSize),rows=page.map(row=>orders?normalizePicking({...JSON.parse(row.body),revision:row.revision}):JSON.parse(row.body));
 return {rows,revision,nextCursor:records.length>pageSize?page.at(-1)!.cursor:null};
}
