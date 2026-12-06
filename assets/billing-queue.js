import {billingDay,personKey} from './billing-model.js';
export function billingQueue(orders,bills,{person='',unpaidOnly=false}={}){
 const linked=new Map();for(const b of bills)for(const ref of b.orders||[])linked.set(ref.id,b);
 const groups=new Map();for(const order of orders.filter(o=>o.channel==='order'&&!o.deletedAt&&['new','picking','shipped','returned'].includes(o.status))){
  const date=billingDay(order.createdAt),key=JSON.stringify([personKey(order),date]);
  const bill=linked.get(order.id),paid=!!(order.paymentConfirmedAt||bill?.paidAt);
  if(unpaidOnly&&paid||person&&personKey(order)!==person)continue;
  if(!groups.has(key))groups.set(key,{key,person:order,date,orders:[]});
  groups.get(key).orders.push({order,bill,paid});
 }
 return [...groups.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.person.name.localeCompare(b.person.name,'zh-TW')).map(g=>({...g,orders:g.orders.sort((a,b)=>b.order.createdAt.localeCompare(a.order.createdAt)),paidCount:g.orders.filter(o=>o.paid).length}));
}
