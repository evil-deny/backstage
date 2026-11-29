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
export function bonusSummary(orders,bills,settings,{from='',to=''}={}){
 const prices=new Map();for(const bill of bills)for(const line of bill.lines||[])prices.set(JSON.stringify([line.orderId,line.id]),line.unitPriceCents);
 const people=new Map();
 for(const order of orders){
  if(order.channel!=='order'||order.deletedAt||!['new','picking','shipped','returned'].includes(order.status))continue;
  const date=day(order.createdAt);if(from&&date<from||to&&date>to)continue;
  let amountCents=0,unpricedCount=0,included=false;
  for(const item of order.items){
   if(!settings.includeFees&&(item.category==='額外費用'||item.fee||['fee-rent','fee-electricity'].includes(item.id)))continue;
   included=true;const price=item.market||item.price===0?prices.get(JSON.stringify([order.id,item.id])):Math.round(item.price*100);
   if(!Number.isSafeInteger(price)||price<0){unpricedCount++;continue;}amountCents+=Math.round(price*item.qty);
  }
  if(!included)continue;
  const key=personKey(order),person=people.get(key)||{key,name:order.name,phone:order.phone||'',amountCents:0,unpricedCount:0,orderCount:0,days:new Map()};
  const entry=person.days.get(date)||{date,amountCents:0,unpricedCount:0,orderCount:0};entry.amountCents+=amountCents;entry.unpricedCount+=unpricedCount;entry.orderCount++;person.days.set(date,entry);
  person.amountCents+=amountCents;person.unpricedCount+=unpricedCount;person.orderCount++;
  if(!Number.isSafeInteger(person.amountCents))invalid('累計金額超過可計算上限，請縮小日期範圍');people.set(key,person);
 }
 const rows=[...people.values()].map(person=>{let cumulativeCents=0,pending=0;return {...person,...awardProgress(person.amountCents,settings),days:[...person.days.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(entry=>{cumulativeCents+=entry.amountCents;pending+=entry.unpricedCount;return {...entry,cumulativeCents,cumulativeUnpricedCount:pending,...awardProgress(cumulativeCents,settings)};})};}).sort((a,b)=>b.amountCents-a.amountCents||a.name.localeCompare(b.name,'zh-Hant'));
 return {rows,amountCents:rows.reduce((s,p)=>s+p.amountCents,0),awardCents:rows.reduce((s,p)=>s+p.awardCents,0),unpricedCount:rows.reduce((s,p)=>s+p.unpricedCount,0),qualified:rows.filter(p=>p.achieved>0).length};
}

export function attendanceCalendar(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))invalid('請選擇有效月份');
 const first=new Date(month+'-01T00:00:00Z'),last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0));
 const start=new Date(first);start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);const end=new Date(last);end.setUTCDate(end.getUTCDate()+(7-end.getUTCDay())%7);
 const dates=[];for(const d=new Date(start);d<=end;d.setUTCDate(d.getUTCDate()+1))dates.push(d.toISOString().slice(0,10));return dates;
}
export function attendanceProgress(month,days={}){
 const dates=attendanceCalendar(month),monthDates=dates.filter(d=>d.startsWith(month)),workDays=monthDates.filter(d=>days[d]==='work').length,missing=dates.filter(d=>!days[d]).length;
 const weeks=[];for(let i=0;i<dates.length;i+=7){const week=dates.slice(i,i+7),rest=week.filter(d=>days[d]==='rest').length;weeks.push({from:week[0],to:week[6],rest,missing:week.filter(d=>!days[d]).length,passed:week.every(d=>days[d])&&rest<=2});}
 const qualified=missing===0&&workDays>=22&&weeks.every(w=>w.passed);
 return {workDays,missing,weeks,qualified,awardCents:qualified?200000:0,status:missing?'待完成登記':qualified?'符合全勤':'未符合全勤'};
}
