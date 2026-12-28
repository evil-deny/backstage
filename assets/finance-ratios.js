export function expenseBreakdown(report){
 const amounts=new Map();
 const add=(name,value)=>{if(value>0)amounts.set(name,(amounts.get(name)||0)+value);};
 add('補貨獎金',report.replenishmentBonusCents||0);
 add('全勤獎金',report.attendanceBonusCents||0);
 for(const entry of report.entries||[])if(entry.kind==='expense'&&!report.duplicateBonusEntries?.includes(entry))add(entry.name,entry.amountCents);
 const base=report.netRevenueCents;
 const percent=value=>base>0?value/base*100:null;
 return {totalCents:report.expenseCents,totalPercent:percent(report.expenseCents),rows:[...amounts].map(([name,cents])=>({name,cents,percent:percent(cents)})).sort((a,b)=>b.cents-a.cents||a.name.localeCompare(b.name,'zh-TW'))};
}
