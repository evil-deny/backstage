// Original order quantity stays immutable; shipment and picking quantities are separate.
export function shippedQuantity(item){return Number.isSafeInteger(item.shippedQty)?Math.max(0,Math.min(item.qty,item.shippedQty)):item.picked===false?0:item.qty;}
export function plannedQuantity(item){return Number.isSafeInteger(item.pickQty)?Math.max(0,Math.min(item.qty,item.pickQty)):item.qty;}

export const selectedQuantity=item=>item.picked?plannedQuantity(item):0;
// Old new orders were checked automatically; retain manually saved picking orders.
export function normalizePicking(order){return order.status==='new'&&!order.pickSelectionVersion?{...order,pickSelectionVersion:1,items:order.items.map(item=>({...item,picked:false,pickQty:plannedQuantity(item)}))}:order;}

export const shortageQuantity=(order,item)=>order.shortagePolicy==='backorder'&&(['shipped','returned'].includes(order.status)||!!item.shipmentConfirmedAt)&&item.category!=='額外費用'&&!item.fee?Math.max(0,item.qty-shippedQuantity(item)):0;
export const shortageItems=order=>order.items.filter(item=>shortageQuantity(order,item)>0).map(item=>({...item,qty:shortageQuantity(order,item)}));

export function shippingDisplayItems(order,productFor=()=>null){
 const rank={'冷藏':0,'冷凍':1,'乾貨':2};return order.items.map((item,index)=>({...item,storage:item.storage||productFor(item.id)?.storage||'其他',category:item.category||productFor(item.id)?.category||(item.custom?'客製化品項':'未分類'),originalIndex:index})).filter(item=>shippingGroupKey(item)!==null).sort((a,b)=>(rank[a.storage]??3)-(rank[b.storage]??3)||a.originalIndex-b.originalIndex);
}

export const isBuji=item=>!item.custom&&(item.id==='p218'||String(item.name||'').normalize('NFKC').trim()==='布雞');
export const isSpicyTofu=item=>!item.custom&&(item.id==='p222'||String(item.name||'').normalize('NFKC').trim()==='麻辣臭豆腐');
export const isAutomaticProduct=item=>!item.custom&&(isBuji(item)||(isDailySupply(item)&&!isSpicyTofu(item)));
export const isDailySupply=item=>String(item.category||'').trim()==='每日叫貨';
export const canStaffReturn=item=>!item.custom&&String(item.name||'').includes('麵腸');

export function shippingGroupKey(item){if(item.fee||item.category==='額外費用'||['fee-rent','fee-rent-2','fee-electricity','fee-pillar'].includes(item.id)||isBuji(item))return null;if(isSpicyTofu(item))return 'spicy-tofu';if(isDailySupply(item))return null;const category=String(item.category||'');return category.includes('公司庫存')?'company':category.startsWith('兩天一次')?'two-day':'other';}
export const shippingGroupLabel=key=>key==='company'?'公司庫存':key==='two-day'?'兩天一次':key==='spicy-tofu'?'麻辣臭豆腐':'其他品項';
export const reservedQuantity=(order,item)=>!order.deletedAt&&['new','picking'].includes(order.status)&&!item.shipmentConfirmedAt?item.qty:0;
export const hasConfirmedShipment=order=>['shipped','returned'].includes(order.status)||order.items.some(item=>!!item.shipmentConfirmedAt);

export function staffReturnQuantity(order,item,now=new Date()){if(order.deletedAt||order.archivedAt||order.returnClosedAt||!['new','picking','shipped','returned'].includes(order.status)||!canStaffReturn(item))return 0;if(!['shipped','returned'].includes(order.status)&&!item.shipmentConfirmedAt)return 0;const returned=(order.returns||[]).filter(r=>r.id===item.id).reduce((sum,r)=>sum+(Number(r.qty)||0),0);return Math.max(0,shippedQuantity(item)-returned);}

// Kept for older clients; returns have no time limit.
export function returnWindow(){return {eligible:true,deadline:null,daysLeft:null};}

export const hasManualShipment=order=>['shipped','returned'].includes(order.status)||order.items.some(item=>!!item.shipmentConfirmedAt&&!item.automaticShipment);
