import {renderDailyImages,shareDailyImages,dailyShareRows,isFoshinShareDay} from './daily-share.js?v=daily-exclusion-v4';
import {summarizeDaily,taiwanDay,defaultDailySupply} from './daily-summary-model.js?v=daily-exclusion-v4';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>'NT$ '+(c/100).toLocaleString('zh-TW',{maximumFractionDigits:2});
const quantity=units=>[...units].map(([unit,qty])=>qty.toLocaleString('zh-TW')+' / '+unit).join('、')||'0';
export function initDailySummary({csv,toast=()=>{}}){
 const $=id=>document.getElementById(id);let orders=[],bills=[],products=[],summary,images=[],imageUrls=[],foshinRows=[];
 $('dailyDate').value=taiwanDay(new Date().toISOString());$('dailySupply').value=defaultDailySupply($('dailyDate').value);
 const metric=(title,value,sub)=>`<article class="metric"><p>${esc(title)}</p><strong>${esc(value)}</strong><small>${esc(sub)}</small></article>`;
 function render(){
  summary=summarizeDaily(orders,bills,products,{date:$('dailyDate').value,supply:$('dailySupply').value,status:$('dailyStatus').value});
  const s=summary;
  $('dailyMetrics').innerHTML=metric('叫貨訂單',s.orderCount,s.peopleCount+' 位批發人；'+s.pendingOrders+' 筆未出貨')+metric(s.unpricedQty?'已知叫貨金額':'叫貨商品合計',money(s.amountCents),s.unpricedQty?'尚有時價未定價，非完整金額':'依下單單價或已建立結帳單的時價');
  $('dailySources').innerHTML=s.sources.map(source=>`<section class="panel"><h2>${esc(source.category)}</h2><strong>${esc(money(source.amountCents))}${source.unpricedQty?' ＋ 待定時價':''}</strong></section>`).join('');
  $('dailyRows').innerHTML=s.rows.map(r=>`<tr><td><strong>${esc(r.name)}</strong>${r.category==='每日叫貨'?`<div class="daily-person-list">${r.contributors.map(person=>`<div><span>${esc(person.name)}</span><b>${person.qty.toLocaleString('zh-TW')} / ${esc(r.unit)}</b></div>`).join('')}</div>`:''}</td><td class="quantity-unit">${r.category==='每日叫貨'?'<span class="daily-total-label">總數</span>':''}<span class="daily-quantity-number">${r.qty.toLocaleString('zh-TW')}</span><span class="daily-quantity-unit"> / ${esc(r.unit)}</span></td></tr>`).join('')||'<tr><td colspan="2" class="empty">這一天沒有符合條件的叫貨訂單</td></tr>';
  $('exportDaily').disabled=!s.rows.length;$('shareDaily').disabled=!dailyShareRows(s.rows).length;
  foshinRows=summarizeDaily(orders,bills,products,{date:$('dailyDate').value,supply:'兩天一次',status:$('dailyStatus').value}).rows;
  $('shareFoshin').hidden=!isFoshinShareDay($('dailyDate').value);$('shareFoshin').disabled=!foshinRows.length;
 }
 const clearImages=()=>{for(const url of imageUrls)URL.revokeObjectURL(url);imageUrls=[];images=[];};
 $('dailyShareDialog').addEventListener('close',clearImages);
 async function openShare(mode){const foshin=mode==='foshin',button=$(foshin?'shareFoshin':'shareDaily'),title=foshin?'佛心叫貨彙總表':'布雞叫貨分配表';if(foshin&&!isFoshinShareDay($('dailyDate').value))return;button.disabled=true;try{clearImages();images=await renderDailyImages(foshin?foshinRows:summary.rows,$('dailyDate').value,{mode});if(!images.length){toast(foshin?'這一天沒有兩天一次叫貨可分享':'這一天沒有布雞叫貨可分享');return;}imageUrls=images.map(image=>URL.createObjectURL(image.blob));$('dailyShareTitle').textContent=title;$('dailySharePreview').innerHTML=images.map((image,index)=>`<figure><img src="${imageUrls[index]}" alt="${title}第 ${index+1} 張"><a href="${imageUrls[index]}" download="${esc(image.filename)}">下載第 ${index+1} 張圖片</a></figure>`).join('');$('dailyShareDialog').showModal();}catch(error){toast(error.message||'無法產生圖片');}finally{button.disabled=foshin?!foshinRows.length:!dailyShareRows(summary.rows).length;}}
 $('shareDaily').onclick=()=>openShare('buji');$('shareFoshin').onclick=()=>openShare('foshin');
 $('confirmDailyShare').onclick=async()=>{const button=$('confirmDailyShare');button.disabled=true;try{if(!await shareDailyImages(images))toast('此瀏覽器不支援直接分享，請下載圖片後傳到 LINE。');}catch(error){if(error.name!=='AbortError')toast('分享未完成，可再試一次或下載圖片傳到 LINE。');}finally{button.disabled=false;}};
 $('dailyDate').addEventListener('change',()=>{$('dailySupply').value=defaultDailySupply($('dailyDate').value);render();});
 for(const id of ['dailySupply','dailyStatus'])$(id).addEventListener('change',render);
 $('dailyToday').onclick=()=>{$('dailyDate').value=taiwanDay(new Date().toISOString());$('dailySupply').value=defaultDailySupply($('dailyDate').value);render();};
 $('exportDaily').onclick=()=>csv($('dailyDate').value+'-每日叫貨彙總.csv',[
  ['下單日期',$('dailyDate').value],['分類篩選',$('dailySupply').selectedOptions[0].textContent],['狀態篩選',$('dailyStatus').selectedOptions[0].textContent],
  ['分類','商品編號','品項','叫貨數量','單位','已知金額（元）','待定時價數量','訂單數'],
  ...summary.rows.map(r=>[r.category,r.code,r.name,r.qty,r.unit,r.amountCents/100,r.unpricedQty,r.orderCount]),
  [],['每日叫貨分配明細'],['品項','批發人','叫貨數量','單位'],...summary.rows.filter(r=>r.category==='每日叫貨').flatMap(r=>[...r.contributors.map(p=>[r.name,p.name,p.qty,r.unit]),[r.name,'總數',r.qty,r.unit]]),
  ['商品已知金額合計（元）',summary.amountCents/100],['叫貨數量',quantity(summary.units)],['金額是否完整',summary.unpricedQty?'尚有時價未定價':'完整'],
  ['計算方式','依台灣時間下單日；含未出貨，不含取消或刪除；僅列兩天一次與每日叫貨商品，原始叫貨金額未扣退貨。']]);
 return {update(nextOrders,nextBills,nextProducts){orders=nextOrders;bills=nextBills;products=nextProducts;render();}};
}
