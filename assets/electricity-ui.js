import {electricityRows} from './electricity-model.js?v=signed-receipts-20261207';
import {billDateLabel} from './billing-date.js?v=20261130';
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=c=>'NT$ '+(c/100).toLocaleString('zh-TW');
export function initElectricity(){
 let orders=[],data={bills:[],removedPersonKeys:[]};
 $('electricityMonth').value=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7);
 function render(){const query=$('electricitySearch').value.trim().normalize('NFKC').toLowerCase(),rows=electricityRows(orders,data.bills,$('electricityMonth').value,data.removedPersonKeys).filter(r=>r.person.name.normalize('NFKC').toLowerCase().includes(query));
 $('electricityTotals').textContent=`${rows.length} 位批發人 · 已繳 ${money(rows.reduce((s,r)=>s+r.paidCents,0))} · 尚欠 ${money(rows.reduce((s,r)=>s+r.remainingCents,0))}`;
 $('electricityRows').innerHTML=rows.map(r=>`<tr><td><strong>${esc(r.person.name)}</strong></td><td>${money(r.targetCents)}</td><td class="electricity-paid">${money(r.paidCents)}</td><td class="electricity-remaining">${money(r.remainingCents)}${r.overpaidCents?`<small>超繳 ${money(r.overpaidCents)}</small>`:''}</td><td>${money(r.pendingCents)}</td><td><details><summary>繳費明細（${r.records.length}）</summary>${r.records.map(b=>`<div class="electricity-record"><span>${esc(billDateLabel(b.date))}</span><b>${money(b.amountCents)}</b><span class="billing-payment-status ${b.paid?'is-paid':'is-unpaid'}">${b.paid?'已繳':b.paidCents>0?'已繳 '+money(b.paidCents):'未收款'}</span></div>`).join('')||'<p>本月尚無廠電費紀錄</p>'}</details></td></tr>`).join('')||'<tr><td colspan="6" class="empty">沒有符合的批發人</td></tr>';
 }
 $('electricityMonth').addEventListener('change',render);$('electricitySearch').addEventListener('input',render);
 return {update(nextOrders,next){orders=nextOrders;data=next;render();}};
}
