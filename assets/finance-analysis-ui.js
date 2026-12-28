import {coverage,ratioMetrics} from './finance-insights.js?v=financial-review-v1';
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>'NT$ '+(n/100).toLocaleString('zh-TW',{maximumFractionDigits:2});
const pct=n=>n==null?'—':n.toLocaleString('zh-TW',{maximumFractionDigits:2})+'%';
export function ratioChart(report){
 const items=ratioMetrics(report);
 if(!(report.netRevenueCents>0))return '<p class="muted">淨營業額為零或負數，無法計算比率。</p>';
 const values=items.map(i=>i.value??0),min=Math.min(0,...values),max=Math.max(100,...values),span=max-min,zero=-min/span*100,ref=(100-min)/span*100;
 return '<p class="muted">各指標以淨營業額為 100% 比較。毛利率為成本扣除後的餘額，與營業利益率分別呈現。</p>'+
 items.map((item,index)=>{
  const value=item.value??0,pos=(value-min)/span*100;
  return '<div class="finance-ratio-line"><div><strong>'+item.name+'</strong><b>'+pct(item.value)+'</b></div>'+
   '<div class="finance-ratio-track"><i class="finance-ratio-fill ratio-color-'+index+'" style="left:'+Math.min(zero,pos)+'%;width:'+Math.abs(pos-zero)+'%"></i><i class="finance-ratio-reference" style="left:'+ref+'%"></i></div></div>';
 }).join('')+'<small class="muted">直線標示 100% 基準，負值向左延伸。各指標有包含關係，比例不需相加。</small>';
}
export function coverageTable(report){
 const rows=coverage(report);
 return '<p class="muted">依本月已登記的營業費用與自動計提獎金檢查。未登記可能尚未發生、已含於其他成本，或需要補登。系統無法自行推算金額。</p>'+
 '<div class="table-wrap"><table class="finance-coverage-table"><thead><tr><th>檢查項目</th><th>本月紀錄</th><th>核對方向</th></tr></thead><tbody>'+
 rows.map(r=>'<tr><td>'+escapeHtml(r.name)+'</td><td>'+(r.recorded?money(r.cents):'<span class="finance-warning">未登記／待確認</span>')+'</td><td>'+escapeHtml(r.note)+'</td></tr>').join('')+
 '</tbody></table></div><p class="muted">另請核對存貨差異、利息、所得稅及應收未收款。利息與稅額需依實際資料另行確認。</p>';
}
