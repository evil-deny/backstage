/* Shared connection for the three Fuyuan GitHub Pages interfaces. No secrets. */
(() => {
  'use strict';
  const API='https://fuyuan-api.fuyuan-gooddenny.workers.dev';
  const ADMIN='https://evil-deny.github.io/backstage/';
  const LEGACY_SESSION='fuyuan-google-api-grant-v1';
  const STAFF_SESSION='fuyuan-partner-google-grant-v1';
  const rememberStaff=document.currentScript?.dataset.staffSession==='true';
  const SESSION=rememberStaff?'fuyuan-staff-api-grant-v2':'fuyuan-admin-api-grant-v2';
  // Staff logout must never revoke or erase an administrator's session in the same tab.
  function clearGrant(expectedToken){
    for(const [storage,key]of [[sessionStorage,SESSION],...(rememberStaff?[[localStorage,STAFF_SESSION]]:[])]){
      const raw=storage.getItem(key);if(expectedToken!==undefined){try{if(JSON.parse(raw||'null')?.token!==expectedToken)continue;}catch{continue;}}
      storage.removeItem(key);
    }
  }
  const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function grant(){try{
    if(!rememberStaff&&!sessionStorage.getItem(SESSION)){const legacy=sessionStorage.getItem(LEGACY_SESSION);if(legacy){sessionStorage.setItem(SESSION,legacy);sessionStorage.removeItem(LEGACY_SESSION);}}
    const saved=rememberStaff?localStorage.getItem(STAFF_SESSION):null,s=JSON.parse(saved||sessionStorage.getItem(SESSION)||'null');
    if(s?.token&&s.expires>Date.now()){if(rememberStaff&&!saved)localStorage.setItem(STAFF_SESSION,JSON.stringify(s));return s;}
    clearGrant();
  }catch{}return null;}
  async function confirmSession(session,signal){
    if(!session)return false;
    const response=await fetch(API+'/api'+(rememberStaff?'/staff/access':'/staff'),{headers:{Accept:'application/json',Authorization:'Bearer '+session.token},credentials:'same-origin',signal});
    if(response.status===401)return false;if(!response.ok)return null;
    const data=await response.json();return rememberStaff?data.staff===true:data.admin===true;
  }
  async function request(path,method='GET',body,retried=false){
    const session=grant(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    try{
      const r=await fetch(API+'/api'+path,{method,credentials:'same-origin',headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...(session?{Authorization:'Bearer '+session.token}:{})},body:body?JSON.stringify(body):undefined,signal:controller.signal});
      let data;try{data=await r.json();}catch{throw Error('共用資料服務暫時無法回應，請稍後重試。');}
      if(!r.ok){
        if(r.status===401&&!path.startsWith('/auth/')){
          const active=grant();
          // A response from a previous login cannot invalidate the newly signed-in session.
          if(active?.token&&active.token!==session?.token){if(method==='GET'&&!retried)return request(path,method,body,true);throw Object.assign(Error('登入已更新，請重新操作。'),{status:409,authInvalidated:false});}
          if(session&&active){
            let confirmed;try{confirmed=await confirmSession(active,controller.signal);}catch{confirmed=null;}
            const latest=grant();if(latest?.token!==active.token){if(latest&&method==='GET'&&!retried)return request(path,method,body,true);throw Object.assign(Error('登入已更新，請重新操作。'),{status:409,authInvalidated:false});}
            if(confirmed===null)throw Object.assign(Error('暫時無法確認登入狀態，請稍後重試。'),{status:503,authInvalidated:false});
            if(confirmed){if(method==='GET'&&!retried)return request(path,method,body,true);throw Object.assign(Error(data.error||'此操作未獲授權，請重新整理後重試。'),{status:403,authInvalidated:false});}
          }
          if(session)clearGrant(session.token);
          if(rememberStaff)window.dispatchEvent(new Event('fuyuan-staff-session-ended'));
        }
        throw Object.assign(Error(data.error||'同步失敗'),{status:r.status});
      }
      if(session&&path!=='/logout'&&!path.startsWith('/auth/')&&(path.startsWith('/admin/')||path.startsWith('/staff/')||path==='/orders'||path==='/products?channel=order')){
        const active=grant();if(active?.token!==session.token){if(active&&method==='GET'&&!retried)return request(path,method,body,true);throw Object.assign(Error('登入狀態已更新，請重新整理確認操作結果。'),{status:409,authInvalidated:false});}
      }
      return data;
    }catch(e){if(e instanceof TypeError&&/fetch|network|load failed/i.test(e.message))throw Object.assign(Error('無法連接資料服務，請稍後重新整理；若持續發生，請聯絡管理員檢查服務狀態。'),{code:'NETWORK_UNAVAILABLE'});if(e.name==='AbortError')throw Error('連線逾時，請檢查網路後重試；相同訂單重送不會重複建立。');throw e;}finally{clearTimeout(timer);}
  }
  async function readPages(path,section){
    const rows=[];let cursor=null,revision,seen=new Set();
    do{const query=new URLSearchParams(section?{section}:{});if(cursor!==null)query.set('cursor',String(cursor));const page=await request(path+'?'+query);
      if(!Array.isArray(page.rows)||!(page.nextCursor===null||Number.isSafeInteger(page.nextCursor)&&page.nextCursor>0))throw Error('資料分頁回應不完整，請重新整理');
      if(revision!==undefined&&revision!==page.revision)throw Object.assign(Error('資料已更新，請重新整理'),{status:409});revision=page.revision;rows.push(...page.rows);cursor=page.nextCursor;
      if(cursor!==null){if(seen.has(cursor))throw Error('資料分頁回應重複，請重新整理');seen.add(cursor);}
    }while(cursor!==null);
    return {rows,revision};
  }
  async function pagedOrders(){return (await readPages('/admin/orders/page')).rows;}
  async function pagedBilling(){
    for(let attempt=0;attempt<2;attempt++){try{
      const sections=['bills','manualReturns','people','pillarRecords'],parts=await Promise.all(sections.map(section=>readPages('/admin/billing/page',section))),revision=parts[0].revision;
      if(parts.some(part=>part.revision!==revision))throw Object.assign(Error('結帳資料已更新，請重新整理'),{status:409});
      const people=parts[2].rows;return {revision,bills:parts[0].rows,manualReturns:parts[1].rows.reverse(),deletedPeople:people.filter(p=>!p.purgedAt),removedPersonKeys:people.filter(p=>p.purgedAt).map(p=>p.key),pillarRecords:parts[3].rows.reverse()};
    }catch(error){if(error.status!==409||attempt===1)throw error;}}
  }
  let googleScript;
  function loadGoogle(){
    if(window.google?.accounts?.id)return Promise.resolve();
    if(!googleScript)googleScript=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client?hl=zh_TW';script.async=true;script.defer=true;const timer=setTimeout(()=>{googleScript=null;script.remove();reject(Error('Google 登入載入逾時，請按重新登入'));},15000);script.onload=()=>{clearTimeout(timer);resolve();};script.onerror=()=>{clearTimeout(timer);googleScript=null;script.remove();reject(Error('無法載入 Google 登入，請檢查網路後重試'));};document.head.append(script);});
    return googleScript;
  }
  async function mountGoogle(target,onSignedIn=()=>location.reload(),onError=e=>notice(e.message)){
    if(!target)return;target.textContent='正在連接 Google…';
    const verifier=random();
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
    const challenge=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
    const start=await request('/auth/google/start','POST',{challenge});await loadGoogle();target.textContent='';
    google.accounts.id.initialize({client_id:start.clientId,nonce:start.nonce,auto_select:false,callback:async response=>{
      try{const grant=await request('/auth/google','POST',{credential:response.credential,verifier,rememberStaff});(rememberStaff?localStorage:sessionStorage).setItem(rememberStaff?STAFF_SESSION:SESSION,JSON.stringify(grant));await onSignedIn();}catch(e){onError(e);}
    }});
    google.accounts.id.renderButton(target,{type:'standard',theme:'outline',size:'large',text:'signin_with',shape:'rectangular',locale:'zh_TW',width:Math.max(200,Math.min(320,Math.floor(target.getBoundingClientRect().width)||320))});
  }
  async function connect(){await mountGoogle(document.getElementById('googleSignIn'));}
  function notice(message){let el=document.getElementById('fuyuan-sync-notice');if(!el){el=document.createElement('div');el.id='fuyuan-sync-notice';el.setAttribute('role','status');el.style.cssText='padding:10px 16px;background:#e8f3ed;color:#205d45;text-align:center;font:600 14px/1.6 sans-serif;position:fixed;bottom:110px;left:50%;transform:translateX(-50%);width:min(94vw,680px);border-radius:10px;box-shadow:0 5px 25px #0002;z-index:9999';document.body.prepend(el);}el.textContent=message;clearTimeout(notice.timer);notice.timer=setTimeout(()=>el.remove(),10000);}
  function block(message,action,label='重新連線'){
    let el=document.getElementById('fuyuan-sync-block');if(!el){el=document.createElement('section');el.id='fuyuan-sync-block';el.style.cssText='position:fixed;inset:0;z-index:10000;background:#f5f8f5;display:grid;place-items:center;padding:24px';document.body.append(el);}
    el.innerHTML='<div style="max-width:460px;padding:32px;border:1px solid #d6e5dc;background:white;border-radius:16px;font:18px/1.7 sans-serif;color:#194a36"><h1 style="font-size:26px">福緣共用資料服務</h1><p>'+esc(message)+'</p><button style="background:#20745d;color:white;border:0;border-radius:8px;padding:14px 24px;font:inherit;cursor:pointer">'+esc(label)+'</button></div>';
    el.querySelector('button').onclick=action;
  }
  const ready=Promise.resolve();
  async function products(channel='customer'){return request(channel==='all'?'/admin/products':'/products?channel='+channel);}
  async function loadProducts(channel){for(;;){try{await ready;const data=await products(channel);document.getElementById('fuyuan-sync-block')?.remove();return data;}catch(e){await new Promise(resolve=>block(e.message,resolve));}}}
  async function signOut(){const session=grant();try{if(session)await request('/logout','POST',{});}finally{if(session)clearGrant(session.token);window.google?.accounts?.id?.disableAutoSelect();}}
  window.FuyuanCloud={API,ADMIN,ready,request,pagedOrders,pagedBilling,connect,mountGoogle,products,loadProducts,orders:()=>request('/admin/orders'),place:b=>request('/orders','POST',b),transition:(id,b)=>request('/admin/orders/'+encodeURIComponent(id),'PATCH',b),notice,random,signOut};
})();
