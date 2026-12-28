export const expenseChecks=[
 {name:'薪資與勞健保',aliases:['薪資','薪水','工資','勞健保','勞保','健保','人事'],note:'含雇主負擔的保費與退休金'},
 {name:'租金與水電',aliases:['租金','水電','電費','水費','廠電費'],note:'自用場地租金與水電支出'},
 {name:'運輸與油資',aliases:['運費','運輸','油資','油費','配送','車資'],note:'配送、進貨運費須依用途分類'},
 {name:'包材與耗材',aliases:['包材','耗材','包裝','膠袋'],note:'注意是否已含在商品成本'},
 {name:'折舊',aliases:['折舊'],note:'依固定資產直線折舊，另核對手動登記是否重複'},
 {name:'維修',aliases:['維修','修繕'],note:'設備、冷藏車與冷凍設備'},
 {name:'耗損與報廢',aliases:['耗損','報廢','盤損','損耗'],note:'避免與商品成本重複計列'},
 {name:'手續費與保險',aliases:['手續費','保險','刷卡費'],note:'支付平台、銀行及營業保險'},
 {name:'補貨獎金',aliases:['補貨獎金'],note:'依系統當月計提'},
 {name:'全勤獎金',aliases:['全勤獎金'],note:'依已登記出攤紀錄計提'}
];
export function priorMonth(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return '';
 const [year,m]=month.split('-').map(Number);
 return new Date(Date.UTC(year,m-2,1)).toISOString().slice(0,7);
}
export function coverage(report){
 const entries=(report.entries||[]).filter(e=>!report.duplicateBonusEntries?.includes(e));
 return expenseChecks.map(check=>{
  const matches=entries.filter(e=>e.kind==='expense'&&check.aliases.some(a=>e.name.includes(a)));
  const automatic=check.name==='補貨獎金'?report.replenishmentBonusCents:check.name==='全勤獎金'?report.attendanceBonusCents:check.name==='折舊'?report.depreciationCents:0;
  return {...check,cents:matches.reduce((n,e)=>n+e.amountCents,0)+(automatic||0),recorded:matches.length>0||automatic>0};
 });
}
export function ratioMetrics(report){
 return [
  {name:'商品成本率',value:report.costRate},
  {name:'營業費用率',value:report.expenseRate},
  {name:'營業利益率',value:report.operatingMargin},
  {name:'毛利率',value:report.grossMargin}
 ];
}
