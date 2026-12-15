import {isBuji} from './fulfillment.js';
import {billDateLabel} from './billing-date.js';
const font='"Microsoft JhengHei","PingFang TC",Arial,sans-serif',quantity=(qty,unit)=>Number(qty).toLocaleString('zh-TW')+' / '+unit;
function wrap(text,maxWidth,measure,size){const lines=[];let line='';for(const char of String(text||'')){if(line&&measure(line+char,size)>maxWidth){lines.push(line);line=char;}else line+=char;}if(line)lines.push(line);return lines.length?lines:[''];}
export const dailyShareRows=rows=>rows.filter(isBuji);
export function layoutDailyImages(rows,measure,{maxBody=4500}={}){
 const pages=[[]];let used=0;const next=()=>{if(pages.at(-1).length){pages.push([]);used=0;}},add=row=>{pages.at(-1).push(row);used+=row.height;};
 for(const item of dailyShareRows(rows)){const names=wrap(item.name,930,measure,39),header={kind:'product',names,qtyLines:[],height:Math.max(100,names.length*46+30)},people=(item.contributors||[]).map(person=>{const names=wrap(person.name,630,measure,35);return {kind:'person',names,qty:quantity(person.qty,item.unit),qtyLines:wrap(quantity(person.qty,item.unit),310,measure,39),height:Math.max(76,names.length*42+28,wrap(quantity(person.qty,item.unit),310,measure,39).length*42+28)};});if(used+header.height+(people[0]?.height||80)>maxBody)next();add(header);
  for(const [index,person]of people.entries()){if(used+person.height+(index===people.length-1?90:0)>maxBody){next();add({...header,continued:true});}add(person);}
  if(used+90>maxBody){next();add({...header,continued:true});}add({kind:'total',names:['總數'],qty:quantity(item.qty,item.unit),qtyLines:wrap(quantity(item.qty,item.unit),310,measure,42),height:Math.max(90,wrap(quantity(item.qty,item.unit),310,measure,42).length*42+30)});
 }
 return pages.filter(page=>page.length);
}
export async function renderDailyImages(rows,date,{document=globalThis.document,maxBody=4500}={}){
 await document.fonts?.ready;const probe=document.createElement('canvas').getContext('2d');if(!probe)throw Error('無法產生分享圖片');const measure=(value,size)=>{probe.font=(size>=36?'bold ':'')+size+'px '+font;return probe.measureText(value).width;},pages=layoutDailyImages(rows,measure,{maxBody}),result=[];
 for(const [index,page]of pages.entries()){const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=270+page.reduce((sum,row)=>sum+row.height,0)+80;const ctx=canvas.getContext('2d');if(!ctx)throw Error('無法產生分享圖片');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);const label=(text,x,y,size=32,color='#111827',align='left')=>{ctx.font=`${size>=36?'bold ':''}${size}px ${font}`;ctx.textAlign=align;ctx.fillStyle=color;ctx.fillText(text,x,y);};ctx.fillStyle='#111827';ctx.fillRect(0,0,1080,105);label('福緣素食｜布雞叫貨分配表',45,68,42,'white');label(billDateLabel(date),45,162,32);label('批發人',45,228,29);label('叫貨數量 / 單位',1035,228,29,'#111827','right');let y=270;
 for(const [rowIndex,row]of page.entries()){ctx.fillStyle=row.kind==='product'?'#334155':row.kind==='total'?'#ffedb3':rowIndex%2?'#ffffff':'#f3f4f6';ctx.fillRect(30,y,1020,row.height);row.names.forEach((name,j)=>label(name,48,y+48+j*44,row.kind==='person'?35:39,row.kind==='product'?'#ffffff':'#111827'));row.qtyLines.forEach((value,j)=>label(value,1032,y+48+j*42,row.kind==='person'?39:42,'#111827','right'));y+=row.height;ctx.strokeStyle='#9ca3af';ctx.beginPath();ctx.moveTo(40,y);ctx.lineTo(1040,y);ctx.stroke();}label(`第 ${index+1} / ${pages.length} 張`,1035,canvas.height-28,25,'#677481','right');const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('圖片產生失敗');result.push({blob,filename:`${date}-布雞叫貨分配表-${index+1}.png`});}
 return result;
}
export async function shareDailyImages(images,{navigator=globalThis.navigator,File=globalThis.File}={}){const files=images.map(image=>new File([image.blob],image.filename,{type:'image/png'}));if(!navigator?.share||!navigator.canShare?.({files}))return false;await navigator.share({title:'布雞叫貨分配表',files});return true;}
