export function depreciationForMonth(assets,month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return [];
 const index=s=>{const [y,m]=s.slice(0,7).split('-').map(Number);return y*12+m-1;};
 return assets.filter(a=>a.kind==='asset'&&!a.deletedAt&&/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(a.date||'')&&Number.isSafeInteger(a.lifeMonths)&&a.lifeMonths>0&&Number.isSafeInteger(a.amountCents)&&Number.isSafeInteger(a.residualCents)&&a.residualCents>=0&&a.amountCents>a.residualCents).map(a=>{
  const elapsed=index(month)-index(a.date),depreciable=a.amountCents-a.residualCents;
  const cumulative=n=>Math.round(depreciable*Math.max(0,Math.min(n,a.lifeMonths))/a.lifeMonths);
  const accumulated=cumulative(elapsed+1),current=accumulated-cumulative(elapsed);
  return {...a,currentCents:current,accumulatedCents:accumulated,bookCents:a.amountCents-accumulated};
 }).filter(a=>index(month)>=index(a.date));
}
