// Original order quantity stays immutable; shipment and picking quantities are separate.
export function shippedQuantity(item){return Number.isSafeInteger(item.shippedQty)?Math.max(0,Math.min(item.qty,item.shippedQty)):item.picked===false?0:item.qty;}
export function plannedQuantity(item){return Number.isSafeInteger(item.pickQty)?Math.max(0,Math.min(item.qty,item.pickQty)):item.qty;}

export const selectedQuantity=item=>item.picked?plannedQuantity(item):0;
// Old new orders were checked automatically; retain manually saved picking orders.
export function normalizePicking(order){return order.status==='new'&&!order.pickSelectionVersion?{...order,pickSelectionVersion:1,items:order.items.map(item=>({...item,picked:false,pickQty:plannedQuantity(item)}))}:order;}
