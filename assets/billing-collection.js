import {buildBill,billingDay,personKey} from './billing-model.js';
const fail=message=>{throw Object.assign(Error(message),{status:400});};
export function planCollection({orderIds,marketPrices={}},orders,products,bills,manualReturns=[]){
 if(!Array.isArray(orderIds)||!orderIds.length||orderIds.length>100||orderIds.some(id=>typeof id!=='string')||new Set(orderIds).size!==orderIds.length)fail('請勾選 1 至 100 張不重複的訂單');
 const linked=new Map();for(const bill of bills)for(const ref of bill.orders||[])linked.set(ref.id,bill);
 const selected=orderIds.map(id=>{const order=orders.find(o=>o.id===id&&o.channel==='order'&&!o.deletedAt&&['new','picking','shipped','returned'].includes(o.status));if(!order)fail('勾選的訂單已取消、刪除或不存在，請重新整理');if(order.paymentConfirmedAt||linked.get(id)?.paidAt)fail('勾選的訂單已有收款紀錄，請重新整理');return order;}).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.id.localeCompare(b.id));
 const virtual=[...bills],entries=[],seen=new Set();
 for(const order of selected){const existing=linked.get(order.id);if(existing){
   if(seen.has(existing.id))continue;if(existing.deletedAt)fail('請先還原這張訂單的收款紀錄');
   if(existing.orders.some(o=>!orderIds.includes(o.id)))fail('此單屬既有合併紀錄，請一併勾選同紀錄的所有訂單');
   seen.add(existing.id);entries.push({type:'existing',orderIds:existing.orders.map(o=>o.id),bill:existing});
  }else{
   const bill=buildBill({person:{name:order.name,phone:order.phone||''},date:billingDay(order.createdAt),orderIds:[order.id],marketPrices,manualItems:[],rent:0,utilities:0},orders,products,virtual,manualReturns);
   entries.push({type:'create',orderIds:[order.id],bill});virtual.push({...bill,id:'preview-'+order.id});
  }
 }
 const total=field=>entries.reduce((sum,e)=>sum+(e.bill[field]||0),0);
 return {entries,orderCount:selected.length,personKeys:[...new Set(selected.map(personKey))],chargesCents:total('chargesCents'),creditCents:total('creditCents'),payableCents:total('payableCents')};
}
export function groupBillingHistory(bills){
 const groups=new Map();for(const bill of bills){const key=JSON.stringify([personKey(bill.person),bill.date]);if(!groups.has(key))groups.set(key,{key,date:bill.date,person:bill.person,bills:[],paidCents:0,orderIds:new Set()});const group=groups.get(key);group.bills.push(bill);if(bill.paidAt)group.paidCents+=bill.payableCents;for(const order of bill.orders||[])group.orderIds.add(order.id);}
 return [...groups.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.person.name.localeCompare(b.person.name,'zh-TW')).map(group=>({...group,orderCount:group.orderIds.size,orderIds:undefined}));
}
