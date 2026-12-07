import {collectedCents,outstandingCents} from './payment-model.js?v=signed-receipts-20261207';
import {planSettlements} from './settlement-model.js?v=signed-receipts-20261207';
import {buildBill,billingDay,personKey} from './billing-model.js?v=signed-receipts-20261207';
const fail=message=>{throw Object.assign(Error(message),{status:400});};
export function planCollection({orderIds,marketPrices={}},orders,products,bills,manualReturns=[]){
 if(!Array.isArray(orderIds)||!orderIds.length||orderIds.length>100||orderIds.some(id=>typeof id!=='string')||new Set(orderIds).size!==orderIds.length)fail('請勾選 1 至 100 張不重複的訂單');
 const linked=new Map();for(const bill of bills)for(const ref of bill.orders||[])linked.set(ref.id,bill);
 const selected=orderIds.map(id=>{const order=orders.find(o=>o.id===id&&o.channel==='order'&&!o.deletedAt&&['new','picking','shipped','returned'].includes(o.status));if(!order)fail('勾選的訂單已取消、刪除或不存在，請重新整理');if(order.paymentConfirmedAt||linked.get(id)?.paidAt)fail('勾選的訂單已有收款紀錄，請重新整理');return order;}).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.id.localeCompare(b.id));
 const selectedKeys=new Set(selected.map(personKey)),planned=planSettlements(orders.filter(o=>selectedKeys.has(personKey(o))),products,bills.filter(b=>selectedKeys.has(personKey(b.person))),manualReturns.filter(r=>selectedKeys.has(personKey(r.person))),marketPrices),entries=[],seen=new Set();
 for(const order of selected){const entry=planned.find(e=>e.orderIds.includes(order.id));if(!entry)fail('找不到訂單核對金額，請重新整理');const key=entry.bill.id||order.id;if(seen.has(key))continue;seen.add(key);if(entry.bill.deletedAt)fail('請先還原這張訂單的收款紀錄');if(entry.orderIds.some(id=>!orderIds.includes(id)))fail('此單屬既有合併紀錄，請一併勾選同紀錄的所有訂單');if(entry.unpricedCount)fail('請先儲存時價單價，再核對收款');entries.push(entry);}
 const total=field=>entries.reduce((sum,e)=>sum+(e.bill[field]||0),0);
 return {entries,orderCount:selected.length,personKeys:[...new Set(selected.map(personKey))],chargesCents:total('chargesCents'),creditCents:total('creditCents'),payableCents:total('payableCents'),collectedCents:entries.reduce((s,e)=>s+collectedCents(e.bill),0),remainingCents:entries.reduce((s,e)=>s+outstandingCents(e.bill),0)};
}
export function groupBillingHistory(bills){
 const groups=new Map();for(const bill of bills){const key=JSON.stringify([personKey(bill.person),bill.date]);if(!groups.has(key))groups.set(key,{key,date:bill.date,person:bill.person,bills:[],paidCents:0,orderIds:new Set()});const group=groups.get(key);group.bills.push(bill);if(bill.paidAt)group.paidCents+=bill.payableCents;for(const order of bill.orders||[])group.orderIds.add(order.id);}
 return [...groups.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.person.name.localeCompare(b.person.name,'zh-TW')).map(group=>({...group,orderCount:group.orderIds.size,orderIds:undefined}));
}
