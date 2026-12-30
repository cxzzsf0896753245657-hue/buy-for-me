// 只快取網頁本體與字型，讓沒網路時也能開啟；資料本身由 Firestore 的離線快取處理。
const CACHE='daigou-shell-v4';
// 同一個 github.io 網域還有其他網站，清舊快取時只清自己的
const OK=['gstatic.com','fonts.googleapis.com','fonts.gstatic.com'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./','index.html','firebase-config.js','mail.js','manifest.webmanifest','icon-192.png']).catch(()=>{})))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('daigou-shell')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url),same=u.origin===location.origin,ext=OK.some(h=>u.hostname===h||u.hostname.endsWith('.'+h));
  if(!same&&!ext)return;
  // 自己網站的檔案每次都向伺服器確認有沒有新版，更新後重新整理就看得到
  e.respondWith((same?fetch(r.url,{cache:'no-cache'}):fetch(r)).then(res=>{if(res&&(res.ok||res.type==='opaque')){const cp=res.clone();caches.open(CACHE).then(c=>c.put(r,cp))}return res})
    // 沒網路也沒快取時，只有「打開帳本」這個動作才改給帳本頁；程式檔拿到網頁內容會壞掉，直接回報失敗
    .catch(()=>caches.match(r).then(m=>m||(r.mode==='navigate'&&/\/(index\.html)?$/.test(u.pathname)?caches.match('index.html'):Response.error()))))
});
