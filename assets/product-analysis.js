import {shippedQuantity} from './fulfillment.js';
import {unitCostCents,catalogQuantity} from './unit-cost.js?v=quantity-conversion-v1';
const day=value=>{const d=new Date(value);return value&&Number.isFinite(d.getTime())?d.toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}):'';};
const isFee=i=>i.fee||i.category==='額外費用'||String(i.id||'').startsWith('fee-')||/^(租金位子|廠電費|電費|柱錢)/.test(i.name||'');
const qty=n=>typeof n==='number'&&Number.isFinite(n)&&n>0?n:0;
export function analyzeProducts(orders,products,{from='',to='',channel='all',bills=[],manualReturns=[],sort='profit'}={}){
 const catalog=new Map(products.map(p=>[p.id,p])),prices=new Map(),rows=new Map();let shippedOrders=0;
 for(const b of bills)for(const line of b.lines||[])if(Number.isSafeInteger(line.unitPriceCents))prices.set(JSON.stringify([line.orderId,line.id]),line.unitPriceCents);
 const inRange=date=>date&&(!from||date>=from)&&(!to||date<=to);
 const price=(o,i)=>{const saved=prices.get(JSON.stringify([o.id,i.id]));if(saved!==undefined)return saved;if(Number.isSafeInteger(i.settlementPriceCents))return i.settlementPriceCents;const cents=Math.round(i.price*100);return i.market||i.price===0||!Number.isSafeInteger(cents)||cents<0?null:cents;};
 const rowFor=(item,unit)=>{const key=JSON.stringify([item.id,unit]),p=catalog.get(item.id);if(!rows.has(key))rows.set(key,{id:item.id,name:p?.name||item.name||'未記錄商品',unit,noodle:!item.custom&&[item.name,p?.name].some(n=>String(n||'').includes('麵腸')),soldQty:0,returnedQty:0,salesCents:0,returnCents:0,unpricedQty:0});return rows.get(key);};
 for(const o of orders){if(o.deletedAt||o.manualAmountOnly||(channel!=='all'&&o.channel!==channel))continue;const complete=['shipped','returned'].includes(o.status),inSaleRange=inRange(day(o.createdAt));let included=false;
  for(const i of o.items||[]){if(isFee(i))continue;const product=catalog.get(i.id),sent=complete||i.shipmentConfirmedAt?shippedQuantity(i):0,normalized=catalogQuantity(product,i.unit,sent,o.channel),unit=normalized.unit,p=price(o,i);
   if(inSaleRange&&sent>0){const row=rowFor(i,unit);row.soldQty+=normalized.qty;if(p===null)row.unpricedQty+=sent;else row.salesCents+=Math.round(sent*p);included=true;}
   for(const r of o.returns||[]){if(r.id!==i.id||r.deletedAt||!qty(r.qty)||!inRange(day(r.returnedAt||o.createdAt)))continue;const row=rowFor(i,unit);row.returnedQty+=catalogQuantity(product,r.unit||i.unit,r.qty,o.channel).qty;if(p===null)row.unpricedQty+=r.qty;else row.returnCents+=Math.round(r.qty*p);}
  }
  if(included)shippedOrders++;
 }
 if(channel!=='customer')for(const r of manualReturns){if(r.source!=='staff-return'||r.deletedAt||!qty(r.qty)||!inRange(r.date))continue;const p=catalog.get(r.productId),normalized=catalogQuantity(p,r.inventoryUnit||r.unit||'包',r.qty),row=rowFor({id:r.productId||'return:'+r.id,name:r.name||p?.name||'麵腸'},normalized.unit);row.returnedQty+=normalized.qty;if(Number.isSafeInteger(r.amountCents))row.returnCents+=r.amountCents;else if(Number.isSafeInteger(r.unitPriceCents))row.returnCents+=Math.round(r.qty*r.unitPriceCents);else row.unpricedQty+=r.qty;}
 let revenueCents=0,knownCostCents=0,noodleReturnedQty=0,missingCostCount=0,unpricedQty=0;
 const output=[...rows.values()].map(row=>{const netQty=Number((row.soldQty-row.returnedQty).toFixed(6)),converted=unitCostCents(catalog.get(row.id),row.unit),missingCostReason=netQty===0?null:converted.reason||null,costCents=missingCostReason?null:netQty===0?0:Math.round(converted.value*netQty),netRevenueCents=row.salesCents-row.returnCents,grossProfitCents=costCents===null||row.unpricedQty>0?null:netRevenueCents-costCents;revenueCents+=netRevenueCents;knownCostCents+=costCents||0;noodleReturnedQty+=row.noodle?row.returnedQty:0;missingCostCount+=missingCostReason?1:0;unpricedQty+=row.unpricedQty;return {...row,netQty,revenueCents:netRevenueCents,unitCostCents:converted.reason?null:converted.value,costCents,grossProfitCents,missingCostReason};}).sort((a,b)=>b.revenueCents-a.revenueCents||a.name.localeCompare(b.name,'zh-TW'));
 const byProfit=(a,b)=>(a.grossProfitCents===null)-(b.grossProfitCents===null)||(b.grossProfitCents??0)-(a.grossProfitCents??0)||b.revenueCents-a.revenueCents||a.name.localeCompare(b.name,'zh-TW')||a.unit.localeCompare(b.unit,'zh-TW')||a.id.localeCompare(b.id);
 const ranked=[...output].sort(byProfit);let rank=0,previous=null;
 ranked.forEach((r,index)=>{r.grossMarginPercent=r.grossProfitCents===null||r.revenueCents<=0?null:r.grossProfitCents/r.revenueCents*100;if(r.grossProfitCents===null){r.profitRank=null;return;}if(r.grossProfitCents!==previous)rank=index+1;r.profitRank=rank;previous=r.grossProfitCents;});
 const grossProfitCents=missingCostCount||unpricedQty?null:revenueCents-knownCostCents;
 return {rows:sort==='revenue'?output:ranked,revenueCents,knownCostCents,costCents:missingCostCount?null:knownCostCents,grossProfitCents,grossMarginPercent:grossProfitCents===null||revenueCents<=0?null:grossProfitCents/revenueCents*100,noodleReturnedQty,missingCostCount,unpricedQty,shippedOrders};
}
export function productAnalysisCSV(analysis,codeFor=r=>r.id){return [['商品編號','商品','販售單位','麵腸退貨數量（包）','淨銷售額（元）','商品成本（元）','商品毛利（元）','毛利率（%）','毛利排行'],...analysis.rows.map(r=>[codeFor(r),r.name,r.unit,r.noodle?r.returnedQty:'',r.unpricedQty?'已知 '+r.revenueCents/100+'（時價待定）':r.revenueCents/100,r.costCents===null?'成本待補':r.costCents/100,r.grossProfitCents===null?(r.missingCostReason?'成本待補':'時價待定'):r.grossProfitCents/100,r.grossMarginPercent===null?(r.grossProfitCents===null?'待確認':'—'):Number(r.grossMarginPercent.toFixed(1)),r.profitRank??'待確認'])];}
