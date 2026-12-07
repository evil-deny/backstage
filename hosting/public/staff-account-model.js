import {paidPortionCents} from './payment-model.js';
import {bonusSummary,awardProgress,defaultBonusSettings,attendanceProgress} from './bonus-model.js';
import {personKey,billingDay} from './billing-model.js';
import {shippedQuantity} from './fulfillment.js';
export function billAccountEmails(bill,orders,memberEmails=[]){
 const ids=new Set((bill.orders||[]).map(o=>o.id)),linked=orders.filter(o=>ids.has(o.id)&&o.orderedBy).map(o=>o.orderedBy);
 if(linked.length)return [...new Set(linked)];
 const owners=[...new Set(orders.filter(o=>o.channel==='order'&&o.orderedBy&&personKey(o)===personKey(bill.person)&&bill.createdAt&&o.createdAt<=bill.createdAt).map(o=>o.orderedBy))];
 const members=owners.filter(email=>memberEmails.includes(email));return members.length===1?members:owners.length===1?owners:[];
}
export function staffAccountSummary(email,orders,bills,settings=defaultBonusSettings(),month,memberEmails=[],attendanceRecords=[],returnRecords=[]){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<2000)throw Object.assign(Error('請選擇有效月份'),{status:400});
 const first=new Date(month+'-01T00:00:00Z'),last=new Date(first);last.setUTCMonth(last.getUTCMonth()+1);last.setUTCDate(0);
 const own=orders.filter(o=>o.channel==='order'&&o.orderedBy===email&&!o.deletedAt),ownIds=new Set(own.map(o=>o.id));
 const related=bills.filter(b=>Array.isArray(b.accountEmails)?b.accountEmails.includes(email):(b.orders||[]).some(o=>ownIds.has(o.id))||billAccountEmails(b,orders,memberEmails).includes(email));
 const paidIds=new Set(related.filter(b=>b.paidAt).flatMap(b=>(b.orders||[]).map(o=>o.id)));
 const unpaid=own.filter(o=>['shipped','returned'].includes(o.status)&&!o.paymentConfirmedAt&&!paidIds.has(o.id)&&(o.total-(o.returns||[]).reduce((s,r)=>s+r.price*r.qty,0)>0||o.items.some(i=>i.market&&shippedQuantity(i)>0)));
 const bonus=bonusSummary(own,related,{...settings,includeFees:false},{from:month+'-01',to:last.toISOString().slice(0,10)},returnRecords.filter(r=>r.orderedBy===email));
 // Attendance is recorded by person; only attach identities uniquely owned by this account.
 const ownKeys=new Set(own.map(personKey)),owners=new Map();for(const order of orders.filter(o=>o.channel==='order'&&o.orderedBy)){const key=personKey(order);if(!owners.has(key))owners.set(key,new Set());owners.get(key).add(order.orderedBy);}
 const states=new Map();for(const record of attendanceRecords.filter(r=>ownKeys.has(r.key)&&owners.get(r.key)?.size===1))for(const [date,status]of Object.entries(record.days||{})){if(!date.startsWith(month)||!['work','rest'].includes(status))continue;if(!states.has(date))states.set(date,new Set());states.get(date).add(status);}
 const attendance=attendanceProgress(month,Object.fromEntries([...states].filter(([,values])=>values.size===1).map(([date,values])=>[date,[...values][0]])));
 const progress=awardProgress(bonus.amountCents,settings);
 const electricity=b=>Math.max(0,b.utilitiesCents||0)+(b.lines||[]).filter(i=>i.id==='fee-electricity'||['電費','廠電費'].includes(i.name)).reduce((s,i)=>s+i.grossCents,0);
 const monthBills=related.filter(b=>b.date?.slice(0,7)===month),billedCents=monthBills.reduce((s,b)=>s+electricity(b),0),paidCents=monthBills.reduce((s,b)=>s+paidPortionCents(b,electricity(b)),0),targetCents=1000000;
 const pillarRecords=monthBills.flatMap(b=>{const amountCents=paidPortionCents(b,(b.lines||[]).filter(i=>i.id==='fee-pillar'||i.name==='柱錢').reduce((sum,i)=>sum+i.grossCents,0));return amountCents>0?[{id:b.id,date:b.date,paidAt:b.paidAt,amountCents}]:[];}).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
 const pillar={paidCents:pillarRecords.reduce((sum,r)=>sum+r.amountCents,0),records:pillarRecords};
 return {month,pillar,unpaidCount:unpaid.length,monthUnpaidCount:unpaid.filter(o=>billingDay(o.createdAt).startsWith(month)).length,pendingCount:own.filter(o=>['new','picking'].includes(o.status)).length,
 bonus:{grossCents:bonus.grossCents,returnCents:bonus.returnCents,amountCents:bonus.amountCents,unpricedCount:bonus.unpricedCount,...progress,attendance:{awardCents:attendance.awardCents,workDays:attendance.workDays,qualified:attendance.qualified,status:attendance.status},totalAwardCents:progress.awardCents+attendance.awardCents,tiers:settings.tiers,mode:settings.mode},
 electricity:{targetCents,billedCents,paidCents,pendingCents:billedCents-paidCents,remainingCents:Math.max(0,targetCents-paidCents),unbilledCents:Math.max(0,targetCents-billedCents),overpaidCents:Math.max(0,paidCents-targetCents)}};
}
