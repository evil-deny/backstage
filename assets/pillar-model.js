import {paidPortionCents} from './payment-model.js?v=signed-receipts-20261207';
import {personKey,billingDay} from './billing-model.js';
export const isPillarFee=item=>item.id==='fee-pillar'||item.name==='柱錢';
export function pillarRows(orders,bills,month,removed=[],records){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return [];
 const groups=new Map(),claimed=new Set(bills.flatMap(b=>(b.orders||[]).map(o=>o.id)));
 function add(person,record){if(!record.amountCents||removed.includes(personKey(person)))return;const key=personKey(person);if(!groups.has(key))groups.set(key,{key,person:{name:person.name,phone:person.phone||''},records:[]});groups.get(key).records.push(record);}
 if(records!==undefined){for(const r of records)if(r.date?.startsWith(month))add(r.person,{...r,paid:!!r.paid,invoice:!!r.billId});}
 else { for(const bill of bills){if(!bill.date?.startsWith(month))continue;const lines=new Map();for(const line of (bill.lines||[]).filter(isPillarFee)){const id=line.orderId||null;lines.set(id,(lines.get(id)||0)+line.grossCents);}for(const [orderId,amountCents]of lines)add(bill.person,{id:bill.id+':'+(orderId||''),orderId,date:bill.date,amountCents,paidCents:paidPortionCents(bill,amountCents),paid:!!bill.paidAt,paidAt:bill.paidAt,invoice:true});}
 for(const order of orders){if(order.channel!=='order'||order.deletedAt||order.status==='cancelled'||claimed.has(order.id)||!billingDay(order.createdAt).startsWith(month))continue;const amountCents=(order.items||[]).filter(isPillarFee).reduce((sum,item)=>sum+Math.round(item.price*item.qty*100),0);add(order,{id:order.id,orderId:order.id,date:billingDay(order.createdAt),amountCents,paid:false,invoice:false});}
 }
 return [...groups.values()].map(group=>{const totalCents=group.records.reduce((s,r)=>s+r.amountCents,0),paidCents=group.records.reduce((s,r)=>s+(r.paidCents??(r.paid?r.amountCents:0)),0);return {...group,totalCents,paidCents,pendingCents:totalCents-paidCents,records:group.records.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id))};}).sort((a,b)=>a.person.name.localeCompare(b.person.name,'zh-TW'));
}
