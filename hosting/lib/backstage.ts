import {readAdminPage} from './read-pages';
import {staffOrdersWithSettlement} from './staff-settlement';
import {financeAction} from './finance';
import {editReturn} from './return-edit';
import {pillarOrderStatement} from './pillar';
import {personReturnForm,ownPersonReturns,createPersonReturn} from './person-returns';
import {manualOrderPeople,createManualOrder} from './manual-order';
import {applyAutomaticShipment} from '../public/automatic-shipping.js';
import {orderDay,orderPersonKey} from '../public/order-groups.js';
import {stockEvents,stockOverview,changeStock} from './stock';
import {staffAccountSummary} from '../public/staff-account-model.js';
import {defaultBonusSettings} from '../public/bonus-model.js';
import {bonusSettings,saveAttendance} from './bonus';
import {shippedQuantity,plannedQuantity,selectedQuantity,normalizePicking,shortageItems,isDailySupply,canStaffReturn,shippingGroupKey,reservedQuantity,hasConfirmedShipment,hasManualShipment,staffReturnQuantity} from '../public/fulfillment.js';
import {isExtraFee,validateExtraFee,requireRentAmount,requireRentalDetails,rentalItemName,optionalRentAmount} from '../public/extra-fees.js';
import catalog from '../data/catalog.json';
import {hashId} from './order-erasure.mjs';
import {purgeOrder,purgePreview} from './order-purge';
import {billingData,billingAction} from './billing';
import {catalogOrder} from '../public/catalog-order.js';
import {movedCatalog} from '../public/catalog-layout.js';
import {staffEmail,isStaff,isAdmin,requestAccess,allowedOrigin,corsHeaders,startGoogleLogin,googleLogin,revoke,digest,type AccessConfig} from './google-access';
type Product={customerUnitsPerOrderUnit?:number|null;costCents?:number|null;id:string;name:string;category:string;type:string;storage:string;image:string;price:number;orderPrice:number;orderUnit:string;customerUnit:string;stock:number|null;orderVisible:boolean;customerVisible:boolean;revision:number;displayNumber?:number|null;code?:string;deletedAt?:string;deletedCode?:string};
type Item={automaticShipment?:boolean;shipmentConfirmedAt?:string;id:string;name:string;price:number;qty:number;unit?:string;code?:string;category?:string;storage?:string;market:boolean;returnedAt?:string;custom?:boolean;picked?:boolean;pickQty?:number;shippedQty?:number};
type Order={adminNote?:string;shippingBatchId?:string;shortagePolicy?:string;shortageCompletedAt?:string;shortageCompletion?:any;paymentConfirmedAt?:string;pickSelectionVersion?:number;id:string;channel:string;name:string;phone:string;note:string;createdAt:string;status:string;items:Item[];returns:Item[];total:number;market:boolean;revision:number;shippedAt?:string;returnClosedAt?:string;archivedAt?:string;deletedAt?:string;deletedArchivedAt?:string;requestFingerprint?:string;submittedTotal?:number;submittedMarket?:boolean};
const markDailyShipped=(order:Order)=>applyAutomaticShipment(order);
const fail=(status:number,message:string):never=>{throw Object.assign(new Error(message),{status});};
const text=(v:unknown,max=200):string=>typeof v==='string'&&v.trim().length&&v.length<=max?v.trim():fail(400,'文字欄位未填或過長');
const number=(v:unknown,max=1e8):number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max?v:fail(400,'價格與數量必須是非負整數');
let seeded:Promise<void>|null=null;
function decode(row:any):Product{const {creationToken,...body}=JSON.parse(row.body);return {...body,id:row.id,code:body.deletedAt?(body.deletedCode||row.id):Number.isSafeInteger(body.displayNumber)?'P'+body.displayNumber:row.id,orderUnit:body.orderUnit??'件',customerUnit:body.customerUnit??'件',stock:row.stock,price:row.price,orderPrice:row.order_price??row.price,revision:row.revision,orderVisible:!!row.order_visible,customerVisible:!!row.customer_visible};}
export function createRepository(db:D1Database){
 const product=async(id:string)=>{const row=await db.prepare('SELECT * FROM inventory WHERE id=?').bind(id).first();return row?decode(row):fail(404,'找不到商品');};
 const products=async(includeDeleted=false)=> (await db.prepare('SELECT * FROM inventory ORDER BY rowid').all()).results.map(decode).filter(p=>includeDeleted||!p.deletedAt).sort(catalogOrder);
 const orders=async():Promise<Order[]>=> (await db.prepare('SELECT body,revision FROM order_records ORDER BY rowid DESC').all<any>()).results.map(row=>normalizePicking({...JSON.parse(row.body),revision:row.revision}));
 const order=async(id:string):Promise<Order>=>{const row=await db.prepare('SELECT body,revision FROM order_records WHERE id=?').bind(id).first<any>();return row?normalizePicking({...JSON.parse(row.body),revision:row.revision}):fail(404,'找不到訂單');};
 const guard=(id:string)=>db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(id);
 const layout=async()=>{
  const rows=(await db.prepare("SELECT inventory.*, (SELECT revision FROM catalog_state WHERE id='main') AS catalog_revision FROM inventory ORDER BY rowid").all<any>()).results;
  const all=rows.map(decode);return {revision:rows[0]?.catalog_revision??(await db.prepare("SELECT revision FROM catalog_state WHERE id='main'").first<any>())?.revision??0,products:all.filter(p=>!p.deletedAt).sort(catalogOrder),deletedProducts:all.filter(p=>p.deletedAt).sort((a,b)=>String(b.deletedAt).localeCompare(String(a.deletedAt)))};
 };
 const transitionStatements=async(o:Order,revision:number,restock:Item[],action:string)=>{const prior=await order(o.id),changes=o.items.filter(i=>!i.custom).map(i=>{const before=prior.items.find(p=>p.id===i.id),availableDelta=restock.filter(r=>r.id===i.id&&!r.custom).reduce((sum,r)=>sum+r.qty,0),reservedDelta=reservedQuantity(o,i)-(before?reservedQuantity(prior,before):0);return {id:i.id,availableDelta,reservedDelta,physicalDelta:availableDelta+reservedDelta};}).filter(c=>c.availableDelta||c.reservedDelta);const batch=crypto.randomUUID();const statements=[db.prepare('UPDATE order_records SET body=?,revision=revision+1 WHERE id=? AND revision=?').bind(JSON.stringify(o),o.id,revision),guard(batch)];for(const [index,i]of restock.filter(i=>!i.custom).entries())statements.push(db.prepare('UPDATE inventory SET stock=CASE WHEN stock IS NULL THEN NULL ELSE stock+? END,revision=revision+1 WHERE id=? AND (stock IS NULL OR stock+?>=0)').bind(i.qty,i.id,i.qty),guard(batch+'-'+index));statements.push(...stockEvents(db,changes,action==='restoreCancelled'&&o.status==='shipped'?'shipment':({ship:'shipment',shipGroup:'shipment',return:'return',fulfillShortage:'backorder',restoreCancelled:'reserve',cancel:'release',delete:'release'} as any)[action]||'adjustment'),db.prepare('DELETE FROM mutation_guards WHERE id LIKE ?').bind(batch+'%'));return statements;};
 return {product,products,orders,order,layout,
  async initialize(){await db.batch([
   db.prepare("INSERT OR IGNORE INTO catalog_state(id,revision) VALUES('main',0)"),
   db.prepare(`WITH base AS MATERIALIZED (SELECT COALESCE(MAX(CAST(json_extract(body,'$.displayNumber') AS INTEGER)),0) AS n FROM inventory WHERE json_extract(body,'$.deletedAt') IS NULL),
    missing AS MATERIALIZED (SELECT id,ROW_NUMBER() OVER(ORDER BY CASE WHEN id GLOB 'p[0-9]*' AND substr(id,2) NOT GLOB '*[^0-9]*' THEN 0 ELSE 1 END,CASE WHEN id GLOB 'p[0-9]*' THEN CAST(substr(id,2) AS INTEGER) ELSE 0 END,rowid) AS n FROM inventory WHERE json_extract(body,'$.displayNumber') IS NULL AND json_extract(body,'$.deletedAt') IS NULL)
    UPDATE inventory SET body=json_set(body,'$.displayNumber',(SELECT n FROM base)+(SELECT n FROM missing WHERE missing.id=inventory.id)) WHERE id IN (SELECT id FROM missing)`)
  ]);},
  async arrange(ordered:Product[],revision:number,deleted:Product[]=[],restoreId:string|null=null){
   const key=crypto.randomUUID(),now=new Date().toISOString(),statements=[db.prepare("UPDATE catalog_state SET revision=revision+1 WHERE id='main' AND revision=?").bind(revision),guard(key)];
   for(const p of deleted)statements.push(db.prepare("UPDATE inventory SET body=json_set(body,'$.deletedAt',?,'$.deletedCode',?,'$.displayNumber',NULL,'$.deletedOrderVisible',order_visible,'$.deletedCustomerVisible',customer_visible),order_visible=0,customer_visible=0,revision=revision+1 WHERE id=?").bind(now,p.code||p.id,p.id));
   ordered.forEach((p,index)=>{statements.push(db.prepare("UPDATE inventory SET body=json_set(json_remove(body,'$.deletedAt','$.deletedCode'),'$.displayNumber',?),order_visible=CASE WHEN id=? THEN COALESCE(json_extract(body,'$.deletedOrderVisible'),0) ELSE order_visible END,customer_visible=CASE WHEN id=? THEN COALESCE(json_extract(body,'$.deletedCustomerVisible'),0) ELSE customer_visible END,revision=revision+1 WHERE id=?").bind(index+1,restoreId,restoreId,p.id));});
   statements.push(db.prepare('DELETE FROM mutation_guards WHERE id=?').bind(key));
   try{await db.batch(statements);}catch{fail(409,'商品目錄已在其他視窗更新，請重新整理再操作');}return layout();
  },
  async seed(){if(await db.prepare('SELECT id FROM inventory LIMIT 1').first())return;const batches:D1PreparedStatement[]=[];for(let start=0;start<catalog.length;start+=10){const group=catalog.slice(start,start+10);batches.push(db.prepare('INSERT OR IGNORE INTO inventory(id,body,stock,price,order_visible,customer_visible,revision) VALUES '+group.map(()=>'(?,?,?,?,?,?,?)').join(',')).bind(...group.flatMap(p=>[p.id,JSON.stringify(p),p.stock,p.price,p.orderVisible?1:0,p.customerVisible?1:0,p.revision])));}await db.batch(batches);},
  async addProduct(p:Omit<Product,'id'>){
   // Allocate identity and visible number in one serialized batch; identities never change.
   const result=await db.batch([db.prepare("UPDATE catalog_state SET revision=revision+1 WHERE id='main'"),db.prepare(`INSERT INTO inventory(id,body,stock,price,order_price,order_visible,customer_visible,revision)
    SELECT 'p'||next,json_set(?,'$.id','p'||next,'$.displayNumber',(SELECT COALESCE(MAX(CAST(json_extract(body,'$.displayNumber') AS INTEGER)),0)+1 FROM inventory WHERE json_extract(body,'$.deletedAt') IS NULL)),?,?,?,?,?,1 FROM
    (SELECT COALESCE(MAX(CAST(substr(id,2) AS INTEGER)),0)+1 AS next FROM inventory
     WHERE id GLOB 'p[0-9]*' AND substr(id,2) NOT GLOB '*[^0-9]*') RETURNING *`)
    .bind(JSON.stringify(p),p.stock,p.price,p.orderPrice,p.orderVisible?1:0,p.customerVisible?1:0)]);
   return decode(result[1].results[0]);
  },
  async updateProduct(p:Product){const prior=await product(p.id),key=crypto.randomUUID(),delta=prior.stock===null||p.stock===null?null:p.stock-prior.stock;const statements=[...stockEvents(db,[{id:p.id,physicalDelta:0,availableDelta:0}],'opening'),db.prepare('UPDATE inventory SET body=?,stock=?,price=?,order_price=?,order_visible=?,customer_visible=?,revision=revision+1 WHERE id=? AND revision=?').bind(JSON.stringify(p),p.stock,p.price,p.orderPrice,p.orderVisible?1:0,p.customerVisible?1:0,p.id,p.revision),guard(key),...(prior.stock!==p.stock?stockEvents(db,[{id:p.id,physicalDelta:delta,availableDelta:delta}],'adjustment'):[]),db.prepare('DELETE FROM mutation_guards WHERE id=?').bind(key)];try{await db.batch(statements);}catch{fail(409,'商品已在其他視窗更新，請重新整理');}return product(p.id);},
  async findRequest(id:string):Promise<Order|null>{const row=await db.prepare('SELECT body FROM order_records WHERE request_id=?').bind(id).first<any>();if(row)return JSON.parse(row.body);if(await db.prepare('SELECT order_id FROM order_tombstones WHERE request_id IN (?,?)').bind(id,await hashId(id)).first())fail(410,'此訂單已永久刪除，請建立新的訂單');return null;},
  async place(o:Order,requestId:string){const batch=crypto.randomUUID(),statements:D1PreparedStatement[]=[];for(const [index,i]of o.items.entries()){if(i.custom)continue;statements.push(db.prepare(`UPDATE inventory SET stock=CASE WHEN stock IS NULL THEN NULL ELSE stock-? END,revision=revision+1 WHERE id=? AND ${o.channel==='order'?'COALESCE(order_price,price)':'price'}=? AND ${o.channel==='order'?'order_visible':'customer_visible'}=1 AND (stock IS NULL OR stock>=?) AND COALESCE(json_extract(body,'$.${o.channel==='order'?'orderUnit':'customerUnit'}'),'件')=?`).bind(i.qty,i.id,i.price,i.qty,i.unit??'件'),guard(batch+'-'+index));}if(o.channel==='order'&&(o as any).orderedBy)statements.push(db.prepare('INSERT INTO staff_profiles(email,name,updated_at) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at').bind((o as any).orderedBy,o.name,new Date().toISOString()));statements.push(...pillarOrderStatement(db,o),db.prepare('INSERT INTO order_records VALUES(?,?,?,?)').bind(o.id,requestId,JSON.stringify(o),1),...stockEvents(db,o.items.filter(i=>!i.custom).map(i=>({id:i.id,physicalDelta:o.status==='shipped'||i.shipmentConfirmedAt?-i.qty:0,availableDelta:-i.qty,reservedDelta:o.status==='shipped'||i.shipmentConfirmedAt?0:i.qty})),o.status==='shipped'?'shipment':'reserve'),db.prepare('DELETE FROM mutation_guards WHERE id LIKE ?').bind(batch+'%'));await db.batch(statements);},
  async transition(o:Order,revision:number,restock:Item[],action='adjustment'){try{await db.batch(await transitionStatements(o,revision,restock,action));}catch{fail(409,action==='restoreCancelled'?'還原失敗：庫存不足或訂單已更新，請重新整理後確認。':'訂單已更新或補貨庫存不足，請重新整理');}return order(o.id);},
  async transitionBatch(updates:{order:Order;revision:number;restock:Item[]}[]){const statements:D1PreparedStatement[]=[];for(const update of updates)statements.push(...await transitionStatements(update.order,update.revision,update.restock,'shipGroup'));try{await db.batch(statements);}catch{fail(409,'合併出貨未完成：其中一張原單已更新，請重新整理後再試');}return Promise.all(updates.map(update=>order(update.order.id)));},
 };
}
async function prepareShipment(repo:ReturnType<typeof createRepository>,o:Order,b:any,admin:boolean,allowEmpty=false){
    const grouped=b.action==='shipGroup';if(grouped&&o.channel!=='order')fail(400,'只有員工訂單可分單出貨');
    // Old order snapshots may not contain the source category; resolve it once before shipping.
    for(const item of o.items)if(!item.custom&&!item.category){const p=await repo.product(item.id);item.category=p.category;item.storage=p.storage;}
    const groupKey=grouped?text(b.groupKey,20):null;if(grouped&&!['company','two-day','spicy-tofu','other'].includes(groupKey!))fail(400,'出貨分單錯誤');
    const target=grouped?o.items.filter(i=>shippingGroupKey(i)===groupKey):o.items.filter(i=>!i.shipmentConfirmedAt);
    if(!target.length)fail(400,'沒有可出貨品項');if(grouped&&target.some(i=>i.shipmentConfirmedAt))fail(409,'此分單已完成出貨，請勿重複送出');
    const quantities=new Map<string,number>(),requested=grouped?target:o.items;
    if(b.shipQuantities!==undefined){
     if(!Array.isArray(b.shipQuantities)||b.shipQuantities.length!==requested.length)fail(400,'請提供本分單每個品項的實際出貨數量');
     for(const entry of b.shipQuantities){const item=requested.find(i=>i.id===entry?.id);if(!item||quantities.has(item.id))fail(400,'出貨品項重複或不屬於此分單');const qty=number(entry.qty,item.qty);if(item.shipmentConfirmedAt&&qty!==shippedQuantity(item))fail(409,'不能修改已出貨分單的數量');quantities.set(item.id,qty);}
    }else if(b.pickedIds!==undefined){
     if(!Array.isArray(b.pickedIds)||b.pickedIds.some((id:any)=>typeof id!=='string'||!requested.some(i=>i.id===id)))fail(400,'出貨品項錯誤');
     for(const item of requested)quantities.set(item.id,item.shipmentConfirmedAt?shippedQuantity(item):b.pickedIds.includes(item.id)?(plannedQuantity(item)||item.qty):0);
    }else for(const item of requested)quantities.set(item.id,item.shipmentConfirmedAt?shippedQuantity(item):admin?plannedQuantity(item):selectedQuantity(item));
    const isAutomatic=(i:Item)=>shippingGroupKey(i)===null&&(!isDailySupply(i)||o.channel==='order');const automatic=o.items.filter(i=>!i.shipmentConfirmedAt&&isAutomatic(i)),physical=target.filter(i=>!isAutomatic(i));
    for(const item of automatic)quantities.set(item.id,item.qty);
    if(!allowEmpty&&physical.length&&!physical.some(i=>(quantities.get(i.id)||0)>0))fail(400,'請先勾選本分單至少一個出貨品項，並填入大於 0 的數量');
    const finishing=[...new Map([...target.filter(i=>!i.shipmentConfirmedAt),...automatic].map(i=>[i.id,i])).values()],now=new Date().toISOString();
    const restock=finishing.map(i=>({...i,qty:i.qty-(quantities.get(i.id)||0)})).filter(i=>i.qty>0);
    if(finishing.some(canStaffReturn))delete o.returnClosedAt;
    for(const item of finishing){item.shippedQty=quantities.get(item.id)||0;item.pickQty=item.shippedQty;item.picked=item.shippedQty>0;item.shipmentConfirmedAt=now;}
    for(const item of o.items)if(!item.shipmentConfirmedAt)item.shippedQty=0;
    const pending=o.items.some(i=>!i.shipmentConfirmedAt&&!isAutomatic(i));o.status=pending?'picking':'shipped';if(!pending)o.shippedAt=now;
    if(o.channel==='order')o.shortagePolicy='backorder';o.total=o.items.reduce((sum,i)=>sum+i.price*(o.shortagePolicy==='backorder'?i.qty:shippedQuantity(i)),0);o.market=o.items.some(i=>(o.shortagePolicy==='backorder'||shippedQuantity(i)>0)&&i.market);
    if(o.channel==='order')o.shippingBatchId??=crypto.randomUUID();
    return restock;
}
function validateProduct(b:any){if(b.image&&!(typeof b.image==='string'&&/^https:\/\//i.test(b.image)))fail(400,'圖片請使用 HTTPS 網址');if(!['冷凍','冷藏','乾貨'].includes(b.storage))fail(400,'請選擇保存方式');if(typeof b.orderVisible!=='boolean'||typeof b.customerVisible!=='boolean')fail(400,'請設定顯示狀態');const conversion=b.customerUnitsPerOrderUnit;if(conversion!==undefined&&conversion!==null&&(typeof conversion!=='number'||!Number.isFinite(conversion)||conversion<0.000001||conversion>1000000||Math.abs(conversion*1e6-Math.round(conversion*1e6))>0.0001))fail(400,'單位換算請填大於 0 的數字，最多六位小數');return {customerUnitsPerOrderUnit:conversion??null,costCents:b.costCents===null||b.costCents===undefined?null:number(b.costCents,1e10),name:text(b.name,120),category:text(b.category,80),type:text(b.type,80),storage:b.storage,image:typeof b.image==='string'?b.image.slice(0,3000):'',price:number(b.price),orderPrice:number(b.orderPrice??b.price),orderUnit:text(b.orderUnit??'件',20),customerUnit:text(b.customerUnit??'件',20),stock:b.stock===null?null:number(b.stock),orderVisible:b.orderVisible,customerVisible:b.customerVisible};}
// Private notes stay in order backups, but are never serialized to staff/customer APIs.
function publicPayload(value:any):any{if(Array.isArray(value))return value.map(publicPayload);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!['adminNote','costCents','unitCostCents'].includes(key)).map(([key,item])=>[key,publicPayload(item)]));return value;}
export async function handleBackstage(request:Request,db:D1Database,config:AccessConfig={}){
 let adminNotesVisible=false;
 const reply=(status:number,data:unknown,headers:Record<string,string>={})=>Response.json(adminNotesVisible?data:publicPayload(data),{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...corsHeaders(request),...headers}});
 try{
  const url=new URL(request.url),path=url.pathname,method=request.method;
  if(!allowedOrigin(request))fail(403,'不允許此來源操作');
  if(method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders(request)});
  const access=await requestAccess(request,db,config),{admin,staff}=access;
  const lightweight=['/api/admin/orders/page','/api/admin/billing/page','/api/admin/version'].includes(path);
  const members=lightweight?[]:(await db.prepare('SELECT email,created_at FROM staff_members ORDER BY email').all<any>()).results;
  config={...config,STAFF_EMAILS:[config.STAFF_EMAILS,...members.map(m=>m.email)].filter(Boolean).join(',')};
  adminNotesVisible=admin&&path.startsWith('/api/admin/');
  if(path.startsWith('/api/staff/')&&!staff)fail(401,'請使用白名單 Google 帳號登入員工系統');
  if(path==='/api/staff/profile'&&method==='GET'){const email=await staffEmail(request,db);const profile=await db.prepare('SELECT name FROM staff_profiles WHERE email=?').bind(email).first<any>();const previous=profile?null:await db.prepare("SELECT json_extract(body,'$.name') AS name FROM order_records WHERE json_extract(body,'$.orderedBy')=? AND json_extract(body,'$.deletedAt') IS NULL ORDER BY rowid DESC LIMIT 1").bind(email).first<any>();return reply(200,{name:profile?.name||previous?.name||''});}
  if(path==='/api/staff/account-summary'&&method==='GET'){
   const email=await staffEmail(request,db),month=url.searchParams.get('month')||new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7);
   const [orders,billing,rule,attendance]=await Promise.all([createRepository(db).orders(),billingData(db),db.prepare("SELECT body FROM bonus_settings WHERE id='main'").first<any>(),db.prepare("SELECT body FROM bonus_attendance").all<any>()]);
   return reply(200,staffAccountSummary(email,orders,billing.bills,rule?JSON.parse(rule.body):defaultBonusSettings(),month,members.map(m=>m.email),attendance.results.map(r=>JSON.parse(r.body)),billing.manualReturns));
  }
  if(path==='/api/staff/my-orders'&&method==='GET')return reply(200,await staffOrdersWithSettlement(db,await staffEmail(request,db)));
  if(path==='/api/staff/access')return staff?reply(200,{staff:true,admin}):reply(401,{error:'請使用白名單 Google 帳號登入員工系統'});
  if(path==='/api/health')return reply(200,{ok:true});
  if(path==='/api/auth/config'&&method==='GET')return reply(200,{provider:'google',configured:!!config.GOOGLE_CLIENT_ID});
  if(path==='/api/products'&&method==='GET'&&url.searchParams.get('channel')==='order'&&!staff)fail(401,'請使用白名單 Google 帳號登入後讀取批發商品');
  if(path.startsWith('/api/admin/')&&!admin)fail(401,'請先使用 Google 帳號登入');
  if(method==='GET'&&['/api/admin/orders/page','/api/admin/billing/page'].includes(path))return reply(200,await readAdminPage(db,url));
  if(path==='/api/admin/version'&&method==='GET'){const row=await db.prepare("SELECT version FROM admin_data_version WHERE id='main'").first<any>();return reply(200,{version:row?.version??0});}
  if(path==='/api/staff')return reply(200,{admin});
  if(path==='/api/login'&&method==='POST'){if(!admin)fail(401,'請使用 Google 帳號登入');return reply(200,{ok:true});}
  const repo=createRepository(db);if(!seeded)seeded=repo.seed().then(()=>repo.initialize()).catch(e=>{seeded=null;throw e;});await seeded;
  let b:any={};if(['POST','PATCH'].includes(method)){if(Number(request.headers.get('content-length')||0)>1024*1024)fail(413,'資料超過 1 MB');const raw=await request.text();if(new TextEncoder().encode(raw).length>1024*1024)fail(413,'資料超過 1 MB');try{b=JSON.parse(raw);}catch{fail(400,'JSON 格式錯誤');}if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'資料格式錯誤');}
  if(path==='/api/staff/returns/form'&&method==='GET')return reply(200,await personReturnForm(db));
  if(path==='/api/staff/returns'&&method==='GET')return reply(200,await ownPersonReturns(db,await staffEmail(request,db)));
  if(path==='/api/staff/returns'&&method==='POST'){const result=await createPersonReturn(db,b,await staffEmail(request,db));return reply(result.replayed?200:201,result.entry);}
  if(path==='/api/staff/profile'&&method==='PATCH'){const email=await staffEmail(request,db),name=text(b.name,60);await db.prepare('INSERT INTO staff_profiles(email,name,updated_at) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at').bind(email,name,new Date().toISOString()).run();return reply(200,{name});}
  if(path==='/api/staff/stock'&&method==='GET')return reply(200,await stockOverview(db,url.searchParams.get('date')||new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'})));
  if((path==='/api/staff/stock/receipt'||path==='/api/staff/stock/count')&&method==='POST')return reply(200,await changeStock(db,b,path.endsWith('/receipt')?'receipt':'count',await staffEmail(request,db)));
  if(path==='/api/admin/finance')return reply(200,await financeAction(db,method,b,url.searchParams.get('assets')==='1'?'assets':url.searchParams.get('month')||'',await staffEmail(request,db)));
  if(path==='/api/admin/returns/form'&&method==='GET')return reply(200,await personReturnForm(db));
  if(path==='/api/admin/returns'&&method==='POST'){const result=await createPersonReturn(db,b,await staffEmail(request,db));return reply(result.replayed?200:201,result.entry);}
  if(path==='/api/admin/returns/delete'&&method==='POST')return reply(200,await editReturn(db,{...b,qty:0,delete:true},await staffEmail(request,db)));
  if(path==='/api/admin/returns/edit'&&method==='POST')return reply(200,await editReturn(db,b,await staffEmail(request,db)));
  if(path==='/api/admin/manual-orders/people'&&method==='GET')return reply(200,await manualOrderPeople(db));
  if(path==='/api/admin/manual-orders'&&method==='POST'){const result=await createManualOrder(db,b);return reply(result.replayed?200:201,result.order);}
  if(path==='/api/admin/bonus-attendance'&&method==='PATCH')return reply(200,await saveAttendance(db,b));
  if(path==='/api/admin/bonus-settings')return reply(200,await bonusSettings(db,method,b));
  if(path==='/api/admin/staff'&&method==='GET'){
   const notes=(await db.prepare('SELECT email,note FROM staff_admin_notes').all<any>()).results;
   const byEmail=new Map(notes.map(n=>[n.email,n.note]));
   return reply(200,{members:members.map(m=>({...m,note:byEmail.get(m.email)||''})),admins:(config.ADMIN_EMAILS||'').split(',').map(e=>e.trim().toLowerCase()).filter(Boolean).map(email=>({email,note:byEmail.get(email)||''}))});
  }
  if(path==='/api/admin/staff/note'&&method==='POST'){
   const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
   const admins=(config.ADMIN_EMAILS||'').split(',').map(e=>e.trim().toLowerCase());
   if(!members.some(m=>m.email.toLowerCase()===email)&&!admins.includes(email))fail(404,'找不到此員工帳號');
   if(typeof b.note!=='string'||b.note.length>120)fail(400,'備註最多 120 字');
   await db.prepare('INSERT INTO staff_admin_notes(email,note,updated_at) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET note=excluded.note,updated_at=excluded.updated_at').bind(email,b.note.trim(),new Date().toISOString()).run();
   return reply(200,{ok:true});
  }
  if((path==='/api/admin/staff'||path==='/api/admin/staff/delete')&&method==='POST'){
   const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';if(email.length>254||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(email))fail(400,'請輸入有效 Google 信箱');
   if((config.ADMIN_EMAILS||'').split(',').map(e=>e.trim().toLowerCase()).includes(email))fail(400,'管理員已具有員工權限，不需新增或移除');
   if(path.endsWith('/delete'))await db.batch([db.prepare('DELETE FROM staff_members WHERE email=?').bind(email),db.prepare('DELETE FROM api_grants WHERE email=?').bind(email)]);else await db.prepare('INSERT OR IGNORE INTO staff_members(email,created_at) VALUES(?,?)').bind(email,new Date().toISOString()).run();return reply(200,{ok:true});
  }
  if(path==='/api/auth/exchange')fail(410,'請改使用 Google 帳號登入');
  if(path==='/api/auth/google/start'&&method==='POST')return reply(200,await startGoogleLogin(db,config,b));
  if(path==='/api/auth/google'&&method==='POST'){const grant=await googleLogin(db,config,b);if(!grant)fail(401,'Google 登入憑證已失效，請重新登入');return reply(200,grant);}
  if(path==='/api/logout'&&method==='POST'){await revoke(request,db);return reply(200,{ok:true});}
  if(path==='/api/products'&&method==='GET'){const wholesale=url.searchParams.get('channel')==='order',key=wholesale?'orderVisible':'customerVisible';return reply(200,(await repo.products()).filter(p=>p[key]).map(p=>wholesale?{...p,price:p.orderPrice,unit:p.orderUnit}:{id:p.id,name:p.name,category:p.category,type:p.type,storage:p.storage,image:p.image,price:p.price,unit:p.customerUnit,code:p.code,displayNumber:p.displayNumber,inStock:p.stock===null||p.stock>0,stock:null}));}
  if(path==='/api/admin/catalog'&&method==='GET')return reply(200,await repo.layout());
  if(path==='/api/admin/billing'&&method==='GET')return reply(200,await billingData(db));
  if(path==='/api/admin/billing'||path.startsWith('/api/admin/billing/'))return reply(200,await billingAction(db,path,method,b,await repo.orders(),await repo.products(true),members.map(m=>m.email),await staffEmail(request,db)));
  if(path.startsWith('/api/admin/catalog/')&&method==='POST'){
   const current=await repo.layout();if(b.revision!==current.revision)fail(409,'商品目錄已更新，請重新整理');
   if(path==='/api/admin/catalog/reorder'){
    if(!Array.isArray(b.ids)||b.ids.some((id:any)=>typeof id!=='string')||!(b.afterId===null||typeof b.afterId==='string'))fail(400,'請選擇商品及插入位置');
    let ordered:Product[];try{ordered=movedCatalog(current.products,b.ids,b.afterId);}catch(e:any){fail(400,e.message);}return reply(200,await repo.arrange(ordered!,b.revision));
   }
   if(path==='/api/admin/catalog/delete'){
    if(!Array.isArray(b.ids)||!b.ids.length||new Set(b.ids).size!==b.ids.length||b.ids.some((id:any)=>!current.products.some(p=>p.id===id)))fail(400,'請選擇有效商品');
    return reply(200,await repo.arrange(current.products.filter(p=>!b.ids.includes(p.id)),b.revision,current.products.filter(p=>b.ids.includes(p.id))));
   }
   if(path==='/api/admin/catalog/restore'){
    const p=current.deletedProducts.find(p=>p.id===b.id)??fail(400,'找不到已刪除商品');return reply(200,await repo.arrange([...current.products,p],b.revision,[],p.id));
   }
   fail(404,'找不到目錄操作');
  }
  if(path==='/api/admin/products'&&method==='GET')return reply(200,await repo.products());
  if(path==='/api/admin/products'&&method==='POST')return reply(201,await repo.addProduct({...validateProduct(b),revision:1}));
  if(path.startsWith('/api/admin/products/')&&method==='PATCH'){const p=await repo.product(decodeURIComponent(path.split('/').at(-1)!));if(p.deletedAt)fail(409,'商品已刪除，請先還原');if(b.revision!==p.revision)fail(409,'商品已更新，請重新整理');return reply(200,await repo.updateProduct({...p,...validateProduct({...b,customerUnitsPerOrderUnit:b.customerUnitsPerOrderUnit===undefined&&(!b.orderUnit||b.orderUnit===p.orderUnit)&&(!b.customerUnit||b.customerUnit===p.customerUnit)?p.customerUnitsPerOrderUnit:b.customerUnitsPerOrderUnit,costCents:b.costCents===undefined?p.costCents:b.costCents,orderPrice:b.orderPrice??p.orderPrice,orderUnit:b.orderUnit??p.orderUnit,customerUnit:b.customerUnit??p.customerUnit})}));}
  if(path==='/api/orders'&&method==='POST'){
   const channel=b.channel==='order'?'order':'customer';if(channel==='order'&&!staff)fail(401,'請使用白名單 Google 帳號登入員工系統');
   const requestId=text(b.requestId,80),requestFingerprint=await digest(JSON.stringify({channel,...(b.rentAmount!==undefined?{rentAmount:b.rentAmount}:{}),...(b.rental!==undefined?{rental:b.rental}:{}),...(b.rentAmount2!==undefined?{rentAmount2:b.rentAmount2}:{}),...(b.rental2!==undefined?{rental2:b.rental2}:{}),name:b.name,phone:b.phone||'',note:b.note||'',items:Array.isArray(b.items)?b.items.map((i:any)=>({id:i?.id,qty:i?.qty,price:i?.price,...(i?.unit!==undefined?{unit:i.unit}:{}),custom:!!i?.custom,...(i?.custom?{name:i.name}:{})})):null}));
   const result=(o:Order)=>{if(o.requestFingerprint&&o.requestFingerprint!==requestFingerprint)fail(409,'這份訂單已送出；修改內容請開始另一張訂購單');return {id:o.id,total:o.submittedTotal??o.total,market:o.submittedMarket??o.market};};const existing=await repo.findRequest(requestId);if(existing)return reply(201,result(existing));
   const rentAmount=channel==='order'?requireRentAmount(b.rentAmount):null,rental=channel==='order'?requireRentalDetails(rentAmount,b.rental):null,rentAmount2=channel==='order'?optionalRentAmount(b.rentAmount2):0,rental2=channel==='order'?requireRentalDetails(rentAmount2,b.rental2,'rent2'):null;
   const name=text(b.name,60),phone=typeof b.phone==='string'?b.phone.trim().slice(0,40):'';
   if(channel==='customer'&&!/^[\d+()\s-]{6,40}$/.test(phone))fail(400,'請填寫有效聯絡電話');if(!Array.isArray(b.items)||!b.items.length||b.items.length>300)fail(400,'請選擇 1 至 300 項商品');
   const ids=new Set<string>(),items:Item[]=[];for(const i of b.items){if(!i||typeof i!=='object')fail(400,'商品格式錯誤');if(i.custom){if(channel!=='order')fail(403,'顧客不能建立自訂價格品項');const fee=validateExtraFee(i);const qty=number(i.qty,9999);if(!qty||ids.has(i.id))fail(400,'自訂商品重複或數量為零');ids.add(i.id);items.push({id:text(i.id,80),name:fee?.name||text(i.name,120),price:number(i.price),market:i.price===0,qty,unit:text(i.unit??'件',20),custom:true,picked:false,pickQty:qty,...(fee?{category:'額外費用',fee:true}:{})});continue;}const p=await repo.product(text(i.id,80)),qty=number(i.qty,9999);if(p.deletedAt)fail(409,`${p.name} 已刪除，請更新商品`);if(!qty||ids.has(p.id))fail(400,'商品重複或數量為零');ids.add(p.id);if(!p[channel==='order'?'orderVisible':'customerVisible'])fail(409,`${p.name} 已隱藏`);const unit=channel==='order'?p.orderUnit:p.customerUnit;if(i.unit!==undefined&&i.unit!==unit)fail(409,`${p.name} 販售單位已調整，請更新商品`);const price=channel==='order'?p.orderPrice:p.price;if(i.price!==price)fail(409,`${p.name} 價格已調整，請更新商品`);if(p.stock!==null&&p.stock<qty)fail(409,`${p.name} 庫存不足`);items.push({id:p.id,name:p.name,code:p.code,category:p.category,storage:p.storage,price,unit,market:price===0,qty,custom:false,picked:false,pickQty:qty});}
   if(channel==='order'){const rentItem=items.find(i=>i.id==='fee-rent');if((rentAmount===0&&rentItem)||(rentAmount!==0&&(!rentItem||rentItem.price!==rentAmount)))fail(400,'租金位子金額與訂單不一致，請返回修改後再送出');if(rentItem&&rental){(rentItem as any).rental=rental;rentItem.name=rentalItemName(rentItem);}const second=items.find(i=>i.id==='fee-rent-2');if((rentAmount2===0&&second)||(rentAmount2!==0&&(!second||second.price!==rentAmount2)))fail(400,'第二個租金位子金額與訂單不一致');if(second&&rental2){(second as any).rental=rental2;second.name=rentalItemName(second);}}
   const o:Order={...(channel==='order'?{orderedBy:await staffEmail(request,db),rentAmount,...(rental?{rental}:{}),rentAmount2,...(rental2?{rental2}:{})}:{}),id:'FY-'+crypto.randomUUID(),channel,name,phone,note:typeof b.note==='string'?b.note.slice(0,500):'',createdAt:new Date().toISOString(),status:'new',pickSelectionVersion:1,items,returns:[],total:items.reduce((s,i)=>s+i.price*i.qty,0),market:items.some(i=>i.market),revision:1,requestFingerprint,submittedTotal:items.reduce((s,i)=>s+i.price*i.qty,0),submittedMarket:items.some(i=>i.market)};
   markDailyShipped(o);
   try{await repo.place(o,requestId);}catch(e){const previous=await repo.findRequest(requestId);if(previous)return reply(201,result(previous));if(String(e).includes('CHECK constraint')||String(e).includes('UNIQUE constraint'))fail(409,'價格、單位、上下架或庫存已變更，請更新商品後重試');throw e;}return reply(201,result(o));
  }
  if((path==='/api/admin/orders'||path==='/api/staff/orders')&&method==='GET')return reply(200,await repo.orders());
  if(path==='/api/staff/shipping-batch'&&method==='POST'){
   if(!Array.isArray(b.orders)||b.orders.length<2||b.orders.length>50)fail(400,'合併出貨需提供2至50張原單');
   const groupKey=text(b.groupKey,20);if(!['company','two-day','spicy-tofu','other'].includes(groupKey))fail(400,'出貨分類錯誤');
   const ids=new Set<string>(),updates:{order:Order;revision:number;restock:Item[]}[]=[];let identity='',existingBatch:string|undefined,anyShipped=false;
   for(const entry of b.orders){const id=text(entry?.id,100);if(ids.has(id))fail(400,'原單不可重複');ids.add(id);const order=await repo.order(id);if(order.revision!==entry.revision)fail(409,'其中一張原單已更新，請重新整理');if(order.channel!=='order'||order.deletedAt||order.archivedAt||!['new','picking'].includes(order.status))fail(409,'只有未完成出貨的有效員工原單可以合併');
    const key=JSON.stringify([orderDay(order),orderPersonKey(order)]);if(!orderDay(order)||identity&&key!==identity)fail(400,'只能合併同一批發人同一天下單的原單');identity=key;
    if(updates.length===0)existingBatch=order.shippingBatchId;else if(order.shippingBatchId!==existingBatch)fail(409,'已開始出貨的組別不能再併入其他訂單');
    anyShipped ||= hasManualShipment(order);updates.push({order,revision:entry.revision,restock:[]});
   }
   if(anyShipped&&!existingBatch)fail(409,'已有出貨紀錄的原單必須獨立完成');const batchId=existingBatch||crypto.randomUUID();let totalShipped=0;
   for(let index=0;index<updates.length;index++){const update=updates[index],entry=b.orders[index];if(!Array.isArray(entry.shipQuantities))fail(400,'請提供每張原單的出貨數量');update.order.shippingBatchId=batchId;update.restock=await prepareShipment(repo,update.order,{action:'shipGroup',groupKey,shipQuantities:entry.shipQuantities},admin,true);totalShipped+=update.order.items.filter(i=>shippingGroupKey(i)===groupKey).reduce((sum,i)=>sum+shippedQuantity(i),0);}
   if(!totalShipped)fail(400,'請至少勾選一項商品並輸入大於0的出貨數量');return reply(200,{orders:await repo.transitionBatch(updates)});
  }
  if((path.startsWith('/api/admin/orders/')||path.startsWith('/api/staff/orders/'))&&method==='PATCH'){
   const o=await repo.order(decodeURIComponent(path.split('/').at(-1)!));const noteAction=b.action==='saveAdminNote';if(noteAction&&(!admin||!path.startsWith('/api/admin/')))fail(403,'只有後台管理員可以修改內部備註');if(noteAction&&(!Number.isSafeInteger(b.revision)||typeof b.note!=='string'||b.note.length>2000||typeof b.previousNote!=='string'))fail(400,'後台備註最多2000字，請重新整理後再試');if(b.revision!==o.revision&&!(noteAction&&b.previousNote===(o.adminNote||'')))fail(409,noteAction?'後台備註已更新，請取消編輯後核對；未儲存內容仍會保留':'訂單已更新，請重新整理');let restock:Item[]=[];
   if(['confirmPayment','clearPayment'].includes(b.action))fail(403,'收款標記只能從批發結帳操作');
   if(['delete','restoreOrder','restoreCancelled','purge','purgePreview'].includes(b.action)&&!admin)fail(403,'只有管理員可以刪除或還原訂單');
   if(b.action==='purgePreview')return reply(200,await purgePreview(db,o));
   if(b.action==='purge')return reply(200,await purgeOrder(db,o,b.revision,b.confirmPermanent,b.billingRevision));
   if(o.deletedAt&&b.action!=='restoreOrder')fail(409,'訂單已刪除，請先還原');
   if(['cancel','restoreCancelled'].includes(b.action)&&['new','picking','cancelled'].includes(o.status)&&hasManualShipment(o))fail(409,'已有分單出貨，請先處理其餘分單，不能取消或重新還原整張訂單');
   if(noteAction){if(b.previousNote!==(o.adminNote||''))fail(409,'後台備註已由其他管理員修改，請取消編輯後核對新內容');o.adminNote=b.note.trim();}
   else if(b.action==='delete'){const now=new Date().toISOString();restock=o.items.filter(i=>reservedQuantity(o,i)>0).map(i=>({...i,qty:reservedQuantity(o,i)}));o.deletedArchivedAt=o.archivedAt;o.deletedAt=now;o.archivedAt=now;if(['new','picking'].includes(o.status))o.status='cancelled';}
   else if(b.action==='restoreOrder'&&o.deletedAt){if(o.deletedArchivedAt)o.archivedAt=o.deletedArchivedAt;else delete o.archivedAt;delete o.deletedAt;delete o.deletedArchivedAt;}
   else if(b.action==='restoreCancelled'&&o.status==='cancelled'){
    for(const item of o.items.filter(i=>!i.custom)){const p=await repo.product(item.id);if(p.deletedAt)fail(409,`${item.name} 已刪除，請先還原商品再還原訂單`);if((o.channel==='order'?p.orderUnit:p.customerUnit)!==(item.unit||'件'))fail(409,`${item.name} 的單位已變更，請先核對後再還原訂單`);}
    restock=o.items.filter(i=>!i.custom&&!i.shipmentConfirmedAt).map(i=>({...i,qty:-i.qty}));o.status='new';o.pickSelectionVersion=1;delete o.archivedAt;delete o.shippedAt;delete o.returnClosedAt;
    for(const item of o.items)if(!item.shipmentConfirmedAt){item.picked=false;item.pickQty=item.qty;delete item.shippedQty;}markDailyShipped(o);
   }
   else if(b.action==='pick'&&['new','picking'].includes(o.status)){
    const item=o.items.find(i=>i.id===b.itemId)??fail(400,'揀貨品項錯誤');if(item.shipmentConfirmedAt)fail(409,'此分單已完成出貨，不能再修改勾選');if(b.qty===undefined&&typeof b.picked!=='boolean')fail(400,'揀貨品項錯誤');if(b.picked!==undefined&&typeof b.picked!=='boolean')fail(400,'揀貨勾選狀態錯誤');const qty=b.qty===undefined?plannedQuantity(item):number(b.qty,item.qty);item.pickQty=qty;item.picked=(b.picked??item.picked??false)&&qty>0;(o as any).pickSelectionVersion=1;o.status=o.items.some(i=>i.picked)?'picking':'new';
   }else if(['ship','shipGroup'].includes(b.action)&&['new','picking'].includes(o.status)){
    restock=await prepareShipment(repo,o,b,admin);
   }else if(b.action==='fulfillShortage'&&o.channel==='order'&&hasConfirmedShipment(o)&&!o.deletedAt){
    const missing=shortageItems(o);if(!missing.length)fail(400,'沒有尚待補齊的商品');
    restock=missing.map(i=>({...i,qty:-i.qty}));for(const i of o.items)if(missing.some(m=>m.id===i.id)){i.shippedQty=i.qty;i.pickQty=i.qty;i.picked=true;}
    o.shortageCompletedAt=new Date().toISOString();o.shortageCompletion={completedAt:o.shortageCompletedAt,items:missing.map(i=>({id:i.id,qty:i.qty}))};delete o.returnClosedAt;
   }else if(b.action==='cancel'&&['new','picking'].includes(o.status)){restock=o.items.filter(i=>reservedQuantity(o,i)>0).map(i=>({...i,qty:reservedQuantity(o,i)}));o.status='cancelled';}
   else if(b.action==='archive'&&!['new','picking'].includes(o.status)){o.archivedAt=new Date().toISOString();}
   else if(b.action==='closeReturn'&&hasConfirmedShipment(o)){o.returnClosedAt=new Date().toISOString();}
   else if(b.action==='return'&&!(o as any).manualAmountOnly&&hasConfirmedShipment(o)&&!o.deletedAt&&!o.archivedAt&&o.status!=='cancelled'){
    if(!Array.isArray(b.items)||!b.items.length)fail(400,'請選擇退貨商品');const ids=new Set();
    restock=b.items.map((i:any)=>{if(!i||typeof i!=='object')fail(400,'退貨格式錯誤');const original=o.items.find(x=>x.id===i.id)??fail(400,'退貨品項錯誤');if(path.startsWith('/api/staff/')&&!canStaffReturn(original))fail(403,'員工退貨僅限麵腸，其他商品不能退貨');if(path.startsWith('/api/staff/')&&number(i.qty)>staffReturnQuantity(o,original))fail(400,'超過此原單剩餘可退數量，請核對日期與實際出貨數量');if(ids.has(i.id)||shippedQuantity(original)===0)fail(400,'未出貨或重複的品項不能退貨');ids.add(i.id);const qty=number(i.qty),returned=o.returns.filter(r=>r.id===i.id).reduce((s,r)=>s+r.qty,0);if(!qty||qty+returned>shippedQuantity(original))fail(400,'退貨數量超過已出貨數量');return {...original,qty,returnedAt:new Date().toISOString()};});o.returns.push(...restock);if(['shipped','returned'].includes(o.status))o.status='returned';
    if(['shipped','returned'].includes(o.status)&&o.items.filter(i=>shippedQuantity(i)>0&&(!path.startsWith('/api/staff/')||canStaffReturn(i))).every(i=>o.returns.filter(r=>r.id===i.id).reduce((sum,r)=>sum+r.qty,0)>=shippedQuantity(i)))o.returnClosedAt=new Date().toISOString();
   }else fail(400,'此訂單狀態不允許這項操作');return reply(200,await repo.transition(o,noteAction?o.revision:b.revision,restock,b.action));
  }
  if(path==='/api/admin/backup'&&method==='GET')return reply(200,{schema:1,exportedAt:new Date().toISOString(),products:await repo.products(true),orders:await repo.orders(),billing:await billingData(db),bonus:await bonusSettings(db,'GET',{})},{'Content-Disposition':'attachment; filename="backstage-backup.json"'});
  fail(404,'找不到 API');
 }catch(e:any){if(!e.status)console.error(e);return reply(e.status||500,{error:e.status?e.message:'伺服器發生錯誤，請稍後再試'});}
}
