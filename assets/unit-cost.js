const unitKey=value=>String(value||'').normalize('NFKC').replace(/[\s()（）]/g,'').replace(/^1(?=[^\d])/,'');
export function catalogQuantity(product,unit,quantity,channel='order'){
 const orderUnit=product?.orderUnit||unit||'件',customerUnit=product?.customerUnit||unit||'件',ratio=product?.customerUnitsPerOrderUnit;
 if(channel==='customer'){
  if(unitKey(unit)===unitKey(orderUnit)&&unitKey(orderUnit)!==unitKey(customerUnit)&&Number.isFinite(ratio)&&ratio>0)return {unit:customerUnit,qty:quantity*ratio};
  return {unit:customerUnit,qty:quantity};
 }
 if(unitKey(unit)===unitKey(customerUnit)&&unitKey(customerUnit)!==unitKey(orderUnit)&&Number.isFinite(ratio)&&ratio>0)return {unit:orderUnit,qty:quantity/ratio};
 return {unit:orderUnit,qty:quantity};
}
export function unitCostCents(product,unit){if(!product)return {reason:'找不到對應商品'};if(!Number.isSafeInteger(product.costCents)||product.costCents<0)return {reason:'商品成本未設定'};if(unitKey(unit)===unitKey(product.orderUnit||'件'))return {value:product.costCents};if(unitKey(unit)===unitKey(product.customerUnit)&&Number.isFinite(product.customerUnitsPerOrderUnit)&&product.customerUnitsPerOrderUnit>0)return {value:product.costCents/product.customerUnitsPerOrderUnit};return {reason:unitKey(unit)===unitKey(product.customerUnit)?'未設定批發與顧客單位換算':'批發單位與原單不同'};}
