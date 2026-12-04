// Original order quantity stays immutable; shipment and picking quantities are separate.
export function shippedQuantity(item){return Number.isSafeInteger(item.shippedQty)?Math.max(0,Math.min(item.qty,item.shippedQty)):item.picked===false?0:item.qty;}
export function plannedQuantity(item){return Number.isSafeInteger(item.pickQty)?Math.max(0,Math.min(item.qty,item.pickQty)):item.qty;}

export const selectedQuantity=item=>item.picked?plannedQuantity(item):0;
// Old new orders were checked automatically; retain manually saved picking orders.
export function normalizePicking(order){return order.status==='new'&&!order.pickSelectionVersion?{...order,pickSelectionVersion:1,items:order.items.map(item=>({...item,picked:false,pickQty:plannedQuantity(item)}))}:order;}

export const shortageQuantity=(order,item)=>order.shortagePolicy==='backorder'&&(['shipped','returned'].includes(order.status)||!!item.shipmentConfirmedAt)&&item.category!=='額外費用'&&!item.fee?Math.max(0,item.qty-shippedQuantity(item)):0;
export const shortageItems=order=>order.items.filter(item=>shortageQuantity(order,item)>0).map(item=>({...item,qty:shortageQuantity(order,item)}));

export function shippingDisplayItems(order,productFor=()=>null){
 const rank={'冷藏':0,'冷凍':1,'乾貨':2};return order.items.map((item,index)=>({...item,storage:item.storage||productFor(item.id)?.storage||'其他',category:item.category||productFor(item.id)?.category||(item.custom?'客製化品項':'未分類'),originalIndex:index})).filter(item=>!isDailySupply(item)&&item.category!=='額外費用'&&!item.fee&&!['fee-rent','fee-rent-2','fee-electricity'].includes(item.id)).sort((a,b)=>(rank[a.storage]??3)-(rank[b.storage]??3)||a.originalIndex-b.originalIndex);
}

export const isDailySupply=item=>String(item.category||'').trim()==='每日叫貨';
export const canStaffReturn=item=>!item.custom&&String(item.name||'').includes('麵腸');

export function shippingGroupKey(item){if(isDailySupply(item)||item.fee||item.category==='額外費用'||['fee-rent','fee-rent-2','fee-electricity'].includes(item.id))return null;const category=String(item.category||'');return category.includes('公司庫存')?'company':category.startsWith('兩天一次')?'two-day':'other';}
export const shippingGroupLabel=key=>key==='company'?'公司庫存':key==='two-day'?'兩天一次':'其他品項';
export const reservedQuantity=(order,item)=>!order.deletedAt&&['new','picking'].includes(order.status)&&!item.shipmentConfirmedAt?item.qty:0;
export const hasConfirmedShipment=order=>['shipped','returned'].includes(order.status)||order.items.some(item=>!!item.shipmentConfirmedAt);
