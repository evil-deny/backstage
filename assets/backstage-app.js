import {analyzeProducts,productAnalysisCSV} from './product-analysis.js?v=quantity-conversion-v2';
import {costConversionMarkup} from './unit-cost-preview.js?v=clear-conversion-20261215';
import {unitCostCents} from './unit-cost.js?v=quantity-conversion-v2';
import {initAdminReturn} from './admin-return-ui.js?v=20261207';
import {initReturnEditor} from './return-editor-ui.js?v=quantity-conversion-v2';
import {initFinance} from './finance-ui.js?v=quantity-conversion-v2';
import {initPillar} from './pillar-ui.js?v=signed-receipts-20261207';
import {initManualOrder} from './manual-order-ui.js?v=20261206';
import {initElectricity} from './electricity-ui.js?v=signed-receipts-20261207';
import {createAdminNotes} from './admin-notes.js?v=collapsed-20261206';
import {dailyOrderGroups,aggregateOrderItems,orderDay,formatOrderDay} from './order-groups.js?v=weekday-20261206';
import {initBonus} from './bonus-ui.js?v=quantity-conversion-v2';
import {shippedQuantity,shortageQuantity} from './fulfillment.js?v=shipping-policy-20261206';
import {initDailySummary} from './daily-summary-ui.js?v=quantity-conversion-v2';
import {initBackups} from './backup-ui.js?v=quota-20261202';
import {initBilling} from './billing-ui.js?v=return-date-20261212';
import {displayItemName,orderLabel,sourceLabel,sourceClass} from './order-display.js?v=returns-form-20261206';
import {analyze} from './metrics.js?v=returns-form-20261206';
import {catalogOrder} from './catalog-order.js';
import {movedCatalog,productCode} from './catalog-layout.js';
let catalogRevision=0,deletedProducts=[],visibleProducts=[];const selectedProducts=new Set();
const PRODUCT_FALLBACK=new URL('./logo.jpg',import.meta.url).href;
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=v=>'NT$ '+Number(v).toLocaleString('zh-TW');
let paidOrderIds=new Set(),analysisData={bills:[],manualReturns:[]};
let products=[],orders=[],editing=null,returning=null,view='overview',analysis,googleLoginMounted=false;
const adminNotes=createAdminNotes({getOrder:id=>orders.find(order=>order.id===id),save:(id,body)=>api('admin/orders/'+encodeURIComponent(id),'PATCH',body),refresh,render:renderOrders,notice:toast});
let confirmResolve=null;
function ask(message){$('actionMessage').textContent=message;$('actionDialog').showModal();return new Promise(resolve=>{confirmResolve=resolve;});}
$('confirmAction').onclick=()=>{const resolve=confirmResolve;confirmResolve=null;$('actionDialog').close();resolve?.(true);};
$('actionDialog').addEventListener('close',()=>{const resolve=confirmResolve;confirmResolve=null;resolve?.(false);});
const status={picking:'揀貨中',new:'待出貨',shipped:'已出貨',returned:'有退貨',cancelled:'已取消'};
async function api(path,method='GET',body){try{if(method==='GET'&&path==='admin/orders')return await FuyuanCloud.pagedOrders();if(method==='GET'&&path==='admin/billing')return await FuyuanCloud.pagedBilling();return await FuyuanCloud.request('/'+path,method,body);}catch(e){if(e.status===401)showLogin();throw e;}}
function toast(message){$('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').classList.remove('show'),6000);}
function showLogin(){$('workspace').hidden=true;$('login').hidden=false;if(!googleLoginMounted){googleLoginMounted=true;$('googleLoginError').textContent='';$('retryGoogleLogin').hidden=true;FuyuanCloud.mountGoogle($('googleSignIn'),async()=>{googleLoginMounted=false;await refresh();},googleLoginError).catch(googleLoginError);}}
function googleLoginError(e){googleLoginMounted=false;$('googleLoginError').textContent=e.message;$('retryGoogleLogin').hidden=false;}
async function loadAll(){const result=await Promise.all([api('admin/catalog'),api('admin/orders'),api('admin/billing'),api('admin/bonus-settings')]);const catalog=result[0];orders=result[1];analysisData=result[2];paidOrderIds=new Set(result[2].bills.filter(b=>b.paidAt).flatMap(b=>b.orders.map(o=>o.id)));products=catalog.products;deletedProducts=catalog.deletedProducts;catalogRevision=catalog.revision;for(const id of selectedProducts)if(!products.some(p=>p.id===id))selectedProducts.delete(id);products.sort(catalogOrder);$('workspace').hidden=false;$('login').hidden=true;render();billing.update(result[2]);electricity.update(orders,result[2]);pillar.update(orders,result[2]);returnEditor.update(result[2]);finance.update(result[2].bills,[...products,...deletedProducts],orders,{...result[3],returns:result[2].manualReturns});if(view==='finance')await finance.refresh();dailySummary.update(orders,result[2].bills,[...products,...deletedProducts]);bonus.update(orders,result[2].bills,result[3],result[2].manualReturns);if(view==='backups')backups.refresh().catch(()=>{});$('updatedAt').textContent='更新於 '+new Date().toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei'});}
let lastDataVersion=null,refreshPromise=null;
async function refresh(){
 if(refreshPromise)return refreshPromise;
 refreshPromise=(async()=>{const state=await api('admin/version');await loadAll();lastDataVersion=state.version;})();
 try{return await refreshPromise;}finally{refreshPromise=null;}
}
async function pollRefresh(){
 if(refreshPromise)return;
 const state=await api('admin/version');
 if(lastDataVersion===null||state.version!==lastDataVersion)await refresh();
}
const metric=(title,value,sub)=>`<article class="metric"><p>${title}</p><strong>${value}</strong><small>${sub}</small></article>`;
const empty='<p class="empty">目前沒有符合的資料</p>';
function paymentBadge(order){const paid=isOrderPaid(order);return `<span class="billing-payment-status ${paid?'is-paid':'is-unpaid'}">${paid?'已付款':'未付款'}</span>`;}
function isOrderPaid(order){return !!order.paymentConfirmedAt||paidOrderIds.has(order.id);}
function shippingBadge(order){if(order.manualAmountOnly)return '<span class="order-shipping-note">金額補登・免出貨</span>';if(['new','picking'].includes(order.status)&&(order.items||[]).some(i=>i.shipmentConfirmedAt))return '<span class="order-shipping-status order-shipping-muted">部分出貨</span>';if((order.items||[]).some(i=>shortageQuantity(order,i)>0))return '<span class="badge amber order-shortage-status">缺貨待補</span>';return `<span class="order-shipping-status order-shipping-muted is-${esc(order.status)}">${esc(status[order.status]||order.status)}</span>`;}
function orderDateLabel(value){const date=new Date(value);if(!Number.isFinite(date.getTime()))return '時間未提供';const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(v=>[v.type,v.value]));return `${p.month}/${p.day} (${{Sun:'日',Mon:'一',Tue:'二',Wed:'三',Thu:'四',Fri:'五',Sat:'六'}[p.weekday]}) ${p.hour}:${p.minute}`;}
function sourceNameLabel(order){return `<span class="order-name-source">${esc(sourceLabel(order.channel))}</span>`;}
function orderTable(list){return `<table><thead><tr><th>顧客</th><th>下單時間</th><th>金額</th><th>出貨</th><th>付款狀態</th></tr></thead><tbody>${list.map(o=>`<tr><td><div class="order-name-line"><strong>${esc(o.name)}</strong>${sourceNameLabel(o)}</div></td><td>${esc(orderDateLabel(o.createdAt))}</td><td>${money(o.total)}${o.market?'＋時價':''}</td><td>${shippingBadge(o)}</td><td>${paymentBadge(o)}</td></tr>`).join('')}</tbody></table>`;}
function render(){
 const a=analyze(orders),hot=a.rows.filter(r=>!r.extraFee&&!r.historical),low=products.filter(p=>p.stock!==null&&p.stock<=10),visible=products.filter(p=>p.orderVisible||p.customerVisible).length;
 $('overviewMetrics').innerHTML=metric('淨銷售額',money(a.revenue),'已出貨金額扣除退貨')+metric('待出貨訂單',a.pending,'下單時已預留庫存')+metric('上架商品',visible,`共 ${products.length} 項商品`)+metric('低庫存提醒',low.length,'目前可售庫存 ≤ 10');
 $('topProducts').innerHTML=hot.length?hot.slice(0,5).map((r,i)=>`<div class="rank-row"><span class="rank">${String(i+1).padStart(2,'0')}</span><div><strong>${esc(r.name)}</strong><small>淨售 ${r.net} / ${esc(r.unit??'件')}</small><meter min="0" max="${hot[0].revenue||1}" value="${r.revenue}"></meter></div><b>${money(r.revenue)}</b></div>`).join(''):'<div class="empty">第一筆訂單出貨後，這裡會顯示熱銷商品。</div>';
 $('lowStock').innerHTML=low.slice(0,6).map(p=>`<div class="stock-row"><span>${esc(p.name)}<small>${esc(p.storage)} / ${esc(p.type)}</small></span><b class="badge amber">${p.stock} 件</b></div>`).join('')||'<div class="empty">庫存充足，沒有低庫存商品。</div>';
 $('recentOrders').innerHTML=orders.some(o=>!o.deletedAt)?orderTable(orders.filter(o=>!o.deletedAt).slice(0,6)):empty;renderProducts();renderCompanyStock();renderOrders();renderAnalysis();
}
function renderCompanyStock(){
 const keyword=$('companyStockSearch').value.trim().toLowerCase();
 const list=products.filter(p=>!p.deletedAt&&String(p.category||'').includes('公司庫存')&&String(p.name).toLowerCase().includes(keyword));
 const quantity=value=>value===null?'<span class="muted">未設定</span>':`<strong>${esc(value)}</strong><span> / 次</span>`;
 $('companyStockRows').innerHTML=list.map(p=>`<tr><td><strong>${esc(p.name)}</strong></td><td class="company-stock-quantity">${quantity(p.stock)}</td></tr>`).join('')||'<tr><td colspan="2" class="empty">沒有符合的公司庫存商品</td></tr>';
}
function renderProducts(){
 const keyword=$('productSearch').value.trim().toLowerCase(),filter=$('visibilityFilter').value,range=/^p?(\d+)\s*[-～~至]\s*p?(\d+)$/i.exec(keyword);
 const list=(filter==='deleted'?deletedProducts:products).filter(p=>(range?(p.displayNumber>=Number(range[1])&&p.displayNumber<=Number(range[2])):(productCode(p)+p.name+p.type+p.category).toLowerCase().includes(keyword))&&(filter==='all'||filter==='deleted'||filter==='visible'&&p.orderVisible&&p.customerVisible||filter==='hidden'&&(!p.orderVisible||!p.customerVisible)||filter==='low'&&p.stock!==null&&p.stock<=10));
 visibleProducts=list.filter(p=>!p.deletedAt);$('productCount').textContent=list.length;
 $('productRows').innerHTML=list.map(p=>`<tr class="${p.deletedAt?'deleted-product':''}"><td>${p.deletedAt?'':`<input type="checkbox" class="catalog-check" data-select-product="${esc(p.id)}" aria-label="選取 ${esc(productCode(p))} ${esc(p.name)}" ${selectedProducts.has(p.id)?'checked':''}>`}</td><td><div class="product-name"><button type="button" class="product-image-button" data-image="${esc(p.id)}" aria-label="放大 ${esc(p.name)} 商品圖片"><img src="${esc(p.image||PRODUCT_FALLBACK)}" alt="${esc(p.name)}" loading="lazy"></button><span><strong>${esc(p.name)}</strong><small class="product-code">${esc(productCode(p))}${p.deletedAt?' · 已刪除':''}</small></span></div></td><td>${esc(p.type)}<small>${esc(p.storage)} · ${esc(p.category)}</small></td><td class="price">${p.orderPrice?money(p.orderPrice):'時價'}<small>／${esc(p.orderUnit??'件')}</small></td><td>${Number.isSafeInteger(p.costCents)?money(p.costCents/100):'<span class="muted">未設定</span>'}<small>／${esc(p.orderUnit??'件')}</small></td><td class="price">${p.price?money(p.price):'時價'}<small>／${esc(p.customerUnit??'件')}</small></td>${p.deletedAt?'<td colspan="2">已從訂購目錄移除</td>':`<td><button class="visibility ${p.orderVisible?'on':''}" data-toggle="orderVisible" data-id="${esc(p.id)}" aria-pressed="${p.orderVisible}">${p.orderVisible?'● 顯示':'○ 隱藏'}</button></td><td><button class="visibility ${p.customerVisible?'on':''}" data-toggle="customerVisible" data-id="${esc(p.id)}" aria-pressed="${p.customerVisible}">${p.customerVisible?'● 顯示':'○ 隱藏'}</button></td>`}<td><div class="product-actions">${p.deletedAt?`<button data-restore-product="${esc(p.id)}">還原商品</button>`:`<button data-edit="${esc(p.id)}">編輯</button><button class="danger-link" data-remove-product="${esc(p.id)}">刪除</button>`}</div></td></tr>`).join('')||'<tr><td colspan="9" class="empty">找不到商品</td></tr>';
 $('selectionCount').textContent=`已勾選 ${selectedProducts.size} 項`;
 for(const id of ['insertProducts','deleteSelected','clearSelection'])$(id).disabled=!selectedProducts.size;
 const all=$('selectProducts');all.disabled=!visibleProducts.length;all.checked=!!visibleProducts.length&&visibleProducts.every(p=>selectedProducts.has(p.id));all.indeterminate=visibleProducts.some(p=>selectedProducts.has(p.id))&&!all.checked;
}
async function removeProducts(ids){
 const selected=products.filter(p=>ids.includes(p.id));if(!selected.length)return;
 if(!await ask(`刪除 ${selected.map(p=>productCode(p)+' '+p.name).join('、')}？刪除後後面的編號會自動補齊，歷史訂單保留，商品可從「已刪除商品」還原。`))return;
 await api('admin/catalog/delete','POST',{ids:selected.map(p=>p.id),revision:catalogRevision});selectedProducts.clear();await refresh();toast('商品已刪除，後方編號已自動補齊');
}
function openInsert(){
 if(!selectedProducts.size)return;
 $('insertSelection').textContent='已選商品：'+products.filter(p=>selectedProducts.has(p.id)).map(p=>productCode(p)+' '+p.name).join('、');
 const rest=products.filter(p=>!selectedProducts.has(p.id));
 $('insertAfter').innerHTML='<option value="">移到最前面</option>'+rest.map(p=>`<option value="${esc(p.id)}">插在 ${esc(productCode(p))} ${esc(p.name)} 之後</option>`).join('');
 $('insertAfter').value=rest.at(-1)?.id||'';previewInsert();$('insertDialog').showModal();
}
function previewInsert(){
 const ordered=movedCatalog(products,[...selectedProducts],$('insertAfter').value||null),changes=ordered.map((p,index)=>({p,number:index+1})).filter(({p,number})=>p.displayNumber!==number);
 $('insertChanges').textContent=`共 ${changes.length} 項商品會變更編號；價格、單位及歷史訂單不受影響。`;
 $('insertPreview').innerHTML=changes.map(({p,number})=>`<tr class="${selectedProducts.has(p.id)?'moving-product':''}"><td>${esc(productCode(p))}</td><td><strong>P${number}</strong></td><td>${esc(p.name)}${selectedProducts.has(p.id)?' · 移入商品':''}</td></tr>`).join('')||'<tr><td colspan="3">順序不變，請選擇另一個插入位置。</td></tr>';
 $('confirmInsert').disabled=!changes.length;
}
function renderOrders(){
 const compact=$('orderLayout')?.value==='single',expandedSingle=new Set([...($('ordersList').querySelectorAll?.('details[data-single-order][open]')||[])].map(element=>element.dataset.singleOrder));
 const canDeleteSingle=o=>!o.deletedAt&&['new','picking','cancelled'].includes(o.status);
 const expandedTotals=new Set([...($('ordersList').querySelectorAll?.('details[data-daily-total][open]')||[])].map(element=>element.dataset.dailyTotal));
 const expandedNotes=new Set([...($('ordersList').querySelectorAll?.('details[data-admin-note-panel][open]')||[])].map(element=>element.dataset.adminNotePanel)),expandedPublicNotes=new Set([...($('ordersList').querySelectorAll?.('details[data-public-note][open]')||[])].map(element=>element.dataset.publicNote));const expanded=new Set([...($('ordersList').querySelectorAll?.('details.daily-originals[open]')||[])].map(element=>element.dataset.orderGroup));const q=$('orderSearch').value.normalize('NFKC').trim().toLowerCase(),s=$('orderStatus').value,c=$('orderChannel').value,date=$('orderDate')?.value||'';const list=orders.filter(o=>(o.id+orderLabel(o.id)+o.name+o.phone+(o.items||[]).map(i=>i.name+i.code).join(' ')).normalize('NFKC').toLowerCase().includes(q)&&(!date||orderDay(o)===date)&&(s==='deleted'?!!o.deletedAt:!o.deletedAt&&(s==='all'||(s==='paid'?isOrderPaid(o):s==='unpaid'?!isOrderPaid(o):o.status===s)))&&(c==='all'||o.channel===c));
 const correctionMarkup=o=>(o.returns||[]).length?`<details class="return-edit-list"><summary>退貨紀錄／更正（${o.returns.length} 筆）</summary>${o.returns.map((r,index)=>`<div class="return-edit-record"><span>${esc(r.name)} <strong>${r.qty}</strong> / ${esc(r.unit||o.items.find(i=>i.id===r.id)?.unit||'件')}</span><button data-edit-order-return="${esc(JSON.stringify([o.id,index]))}">更正數量</button></div>`).join('')}</details>`:'';
 const originalCard=o=>`<article class="panel order-card${compact?' single-order-card':''}"><div class="panel-heading"><div><h2><span class="order-name-line">${esc(o.name)}${sourceNameLabel(o)}</span> ${paymentBadge(o)}${o.deletedAt?' <span class="badge">已刪除</span>':''}${o.manualAmountOnly?' <span class="badge">手動補登</span>':''}</h2><div class="order-meta"><span class="order-number" title="${esc(o.id)}">單號 ${esc(orderLabel(o.id))}</span><time>${esc(orderDateLabel(o.createdAt))}</time><span class="order-shipping-note">出貨：${shippingBadge(o)}</span></div></div><strong class="order-total">${money(o.total)}${o.market?'＋時價':''}</strong></div>${compact?`<div class="single-order-actions">${canDeleteSingle(o)?`<button type="button" class="danger-link" data-delete-order="${esc(o.id)}" aria-label="刪除 ${esc(o.name)} ${esc(orderLabel(o.id))} 此單">刪除此單</button>`:''}</div><details class="single-order-details" data-single-order="${esc(o.id)}" ${expandedSingle.has(o.id)?'open':''}><summary>查看此單明細（${o.items.length} 項）</summary>`:''}${o.channel==='customer'?`<p>電話：${esc(o.phone||'未填')}</p>`:''}${o.note?`<details class="public-order-note" data-public-note="${esc(o.id)}" ${expandedPublicNotes.has(o.id)?'open':''}><summary>開單備註</summary><p>${esc(o.note)}</p></details>`:''}<div class="table-wrap" tabindex="0" role="region" aria-label="訂單品項明細，可左右滑動"><table><thead><tr><th>品項</th><th>下單單價</th><th>數量 / 單位</th><th>已退貨</th><th>小計</th></tr></thead><tbody>${o.items.map(i=>`<tr><td>${i.code?esc(i.code)+' · ':''}${esc(displayItemName(i))}</td><td>${i.market?'時價':money(i.price)}</td><td class="quantity-unit">${['shipped','returned'].includes(o.status)?'訂購 ':''}${i.qty} / ${esc(i.unit??'件')}${['shipped','returned'].includes(o.status)?`<small>實出 ${shippedQuantity(i)} / ${esc(i.unit??'件')}</small>${shortageQuantity(o,i)>0?`<small class="shortage-note">缺貨待補 <strong>${shortageQuantity(o,i)}</strong> / ${esc(i.unit??'件')}</small>`:''}`:''}</td><td>${o.returns.filter(r=>r.id===i.id).reduce((s,r)=>s+r.qty,0)}</td><td>${money(i.price*(o.shortagePolicy==='backorder'?i.qty:['shipped','returned'].includes(o.status)?shippedQuantity(i):i.qty))}</td></tr>`).join('')}</tbody></table></div>${correctionMarkup(o)}<div class="dialog-actions">${o.deletedAt?`<button data-restore-order="${esc(o.id)}">還原訂單</button><button class="danger-link" data-purge-order="${esc(o.id)}">永久刪除訂單</button>`:compact?'':`<button class="danger-link" data-delete-order="${esc(o.id)}">刪除訂單</button>`}${o.deletedAt?'':o.status==='cancelled'?`<button class="primary" data-action="restoreCancelled" data-id="${esc(o.id)}">還原訂單</button>`:['new','picking'].includes(o.status)?`<button data-action="cancel" data-id="${esc(o.id)}">取消訂單並回補庫存</button><button class="primary" data-action="ship" data-id="${esc(o.id)}">確認出貨</button>`:['shipped','returned'].includes(o.status)&&!o.manualAmountOnly?`<button data-return="${esc(o.id)}">登記退貨</button>`:''}</div>${adminNotes.markup(o,{expanded:expandedNotes.has(o.id)})}${compact?'</details>':''}</article>`;
 if(compact){$('ordersList').innerHTML=[...list].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||a.id.localeCompare(b.id)).map(originalCard).join('')||empty;return;}
 $('ordersList').innerHTML=dailyOrderGroups(list).map(group=>{const active=group.orders.filter(o=>!o.deletedAt&&o.status!=='cancelled'),rows=aggregateOrderItems(active),total=active.reduce((sum,o)=>sum+o.total,0);return `<details class="panel daily-order-group" data-daily-total="${esc(group.key)}" ${expandedTotals.has(group.key)?'open':''}><summary class="panel-heading daily-order-heading"><h2 class="daily-group-title"><span>總單</span><span class="daily-group-name">${esc(group.name)}</span><time datetime="${esc(group.date)}">${esc(formatOrderDay(group.date))}</time><span>${group.orders.length} 張訂單</span></h2><strong class="daily-total">${money(total)}${active.some(o=>o.market)?'＋時價':''}</strong></summary><div class="daily-total-body"><div class="table-wrap" tabindex="0" role="region" aria-label="批發人當日商品合計，可左右滑動"><table><thead><tr><th>品項</th><th>分類</th><th>叫貨數量 / 單位</th><th>下單單價</th><th>叫貨金額</th></tr></thead><tbody>${rows.map(i=>`<tr><td>${esc(displayItemName(i))}</td><td>${esc(i.category||'未分類')}</td><td><strong>${i.qty}</strong> / ${esc(i.unit||'件')}</td><td>${i.market?'時價':money(i.price)}</td><td>${money(i.amount)}</td></tr>`).join('')||'<tr><td colspan="5">沒有有效叫貨品項</td></tr>'}</tbody></table></div><details class="daily-originals" data-order-group="${esc(group.key)}" ${expanded.has(group.key)?'open':''}><summary>逐張核對原單（${group.orders.length} 張）</summary>${group.orders.map((order,index)=>`<section class="daily-original"><h3>第 ${index+1} 單 · ${esc(orderLabel(order.id))}</h3>${originalCard(order)}</section>`).join('')}</details></div></details>`;}).join('')||empty;
}
function renderAnalysis(){
 if($('dateFrom').value&&$('dateTo').value&&$('dateFrom').value>$('dateTo').value){toast('起始日期不可晚於結束日期');return;}
 analysis=analyzeProducts(orders,[...products,...deletedProducts],{from:$('dateFrom').value,to:$('dateTo').value,channel:$('analysisChannel').value,bills:analysisData.bills,manualReturns:analysisData.manualReturns,sort:$('analysisSort').value});const a=analysis,amount=c=>money(c/100);
 $('analysisMetrics').innerHTML=metric('淨銷售額',amount(a.revenueCents),a.unpricedQty?'含時價待定，顯示已知金額':'商品銷售額扣除退貨')+metric('商品成本',a.costCents===null?'成本待補':amount(a.costCents),a.missingCostCount?a.missingCostCount+' 項未設定成本或單位換算':'依最新成本，扣除退貨成本')+metric('商品毛利',a.grossProfitCents===null?'待確認':amount(a.grossProfitCents),'淨銷售額 − 商品成本')+metric('毛利率',a.grossMarginPercent===null?(a.grossProfitCents===null?'待確認':'—'):a.grossMarginPercent.toFixed(1)+'%','商品毛利 ÷ 淨銷售額');
 $('analysisRows').innerHTML=a.rows.map(r=>`<tr><td class="analysis-profit-rank">${r.profitRank===null?'—':'#'+r.profitRank}</td><td><div class="analysis-product-title"><strong>${esc(r.name)}</strong>${r.noodle?`<span class="analysis-return-tag">退貨 ${r.returnedQty.toLocaleString('zh-TW')} 包</span>`:''}</div><small>${esc(productCode([...products,...deletedProducts].find(p=>p.id===r.id)||{id:r.id}))} · ${esc(r.unit)}</small></td><td class="price">${amount(r.revenueCents)}${r.unpricedQty?'<small>時價待定</small>':''}</td><td class="price">${r.costCents===null?'<span class="muted">成本待補</span>':amount(r.costCents)}</td><td class="price">${r.grossProfitCents===null?'<span class="muted">'+(r.missingCostReason?'成本待補':'時價待定')+'</span>':amount(r.grossProfitCents)}</td><td class="analysis-margin${r.grossMarginPercent!==null&&r.grossMarginPercent<0?' negative':''}">${r.grossMarginPercent===null?(r.grossProfitCents===null?'待確認':'—'):r.grossMarginPercent.toFixed(1)+'%'}</td><td>${a.revenueCents>0?(r.revenueCents/a.revenueCents*100).toFixed(1)+'%':'—'}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">這段期間沒有商品出貨或退貨紀錄</td></tr>';
}
let editedUnitKey='';
function renderProductCosts(reset=false){const f=$('productForm').elements,order=f.namedItem('orderUnit').value.trim(),customer=f.namedItem('customerUnit').value.trim(),field=f.namedItem('customerUnitsPerOrderUnit'),key=JSON.stringify([order,customer]);if(!reset&&editedUnitKey&&editedUnitKey!==key)field.value='';editedUnitKey=key;field.disabled=order===customer;field.required=order!==customer&&f.namedItem('costPrice').value!=='';if(order===customer)field.value='1';const cost=f.namedItem('costPrice').value,product={costCents:cost===''?null:Math.round(Number(cost)*100),orderUnit:order,customerUnit:customer,customerUnitsPerOrderUnit:field.value===''?null:Number(field.value)};$('productCostPreview').innerHTML=costConversionMarkup(product);}
for(const name of ['orderUnit','customerUnit','costPrice','customerUnitsPerOrderUnit'])$('productForm').elements.namedItem(name).addEventListener('input',()=>renderProductCosts());
function edit(p){editing=p||null;const f=$('productForm');f.reset();const next=p?{orderUnit:'件',customerUnit:'件',...p}:{name:'',category:'新增品項',type:'其他訂購品',storage:'冷凍',price:0,orderPrice:0,orderUnit:'件',customerUnit:'件',stock:null,image:'',orderVisible:true,customerVisible:true};for(const [key,value]of Object.entries(next)){const field=f.elements.namedItem(key);if(field){if(field.type==='checkbox')field.checked=value;else field.value=value??'';}}f.elements.namedItem('costPrice').value=p?.costCents===undefined||p?.costCents===null?'':p.costCents/100;editedUnitKey='';renderProductCosts(true);$('productDialogTitle').textContent=p?'編輯商品':'新增商品';$('productDialog').showModal();}
function download(name,data,type='application/json'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
function csv(name,rows){const cell=v=>'"'+String(typeof v==='string'&&/^[=+\-@\t\r]/.test(v)?"'"+v:v??'').replaceAll('"','""')+'"';download(name,'\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');}
async function run(fn){try{await fn();}catch(e){toast(e.message);}}
$('refresh').onclick=()=>run(refresh);$('logout').onclick=()=>run(async()=>{await FuyuanCloud.signOut();products=[];orders=[];showLogin();});
const bonus=initBonus({api,run,toast,csv});
const dailySummary=initDailySummary({csv,toast});
const backups=initBackups({api,run,toast,download});
initManualOrder({api,run,refresh,toast});
const electricity=initElectricity();
initAdminReturn({api,run,toast,refresh});
const returnEditor=initReturnEditor({api,run,ask,toast,refresh,getOrders:()=>orders});
const pillar=initPillar({api,run,ask,toast,refresh});
const finance=initFinance({api,run,ask,toast,csv});
const billing=initBilling({api,ask,toast,getOrders:()=>orders,getProducts:()=>[...products,...deletedProducts],refresh,run,csv,cleanupBackups:()=>backups.cleanup()});
function staffRow(m,admin=false){return `<div class="billing-record staff-note-row"><strong>${esc(m.email)}${admin?' · 管理員':''}</strong><label>帳號備註<input maxlength="120" data-staff-note="${esc(m.email)}" value="${esc(m.note||'')}" placeholder="例如：王小明"></label><button data-save-staff-note="${esc(m.email)}">儲存備註</button>${admin?'':`<button class="danger-link" data-remove-staff="${esc(m.email)}">移除員工</button>`}</div>`;}
async function renderStaff(){const data=await api('admin/staff');$('staffAdmins').innerHTML=data.admins.map(m=>staffRow(m,true)).join('');$('staffMembers').innerHTML=data.members.map(m=>staffRow(m)).join('')||'<p>尚未加入其他員工。</p>';}
$('addStaff').onclick=()=>run(async()=>{const button=$('addStaff');button.disabled=true;try{await api('admin/staff','POST',{email:$('staffEmail').value});$('staffEmail').value='';await renderStaff();toast('已加入員工白名單');}finally{button.disabled=false;}});
$('companyStockSearch').addEventListener('input',renderCompanyStock);
const views={finance:['財務報表','收入、成本與支出，查看每月損益。'],pillar:['柱錢專區','依月份查看各批發人的柱錢合計與收款情形。'],electricity:['廠電費專區','每月應繳 NT$ 10,000，收款後更新已繳與尚欠金額。'],companyStock:['公司庫存','檢視公司商品的可售庫存，數量以次計算。'],bonus:['獎金累計','每天叫貨逐筆累計，查看每位批發人的達標進度。'],daily:['每日叫貨彙總','彙整當日所有夥伴叫貨，備貨數量一目了然。'],backups:['資料備份','每天自動保存，定期下載到自己的裝置。'],staff:['員工權限','管理可登入員工系統的 Google 信箱。'],billing:['批發結帳','依批發人與日期展開訂單，逐張核對收款。'],refunds:['退貨抵扣','查看退貨金額與下次結帳可抵扣的餘額。'],overview:['營運總覽','從每一份訂單，看見生意的變化。'],products:['商品管理','一份商品目錄，同步管理兩個訂購入口。'],orders:['訂單管理','從接單、出貨到退貨，掌握每一筆進度。'],analytics:['商品分析','把銷售紀錄，變成下一次備貨的依據。']};
document.addEventListener('click',e=>run(async()=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.saveAdminNote){await adminNotes.saveNote(b.dataset.saveAdminNote,b);return;}if(b.dataset.resetAdminNote){adminNotes.reset(b.dataset.resetAdminNote);return;}if(b.dataset.view){view=b.dataset.view;for(const key of Object.keys(views))$(key+'View').hidden=key!==view;document.querySelectorAll('nav button').forEach(el=>el.classList.toggle('active',el.dataset.view===view));[$('pageTitle').textContent,$('pageDescription').textContent]=views[view];if(view==='finance')await finance.refresh();if(view==='staff')await renderStaff();if(view==='backups')await backups.refresh();}
 if(b.dataset.saveStaffNote){const input=b.closest('.staff-note-row').querySelector('input');b.disabled=true;try{await api('admin/staff/note','POST',{email:b.dataset.saveStaffNote,note:input.value});toast('帳號備註已儲存');}finally{b.disabled=false;}return;}
 if(b.dataset.removeStaff){if(!await ask('確定移除 '+b.dataset.removeStaff+' 的員工權限？'))return;await api('admin/staff/delete','POST',{email:b.dataset.removeStaff});await renderStaff();toast('員工權限已移除');}
 if(b.dataset.image){const p=[...products,...deletedProducts].find(p=>p.id===b.dataset.image);$('imageDialogTitle').textContent=p.name;$('productImagePreview').src=p.image||PRODUCT_FALLBACK;$('productImagePreview').alt=p.name;$('imageDialog').showModal();}
 if(b.dataset.close)$(b.dataset.close).close();if(b.dataset.edit)edit(products.find(p=>p.id===b.dataset.edit));
 if(b.dataset.toggle){const p=products.find(p=>p.id===b.dataset.id);b.disabled=true;try{await api('admin/products/'+encodeURIComponent(p.id),'PATCH',{...p,[b.dataset.toggle]:!p[b.dataset.toggle]});await refresh();toast('商品顯示狀態已更新');}finally{b.disabled=false;}}
 if(b.dataset.purgeOrder){
  const o=orders.find(o=>o.id===b.dataset.purgeOrder);if(!o?.deletedAt)return;
  b.disabled=true;
  try{
   const preview=await api('admin/orders/'+encodeURIComponent(o.id),'PATCH',{action:'purgePreview',revision:o.revision});
   if(!await ask('永久刪除 '+orderLabel(o.id)+'（'+o.name+'）？訂單、退貨明細與雲端舊備份中的該單都會移除，無法還原。相關 '+preview.invoiceIds.length+' 張結帳單（含收款及抵扣紀錄）與 '+preview.manualReturnIds.length+' 筆手填退貨會一併永久刪除；同結帳單的其他 '+preview.releasedOrderIds.length+' 張訂單保留，可重新結帳。庫存不會再次回補。已下載到裝置的舊檔案需自行刪除。Cloudflare 平台的 Time Travel 歷史仍依免費方案保留 7 天。'))return;
   await api('admin/orders/'+encodeURIComponent(o.id),'PATCH',{action:'purge',revision:o.revision,billingRevision:preview.billingRevision,confirmPermanent:true});
   await refresh();
   try{await backups.cleanup();toast('訂單與相關結帳、退貨及舊備份內容已永久刪除');}
   catch(error){await backups.refresh();throw Error('正式訂單已永久移除，但舊備份清理未完成。請到「資料備份」按「繼續清理舊備份」。'+error.message);}
  }finally{b.disabled=false;}
 }
 if(b.dataset.deleteOrder||b.dataset.restoreOrder){const o=orders.find(o=>o.id===(b.dataset.deleteOrder||b.dataset.restoreOrder)),removing=!!b.dataset.deleteOrder;const message=removing?('確定刪除 '+o.name+' 的 '+orderLabel(o.id)+' 這一單？\n'+(['new','picking'].includes(o.status)?'只釋放這張單尚未出貨的預留庫存；已出貨商品不會回補。可在「已刪除訂單」中還原查看。':'銷售、退貨與庫存紀錄會保留，可在「已刪除訂單」中還原。')):'確定還原此訂單？已取消的訂單會維持已取消，不會重新預留庫存。';if(!await ask(message))return;b.disabled=true;try{await api('admin/orders/'+encodeURIComponent(o.id),'PATCH',{action:removing?'delete':'restoreOrder',revision:o.revision});await refresh();toast(removing?'訂單已刪除，可從「已刪除訂單」還原':'訂單已還原');}finally{b.disabled=false;}}

 if(b.dataset.action){const o=orders.find(o=>o.id===b.dataset.id);if(!await ask(b.dataset.action==='restoreCancelled'?'確定還原此訂單為待出貨？將依原訂購數量重新預留庫存，原訂購價格與收款紀錄保留。':b.dataset.action==='ship'?'確認此訂單已完成出貨？':'確定取消訂單並回補庫存？'))return;b.disabled=true;try{await api('admin/orders/'+encodeURIComponent(o.id),'PATCH',{action:b.dataset.action,revision:o.revision});await refresh();toast('訂單已更新');}finally{b.disabled=false;}}
 if(b.dataset.removeProduct){await removeProducts([b.dataset.removeProduct]);return;}
 if(b.dataset.restoreProduct){await api('admin/catalog/restore','POST',{id:b.dataset.restoreProduct,revision:catalogRevision});await refresh();toast('商品已還原至目錄最後，已重新編號');return;}
 if(b.dataset.return){returning=orders.find(o=>o.id===b.dataset.return);$('returnItems').innerHTML=returning.items.map(i=>{const remain=Math.max(0,shippedQuantity(i)-returning.returns.filter(r=>r.id===i.id).reduce((s,r)=>s+r.qty,0));return `<label class="return-line">${esc(displayItemName(i))}<small>可退 ${remain} / ${esc(i.unit??'件')}</small><input data-product="${esc(i.id)}" type="number" min="0" max="${remain}" step="1" value="0" ${remain>0?'':'disabled'} aria-label="${esc(displayItemName(i))} 退貨數量"></label>`;}).join('');$('returnDialog').showModal();}
}));
document.addEventListener('input',event=>{if(event.target.matches('[data-admin-note]'))adminNotes.input(event.target);});
$('addProduct').onclick=()=>edit();$('productForm').onsubmit=e=>{e.preventDefault();run(async()=>{const b=e.submitter;b.disabled=true;try{const f=e.target.elements,body={};for(const k of ['name','category','type','storage','image','orderUnit','customerUnit'])body[k]=f.namedItem(k).value;body.costCents=f.costPrice.value===''?null:Math.round(Number(f.costPrice.value)*100);body.customerUnitsPerOrderUnit=f.orderUnit.value.trim()===f.customerUnit.value.trim()?null:f.namedItem('customerUnitsPerOrderUnit').value===''?null:Number(f.namedItem('customerUnitsPerOrderUnit').value);body.price=Number(f.price.value);body.orderPrice=Number(f.orderPrice.value);body.stock=f.stock.value===''?null:Number(f.stock.value);for(const k of ['orderVisible','customerVisible'])body[k]=f.namedItem(k).checked;if(editing)body.revision=editing.revision;await api('admin/products'+(editing?'/'+encodeURIComponent(editing.id):''),editing?'PATCH':'POST',body);$('productDialog').close();await refresh();toast('商品已儲存，可勾選後插入指定位置');}finally{b.disabled=false;}});};
$('returnForm').onsubmit=e=>{e.preventDefault();run(async()=>{const items=[...$('returnItems').querySelectorAll('input')].filter(i=>Number(i.value)>0).map(i=>({id:i.dataset.product,qty:Number(i.value)}));if(!items.length)throw Error('請至少填寫一項退貨數量');const b=e.submitter;b.disabled=true;try{await api('admin/orders/'+encodeURIComponent(returning.id),'PATCH',{action:'return',items,revision:returning.revision});$('returnDialog').close();await refresh();toast('退貨已登記，庫存已回補');}finally{b.disabled=false;}});};
for(const id of ['productSearch','visibilityFilter'])$(id).addEventListener(id==='productSearch'?'input':'change',renderProducts);$('orderDate').value='';$('allOrderDates').onclick=()=>{$('orderDate').value='';renderOrders();};for(const id of ['orderSearch','orderStatus','orderChannel','orderDate','orderLayout'])$(id).addEventListener(id==='orderSearch'?'input':'change',renderOrders);for(const id of ['dateFrom','dateTo','analysisChannel','analysisSort'])$(id).addEventListener('change',renderAnalysis);
$('backup').onclick=()=>run(async()=>download('backstage-backup-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(await api('admin/backup/full'),null,2)));
$('exportProducts').onclick=()=>csv('商品目錄.csv',[['商品編號','商品','分類','保存','批發價','批發單位','商品成本（每批發單位）','每批發單位含顧客單位數','顧客單位成本','顧客價','顧客單位','可售庫存','order顯示','customer顯示'],...products.map(p=>[productCode(p),p.name,p.type,p.storage,p.orderPrice,p.orderUnit,p.costCents===null||p.costCents===undefined?'未設定':p.costCents/100,p.orderUnit===p.customerUnit?1:p.customerUnitsPerOrderUnit??'未設定',unitCostCents(p,p.customerUnit).reason?'待確認':unitCostCents(p,p.customerUnit).value/100,p.price,p.customerUnit,p.stock??'不控管',p.orderVisible,p.customerVisible])]);
$('exportAnalysis').onclick=()=>csv('商品分析.csv',productAnalysisCSV(analysis,r=>productCode([...products,...deletedProducts].find(p=>p.id===r.id)||{id:r.id})));
$('retryGoogleLogin').onclick=()=>{googleLoginMounted=false;showLogin();};
FuyuanCloud.ready.then(refresh).catch(e=>{if(!e.message.includes('登入'))toast(e.message);});
setInterval(()=>{if(!document.hidden&&!$('workspace').hidden&&!document.querySelector('dialog[open]')&&!document.activeElement?.matches('[data-admin-note],[data-queue-market],[data-staff-note]'))pollRefresh().catch(e=>toast(e.message));},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('workspace').hidden)pollRefresh().catch(e=>toast(e.message));});

$('imageDialog').addEventListener('click',e=>{if(e.target===$('imageDialog'))$('imageDialog').close();});
$('productImagePreview').addEventListener('error',()=>{if(!$('productImagePreview').src.endsWith('/logo.jpg'))$('productImagePreview').src=PRODUCT_FALLBACK;});

$('selectProducts').onchange=e=>{for(const p of visibleProducts)e.target.checked?selectedProducts.add(p.id):selectedProducts.delete(p.id);renderProducts();};
document.addEventListener('change',e=>{if(e.target.dataset.selectProduct){e.target.checked?selectedProducts.add(e.target.dataset.selectProduct):selectedProducts.delete(e.target.dataset.selectProduct);renderProducts();}});
$('clearSelection').onclick=()=>{selectedProducts.clear();renderProducts();};
$('deleteSelected').onclick=()=>run(()=>removeProducts([...selectedProducts]));
$('insertProducts').onclick=()=>run(openInsert);$('insertAfter').onchange=previewInsert;
$('insertForm').onsubmit=e=>{e.preventDefault();run(async()=>{const button=e.submitter;button.disabled=true;try{await api('admin/catalog/reorder','POST',{ids:[...selectedProducts],afterId:$('insertAfter').value||null,revision:catalogRevision});selectedProducts.clear();$('insertDialog').close();await refresh();toast('商品已插入，所有編號已依序更新');}finally{button.disabled=false;}});};

$('downloadFullBackup').onclick=()=>run(async()=>download('福緣完整備份-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(await api('admin/backup/full'))));

const sidebarScroll=document.querySelector('.workspace>aside');
let sidebarScrollTimer;
sidebarScroll.addEventListener('scroll',()=>{
 sidebarScroll.classList.add('is-scrolling');
 clearTimeout(sidebarScrollTimer);
 sidebarScrollTimer=setTimeout(()=>sidebarScroll.classList.remove('is-scrolling'),900);
},{passive:true});

const quickMenuToggle=$('mobileQuickMenuToggle'),quickMenu=$('backstageQuickMenu'),phoneLayout=window.matchMedia('(max-width:600px)');
function closeQuickMenu(){quickMenu.classList.remove('is-open');quickMenuToggle.setAttribute('aria-expanded','false');quickMenuToggle.setAttribute('aria-label','開啟功能選單');}
quickMenuToggle.onclick=()=>{if(!phoneLayout.matches)return;const open=quickMenuToggle.getAttribute('aria-expanded')!=='true';quickMenu.classList.toggle('is-open',open);quickMenuToggle.setAttribute('aria-expanded',String(open));quickMenuToggle.setAttribute('aria-label',open?'關閉功能選單':'開啟功能選單');};
document.addEventListener('click',e=>{if(!phoneLayout.matches||quickMenuToggle.contains(e.target))return;if(!quickMenu.contains(e.target)||e.target.closest('a,button'))closeQuickMenu();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&quickMenuToggle.getAttribute('aria-expanded')==='true'){closeQuickMenu();quickMenuToggle.focus();}});
phoneLayout.addEventListener('change',closeQuickMenu);
