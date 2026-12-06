import {shippedQuantity} from './fulfillment.js';
export const day=iso=>new Date(iso).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
export function analyze(orders,{from='',to='',channel='all',excludeFees=false}={}){
 const filtered=orders.filter(o=>!o.deletedAt&&(!from||day(o.createdAt)>=from)&&(!to||day(o.createdAt)<=to)&&(channel==='all'||o.channel===channel));
 const rows=new Map();let revenue=0,qty=0,returned=0,shipped=0,marketOrders=0;
 for(const o of filtered){const complete=['shipped','returned'].includes(o.status);if(!complete&&!o.items.some(i=>i.shipmentConfirmedAt))continue;if(complete&&!o.manualAmountOnly)shipped++;if(o.market)marketOrders++;
  for(const i of o.items){if(!complete&&!i.shipmentConfirmedAt)continue;const fee=!!i.fee||i.category==='額外費用'||['fee-rent','fee-electricity','fee-pillar'].includes(i.id)||['租金位子','廠電費','電費','柱錢'].includes(i.name);if(excludeFees&&(fee||o.manualAmountOnly))continue;const sent=shippedQuantity(i);if(!sent)continue;const unit=i.unit??'件',key=JSON.stringify([i.id,unit]);const row=rows.get(key)||{id:i.id,name:i.name,unit,extraFee:fee,historical:!!o.manualAmountOnly,sold:0,returned:0,net:0,revenue:0};const ret=o.returns.filter(r=>r.id===i.id).reduce((s,r)=>s+r.qty,0);row.sold+=sent;row.returned+=ret;row.net+=sent-ret;row.revenue+=(sent-ret)*i.price;rows.set(key,row);revenue+=(sent-ret)*i.price;qty+=o.manualAmountOnly?0:sent-ret;returned+=o.manualAmountOnly?0:ret;}
 }
 return {orders:filtered.length,pending:filtered.filter(o=>['new','picking'].includes(o.status)).length,shipped,marketOrders,revenue,qty,returned,rows:[...rows.values()].sort((a,b)=>b.revenue-a.revenue||b.net-a.net)};
}
