export function expenseBreakdown(report){
 const amounts=new Map();
 const add=(name,value)=>{if(value>0)amounts.set(name,(amounts.get(name)||0)+value);};
 add('補貨獎金',report.replenishmentBonusCents||0);
 add('全勤獎金',report.attendanceBonusCents||0);
 for(const entry of report.entries||[])if(entry.kind==='expense'&&!report.duplicateBonusEntries?.includes(entry))add(entry.name,entry.amountCents);
 const base=report.netRevenueCents;
 const percent=value=>base>0?value/base*100:null;
 const rows=[...amounts].map(([name,cents])=>({name,cents,percent:percent(cents)})).sort((a,b)=>b.cents-a.cents||a.name.localeCompare(b.name,'zh-TW'));
 const total=rows.reduce((sum,row)=>sum+row.cents,0);
 if(total>0){
  const shares=rows.map((row,index)=>({index,exact:row.cents/total*10000}));
  for(const share of shares)rows[share.index].shareBasisPoints=Math.floor(share.exact);
  let remaining=10000-rows.reduce((sum,row)=>sum+row.shareBasisPoints,0);
  for(const share of [...shares].sort((a,b)=>(b.exact%1)-(a.exact%1)||a.index-b.index)){if(remaining--<=0)break;rows[share.index].shareBasisPoints++;}
 }
 return {totalCents:report.expenseCents,totalPercent:percent(report.expenseCents),rows};
}
