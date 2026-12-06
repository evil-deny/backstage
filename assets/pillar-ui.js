import {pillarRows} from './pillar-model.js?v=20261206';
import {billDateLabel} from './billing-date.js?v=refund-order-20261206';
import {orderLabel} from './order-display.js';
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=c=>'NT$ '+(c/100).toLocaleString('zh-TW',{maximumFractionDigits:2});
export function initPillar(){let orders=[],data={bills:[],removedPersonKeys:[]};
 $('pillarMonth').value=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7);
 function render(){const all=pillarRows(orders,data.bills,$('pillarMonth').value,data.removedPersonKeys),prior=$('pillarPerson').value;
  $('pillarPerson').innerHTML='<option value="">全部批發人</option>'+all.map(r=>`<option value="${esc(r.key)}">${esc(r.person.name)}</option>`).join('');$('pillarPerson').value=all.some(r=>r.key===prior)?prior:'';const rows=all.filter(r=>!$('pillarPerson').value||r.key===$('pillarPerson').value),sum=field=>rows.reduce((s,r)=>s+r[field],0);
  $('pillarMetrics').innerHTML=[['柱錢合計','totalCents',''],['已收柱錢','paidCents','pillar-paid'],['未收柱錢','pendingCents','pillar-pending']].map(([label,key,style])=>`<article class="pillar-metric ${style}"><span>${label}</span><strong>${money(sum(key))}</strong></article>`).join('');
  $('pillarRows').innerHTML=rows.map(r=>`<tr><td><strong>${esc(r.person.name)}</strong></td><td class="pillar-total">${money(r.totalCents)}</td><td class="pillar-paid">${money(r.paidCents)}</td><td class="pillar-pending">${money(r.pendingCents)}</td><td><details><summary>查看明細（${r.records.length}）</summary>${r.records.map(record=>`<div class="pillar-record"><div><strong>${esc(billDateLabel(record.date))}</strong>${record.orderId?`<small>原單 ${esc(orderLabel(record.orderId))}</small>`:''}</div><b>${money(record.amountCents)}</b><span class="billing-payment-status ${record.paid?'is-paid':'is-unpaid'}">${record.paid?'已收款':'未收款'}</span></div>`).join('')}</details></td></tr>`).join('')||'<tr><td colspan="5" class="empty">這個月份尚無柱錢紀錄</td></tr>';
 }
 for(const id of ['pillarMonth','pillarPerson'])$(id).addEventListener('change',render);
 return {update(nextOrders,nextData){orders=nextOrders;data=nextData;render();}};
}
