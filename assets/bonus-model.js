export const defaultBonusSettings=()=>({period:'month',mode:'cumulative',includeFees:false,tiers:[{thresholdCents:18000000,rewardCents:200000},{thresholdCents:30000000,rewardCents:200000},{thresholdCents:40000000,rewardCents:400000},{thresholdCents:50000000,rewardCents:500000}]});
const invalid=message=>{throw Object.assign(Error(message),{status:400});};
const moneyCents=value=>{if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1e8||Math.abs(value*100-Math.round(value*100))>.00001)invalid('門檻與獎金請填非負金額，最多兩位小數');return Math.round(value*100);};
export function normalizeBonusSettings(input){
 if(!input||!['month','all','custom'].includes(input.period)||!['highest','cumulative'].includes(input.mode)||typeof input.includeFees!=='boolean'||!Array.isArray(input.tiers)||input.tiers.length>20)invalid('獎金規則格式錯誤');
 const tiers=input.tiers.map(t=>{const thresholdCents=moneyCents(t?.threshold),rewardCents=moneyCents(t?.reward);if(!thresholdCents)invalid('達標門檻必須大於 0');return {thresholdCents,rewardCents};}).sort((a,b)=>a.thresholdCents-b.thresholdCents);
 if(new Set(tiers.map(t=>t.thresholdCents)).size!==tiers.length)invalid('達標門檻不可重複');
 return {period:input.period,mode:input.mode,includeFees:input.includeFees,tiers};
}
export function awardProgress(amountCents,settings){
 const tiers=settings.tiers||[],achieved=tiers.filter(t=>amountCents>=t.thresholdCents),next=tiers.find(t=>amountCents<t.thresholdCents);
 const awardCents=settings.mode==='cumulative'?achieved.reduce((s,t)=>s+t.rewardCents,0):(achieved.at(-1)?.rewardCents??0);
 return {configured:tiers.length>0,awardCents,achieved:achieved.length,nextThresholdCents:next?.thresholdCents??null,remainingCents:next?Math.max(0,next.thresholdCents-amountCents):0};
}
const day=iso=>new Date(iso).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
const personKey=p=>JSON.stringify([String(p.name||'').trim(),String(p.phone||'').replace(/[\s-]/g,'')]);
export function bonusSummary(orders,bills,settings,{from='',to=''}={},returnRecords=[]){
 const prices=new Map();for(const bill of bills)for(const line of bill.lines||[])prices.set(JSON.stringify([line.orderId,line.id]),line.unitPriceCents);
 const people=new Map(),inRange=date=>!!date&&(!from||date>=from)&&(!to||date<=to),fee=item=>item.category==='額外費用'||item.fee||['fee-rent','fee-rent-2','fee-electricity','fee-pillar'].includes(item.id);
 function add(person,date,{grossCents=0,returnCents=0,unpricedCount=0,orderId=null,returnCount=0}={}){if(!inRange(date))return;const key=personKey(person),p=people.get(key)||{key,name:person.name,phone:person.phone||'',grossCents:0,returnCents:0,amountCents:0,unpricedCount:0,orderIds:new Set(),returnCount:0,days:new Map()},d=p.days.get(date)||{date,grossCents:0,returnCents:0,amountCents:0,unpricedCount:0,orderIds:new Set(),returnCount:0};for(const record of [p,d]){record.grossCents+=grossCents;record.returnCents+=returnCents;record.amountCents+=grossCents-returnCents;record.unpricedCount+=unpricedCount;record.returnCount+=returnCount;if(orderId)record.orderIds.add(orderId);}p.days.set(date,d);people.set(key,p);if(![p.grossCents,p.returnCents,p.amountCents].every(Number.isSafeInteger))invalid('累計金額超過可計算上限，請縮小日期範圍');}
 for(const order of orders){
  if(order.channel!=='order'||order.deletedAt||!['new','picking','shipped','returned'].includes(order.status))continue;
  const date=day(order.createdAt);
  for(const item of order.items){if(!settings.includeFees&&fee(item))continue;
   const price=item.market||item.price===0?prices.get(JSON.stringify([order.id,item.id])):Math.round(item.price*100),known=Number.isSafeInteger(price)&&price>=0;
   add(order,date,{grossCents:known?Math.round(price*item.qty):0,unpricedCount:known?0:1,orderId:order.id});
   for(const returned of (order.returns||[]).filter(r=>r.id===item.id&&r.qty>0)){const raw=returned.returnedAt||order.returnedAt||order.createdAt,returnDate=day(raw);add(order,returnDate,{returnCents:known?Math.round(price*returned.qty):0,unpricedCount:known?0:1,returnCount:1});}
  }
 }
 for(const entry of returnRecords.filter(r=>r.source==='staff-return'&&!r.deletedAt&&r.qty>0))add(entry.person,entry.date,{returnCents:entry.amountCents,returnCount:1});
 const rows=[...people.values()].map(p=>{let cumulativeCents=0,pending=0;return {...p,orderCount:p.orderIds.size,orderIds:undefined,...awardProgress(p.amountCents,settings),days:[...p.days.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(d=>{cumulativeCents+=d.amountCents;pending+=d.unpricedCount;return {...d,orderCount:d.orderIds.size,orderIds:undefined,cumulativeCents,cumulativeUnpricedCount:pending,...awardProgress(cumulativeCents,settings)};})};}).sort((a,b)=>b.amountCents-a.amountCents||a.name.localeCompare(b.name,'zh-Hant'));
 return {rows,grossCents:rows.reduce((s,p)=>s+p.grossCents,0),returnCents:rows.reduce((s,p)=>s+p.returnCents,0),amountCents:rows.reduce((s,p)=>s+p.amountCents,0),awardCents:rows.reduce((s,p)=>s+p.awardCents,0),unpricedCount:rows.reduce((s,p)=>s+p.unpricedCount,0),qualified:rows.filter(p=>p.achieved>0).length};
}

export function attendanceCalendar(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))invalid('請選擇有效月份');
 const first=new Date(month+'-01T00:00:00Z'),count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
 return Array.from({length:count},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
}
export function attendanceProgress(month,days={}){
 const dates=attendanceCalendar(month),workDays=dates.filter(d=>days[d]==='work').length,missing=dates.filter(d=>!['work','rest'].includes(days[d])).length;
 const qualified=workDays>=22;
 return {workDays,missing,weeks:[],qualified,awardCents:qualified?200000:0,status:qualified?'符合全勤':`尚差 ${22-workDays} 天`};
}
