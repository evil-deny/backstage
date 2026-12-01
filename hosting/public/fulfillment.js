// Original order quantity stays immutable; shipment and picking quantities are separate.
export function shippedQuantity(item){return Number.isSafeInteger(item.shippedQty)?Math.max(0,Math.min(item.qty,item.shippedQty)):item.picked===false?0:item.qty;}
export function plannedQuantity(item){return Number.isSafeInteger(item.pickQty)?Math.max(0,Math.min(item.qty,item.pickQty)):item.qty;}

export const selectedQuantity=item=>item.picked?plannedQuantity(item):0;
// Old new orders were checked automatically; retain manually saved picking orders.
export function normalizePicking(order){return order.status==='new'&&!order.pickSelectionVersion?{...order,pickSelectionVersion:1,items:order.items.map(item=>({...item,picked:false,pickQty:plannedQuantity(item)}))}:order;}

export const shortageQuantity=(order,item)=>order.shortagePolicy==='backorder'&&['shipped','returned'].includes(order.status)&&item.category!=='額外費用'&&!item.fee?Math.max(0,item.qty-shippedQuantity(item)):0;
export const shortageItems=order=>order.items.filter(item=>shortageQuantity(order,item)>0).map(item=>({...item,qty:shortageQuantity(order,item)}));
