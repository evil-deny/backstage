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

// The report's net sales are the denominator for every displayed ratio.
export function revenueBreakdown(report){
 const base=report.netRevenueCents;
 const expenses=expenseBreakdown(report).rows;
 const items=[
  {name:'商品成本',cents:report.costCents||0},
  ...expenses.map(row=>({name:'費用 · '+row.name,cents:row.cents})),
  {name:'營業利益',cents:report.operatingProfitCents||0}
 ];
 const rows=items.map(row=>({...row,percent:base>0?row.cents/base*100:null}));
 const canDraw=base>0&&rows.slice(0,-1).every(row=>row.cents>=0)&&report.expenseCents>=0;
 let remaining=Math.max(0,base);
 const slices=canDraw?rows.map(row=>{
  const visibleCents=Math.min(remaining,Math.max(0,row.cents));
  remaining-=visibleCents;
  return {...row,visiblePercent:visibleCents/base*100};
 }):[];
 return {base,rows,slices,canDraw,overflow:Math.max(0,(report.costCents||0)+(report.expenseCents||0)-base)};
}
