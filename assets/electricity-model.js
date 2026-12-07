import {paidPortionCents} from './payment-model.js?v=signed-receipts-20261207';
import {personKey,billingDay} from './billing-model.js';
export const electricityCents=b=>Math.max(0,b.utilitiesCents||0)+(b.lines||[]).filter(i=>i.id==='fee-electricity'||['電費','廠電費'].includes(i.name)).reduce((s,i)=>s+i.grossCents,0);
export function electricityRows(orders,bills,month,removed=[]){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return [];
 const people=new Map(),claimed=new Set(bills.flatMap(b=>(b.orders||[]).map(o=>o.id)));
 for(const p of [...orders.filter(o=>o.channel==='order'&&!o.deletedAt&&o.status!=='cancelled'),...bills.map(b=>b.person)])if(p?.name&&!removed.includes(personKey(p)))people.set(personKey(p),{name:p.name,phone:p.phone||''});
 return [...people].map(([key,person])=>{
  const records=bills.filter(b=>personKey(b.person)===key&&b.date?.startsWith(month)).map(b=>({id:b.id,date:b.date,amountCents:electricityCents(b),paidCents:paidPortionCents(b,electricityCents(b)),paid:!!b.paidAt,paidAt:b.paidAt,invoice:true})).filter(b=>b.amountCents>0);
  for(const o of orders.filter(o=>o.channel==='order'&&!o.deletedAt&&o.status!=='cancelled'&&personKey(o)===key&&!claimed.has(o.id)&&billingDay(o.createdAt).startsWith(month))){const amountCents=o.items.filter(i=>i.id==='fee-electricity'||['電費','廠電費'].includes(i.name)).reduce((s,i)=>s+Math.round(i.qty*i.price*100),0);if(amountCents>0)records.push({id:o.id,date:billingDay(o.createdAt),amountCents,paid:false,invoice:false});}
  const paidCents=records.reduce((s,b)=>s+(b.paidCents??(b.paid?b.amountCents:0)),0),pendingCents=records.reduce((s,b)=>s+b.amountCents-(b.paidCents??(b.paid?b.amountCents:0)),0),targetCents=1000000;
  return {key,person,targetCents,paidCents,pendingCents,remainingCents:Math.max(0,targetCents-paidCents),overpaidCents:Math.max(0,paidCents-targetCents),records:records.sort((a,b)=>b.date.localeCompare(a.date))};
 }).sort((a,b)=>a.person.name.localeCompare(b.person.name,'zh-TW'));
}
