import {hashId} from './order-erasure.mjs';
import {cents,personKey} from '../public/billing-model.js';
const fail=(status:number,message:string):never=>{throw Object.assign(Error(message),{status});};
export async function manualOrderPeople(db:D1Database){
 const result=await db.batch([db.prepare("SELECT json_extract(body,'$.name') AS name,COALESCE(json_extract(body,'$.phone'),'') AS phone,json_extract(body,'$.orderedBy') AS email FROM order_records WHERE json_extract(body,'$.channel')='order' AND json_extract(body,'$.deletedAt') IS NULL AND json_extract(body,'$.orderedBy') IS NOT NULL ORDER BY rowid DESC"),db.prepare('SELECT email,name FROM staff_profiles ORDER BY name'),db.prepare('SELECT key FROM billing_people')]);
 const blocked=new Set(result[2].results.map((p:any)=>p.key)),people=new Map<string,any>();for(const p of [...result[0].results,...result[1].results] as any[]){if(!p.name||!p.email)continue;const person={name:p.name,phone:p.phone||'',email:p.email};const key=JSON.stringify([person.name,person.email]);if(!blocked.has(personKey(person))&&!people.has(key))people.set(key,person);}return [...people.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-TW')||a.email.localeCompare(b.email));
}
export async function createManualOrder(db:D1Database,b:any){
 const requestId=typeof b.requestId==='string'&&/^[a-zA-Z0-9-]{8,100}$/.test(b.requestId)?b.requestId:fail(400,'請提供有效補登編號');
 const date=b.date,today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<'2000-01-01'||date>today||!Number.isFinite(Date.parse(date))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)fail(400,'請選擇有效的原開單日期，不能晚於今天');
 const amountCents=cents(b.amount);if(!amountCents)fail(400,'請輸入大於 0 的叫貨金額');
 const person={name:b.person?.name,phone:b.person?.phone||'',email:b.person?.email};
 if(typeof person.name!=='string'||typeof person.phone!=='string'||typeof person.email!=='string')fail(400,'請選擇有效批發人');
 const fingerprint=JSON.stringify({person,date,amountCents});
 async function replay(){const row=await db.prepare('SELECT body,revision FROM order_records WHERE request_id=?').bind(requestId).first<any>();if(!row)return null;const order=JSON.parse(row.body);if(order.manualFingerprint!==fingerprint)fail(409,'此補登編號已用於不同內容，請重新開啟補登');return {...order,revision:row.revision};}
 const previous=await replay();if(previous)return {order:previous,replayed:true};
 if(await db.prepare('SELECT order_id FROM order_tombstones WHERE request_id IN (?,?)').bind(requestId,await hashId(requestId)).first())fail(410,'此補登已永久刪除，請重新開單');
 const people=await manualOrderPeople(db);if(!people.some(p=>p.name===person.name&&p.phone===person.phone&&p.email===person.email))fail(409,'批發人資料已更新，請重新選擇');
 const createdAt=date+'T00:00:00+08:00',id='FY-'+crypto.randomUUID(),amount=amountCents/100,order={id,channel:'order',name:person.name,phone:person.phone,orderedBy:person.email,createdAt,status:'shipped',manualAmountOnly:true,manualFingerprint:fingerprint,recordedAt:new Date().toISOString(),shortagePolicy:'backorder',total:amount,market:false,note:'',items:[{id:'manual-historical-amount',name:'歷史叫貨補登',category:'歷史補登',custom:true,manualAmountOnly:true,qty:1,shippedQty:1,pickQty:1,picked:true,shipmentConfirmedAt:createdAt,automaticShipment:true,price:amount,unit:'筆',market:false}],returns:[],revision:1};
 try{await db.prepare('INSERT INTO order_records(id,request_id,body,revision) VALUES(?,?,?,1)').bind(id,requestId,JSON.stringify(order)).run();}catch{const existing=await replay();if(existing)return {order:existing,replayed:true};fail(409,'補登資料已變更，請重新整理後確認');}
 return {order,replayed:false};
}
