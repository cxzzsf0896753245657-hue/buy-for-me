/* 看懂官網的訂單、發送信。信由 gas/Code.gs 找出來並先拿掉個人資料，這裡只負責判斷。
   不看寄件網站是誰，只看日文訂單信共通的寫法，所以新的官網不用另外設定。
   改這個檔案只要更新網站，不用重貼 Apps Script。測試：node tests/mail.test.js（裡面都是編出來的信） */
(function(root){
const num=s=>s?parseInt(String(s).replace(/,/g,''),10):null;
const half=s=>String(s||'').replace(/[０-９Ａ-Ｚａ-ｚ＃]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248));
const cleanName=raw=>{raw=String(raw||'').trim();return raw.replace(/【[^】]*】/g,'').replace(/\s+/g,' ').trim()||raw};
const MONEY=/^[¥￥\\]\s*([\d,]+)|^([\d,]+)\s*[（(]?円/;
const SUM=/^[\s\[［【■]*(小計|合計|総合計|お支払|ご請求|送料|配送料?|税|消費税|割引|値引|クーポン|手数料|商品小計)/;

/* ── 種類 ── */
const FUT=/(発送|出荷|配送|お届け)(予定|開始|時期|日(の|に)|受付|締)|準備中|発送前|お届け日/;
const S_SHIP=/(発送|出荷|配送)(について|情報|メール|済|の?(ご案内|お知らせ|ご連絡|ご報告|通知)|.{0,5}(完了|しました|されました|致しました))|商品を発送|配送中|お送りしました/;
const S_ORDER=/注文.{0,4}(確認|確定|ありがとう|承|受付|受け付け|完了|受領|お知らせ|通知)|ご?購入.{0,5}(ありがとう|完了|確認|内容)|お買い?上げ|ご?予約.{0,4}(ありがとう|完了|承|確認)|受注.{0,4}(確認|完了|のお知らせ)/;
const T_SHIP=/(発送|出荷)(いた|致)?し(まし)?た(?![らの])|(発送|出荷)され(まし)?た(?![らの])|(発送|出荷).{0,3}完了(しま|いたし|致し)|配送中です/;
const T_ORDER=/ご?注文を?(承|受け?付)|ご?注文(いただき)?.{0,3}ありがとう|ご?購入.{0,4}ありがとう|注文が確定|ご注文.{0,12}(出荷|発送)予定/;
const EVENT=/チケット|公演|来場|宿泊|搭乗/; // 票券、訂房也有「注文番号」，不是代購的貨
function mailType(s,t,tr){
 if(EVENT.test(s)&&!/グッズ|発送|出荷/.test(s))return'';
 if(/遅延|遅れ|延期|(発送|予定日).{0,6}変更/.test(s))return'delay';
 if(/キャンセル|取り?消/.test(s))return'cancel';
 if(S_SHIP.test(s)&&!FUT.test(s)&&(tr||!/準備/.test(s)))return'shipped';
 if(S_ORDER.test(s))return'ordered';
 if(tr&&!/準備中/.test(s)||T_SHIP.test(t))return'shipped';
 if(T_ORDER.test(t)||/注文/.test(s))return'ordered';
 return''}

/* ── 編號 ── */
const ok=v=>v&&v.replace(/\D/g,'').length>=3?v.replace(/-+$/,''):'';
function orderNo(s,t){
 const p=(x,re)=>{const m=x.match(re);return ok(m&&m[1])},V='[\\s)）\\]］】:：は]*[#＃]?\\s*([A-Za-z0-9][A-Za-z0-9\\-]{2,})';
 const direct=p(s,/([A-Z]{3,}-\d{5,})/)||p(t,new RegExp('受注\\s?(?:番号|コード|No\\.?)'+V))||p(s,new RegExp('(?:注文|オーダー)\\s?(?:番号|ID|No\\.?)'+V))||p(t,new RegExp('(?:注文|オーダー)\\s?(?:番号|ID|No\\.?)'+V,'i'))||p(s+'\n'+t,/注文\s*[#＃]\s*([A-Za-z0-9\-]{3,})/);
 if(direct)return direct;
 // 批發商一樣商品一個「受付番号」：拿最小的當這張單的編號，下單信和出貨信才會一致
 const many=[...t.matchAll(/受付番号[\s\]］】:：]*(\d{4,})/g)].map(m=>m[1]).sort((a,b)=>a.length-b.length||(a<b?-1:1));
 return many[0]||''}

/* ── 物流 ── */
const CAR=[['ヤマト運輸',/ヤマト|kuronekoyamato|yamato/i],['佐川急便',/佐川|sagawa/i],['日本郵便',/日本郵便|ゆうパック|郵便局|japanpost|japan post/i],['福山通運',/福山通運|fukutsu/i],['西濃運輸',/西濃|seino/i],['DHL',/\bDHL\b/i],['FedEx',/fedex/i]];
const URLOF={'ヤマト運輸':n=>'https://member.kms.kuronekoyamato.co.jp/parcel/detail?pno='+n,'佐川急便':n=>'https://k2k.sagawa-exp.co.jp/p/web/okurijosearch.do?okurijoNo='+n,'日本郵便':n=>'https://trackings.post.japanpost.jp/services/srv/search/direct?locale=ja&reqCodeNo1='+n};
function shipInfo(t){
 const url=(t.match(/https?:\/\/[^\s<>"）)]*(?:kuronekoyamato|sagawa-exp|japanpost|fukutsu|seino)[^\s<>"）)]*/)||[])[0]||'';
 let tr='';const re=/(?:送り状|追跡|伝票|問い?合わ?せ)(?:伝票)?\s?(?:番号|No\.?)[\s\]］】)）:：は]*([A-Z]{2}\d{9}[A-Z]{2}|\d[\d\- ]{7,}\d)/g;
 for(const m of t.matchAll(re)){const d=m[1].replace(/[\s\-]/g,'');if(d.length>=10&&d.length<=14){tr=d;break}}
 if(!tr){const m=url.match(/(?:pno|okurijoNo|no01|number01|reqCodeNo1|requestNo1)=(\d{10,14})/);if(m)tr=m[1]}
 const lab=(t.match(/配送(?:会社|業者)[\s\]］】]*[:：]?\s*([^\n:：]{2,24})/)||[])[1]||'';
 const hit=CAR.find(([,r])=>r.test(lab))||(tr||url?CAR.find(([,r])=>r.test(url))||CAR.find(([,r])=>r.test(t)):null);
 const car=hit?hit[0]:lab.trim();
 return{tr,car:tr||lab?car:'',url:url&&tr&&url.replace(/\D/g,'').includes(tr)?url:tr&&URLOF[car]?URLOF[car](tr):url}}

/* ── 商品 ── */
// 一行一格：「商品名 ... 名稱」「[注文単価] \325」「金額： ¥1,300」；只有標題時，值在下一行
const F={name:/^(?:商品名|品名|アイテム名|商品名称)$/,opt:/^内訳$/,price:/^(?:販売単価|注文単価|単価|価格|販売価格|商品単価|金額)$/,qty:/^(?:個数|数量|点数|注文点数|注文数|ご注文数|購入数)$/,code:/^(?:商品コード|商品番号|品番)$/};
function field(l){const m=l.match(/^[\s\[［【■●○◆◇・]*([^\s\[\]［］【】:：.．…・¥￥\\\d][^\[\]［］【】:：.．…¥￥\\\d]*?)[\s\]］】]*(?:[:：.．…・]+|\s|$)[\s.．…・:：\]］】]*(.*)$/);if(!m)return null;
 const k=m[1].replace(/\s/g,'');for(const n in F)if(F[n].test(k))return[n,m[2].trim()];return null}
// 「價格 6,160(円) x 2(個)」：名稱在上一行
const PXQ=/^(?:価格|単価|販売価格|金額)?\s*[:：]?\s*[¥￥\\]?\s*([\d,]+)\s*[（(]?円?[)）]?\s*(?:[（(]税込[)）])?\s*[×xX✕*]\s*(\d+)/;
function byField(L){const out=[];let cur=null,free=[];
 const push=n=>{cur={code:'',name:n||'',price:null,qty:null,_w:!!n};out.push(cur)};
 for(let i=0;i<L.length;i++){const l=L[i];let f=field(l);
  if(!f){if(SUM.test(l)){cur=null;free=[]}else if(!MONEY.test(l)&&!/^\[[^\]]*\]$|番号|^追跡$|日本郵便|ヤマト運輸|佐川急便|https?:|\d{4}-\d{4}/.test(l))free.push(l);continue}
  let[k,v]=f;if(!v&&L[i+1]&&!field(L[i+1])){v=L[++i]}
  if(k==='code'){push('');cur.code=v;free=[];continue}
  if(k==='name'){if(!cur||cur.name)push('');cur.name=cleanName(v);cur._w=true;free=[];continue}
  if(k==='opt'){if(cur&&v)cur.name=cleanName(v);continue}
  const x=k==='price'&&half(v).match(PXQ); // 單價和數量寫在同一行
  if(x&&free.length){push(cleanName(free[free.length-1]));cur.price=num(x[1]);cur.qty=+x[2];free=[];continue}
  const n=num((half(v).match(/[\d,]+/)||[])[0]);if(n==null)continue;
  // 沒有「商品名」標題的版型：價格或數量前面那兩行就是名稱
  if(!cur||cur[k]!=null){if(!free.length)continue;push(free.slice(-2).map(x=>{const j=x.search(/[:：]/);return(j>0?x.slice(j+1):x).replace(/[【】]/g,'').trim()}).filter(Boolean).join(' '))}
  else if(!cur.name&&free.length)cur.name=free[free.length-1];
  cur[k]=n;free=[]}
 return out.filter(x=>x.name&&(x.price!=null||x.qty!=null)).map(({_w,...x})=>({...x,qty:x.qty||1}))}
function items(t){
 const L=t.split('\n').map(s=>s.trim()).filter(Boolean),a=byField(L);if(a.length)return a;
 const out=[];
 for(let i=0;i<L.length;i++){
  const q=L[i].match(PXQ);if(q){if(i&&!MONEY.test(L[i-1])&&!PXQ.test(L[i-1]))out.push({code:'',name:cleanName(L[i-1]),price:num(q[1]),qty:+q[2]});continue}
  const m=L[i].match(/^(.{6,}?)[\s\u3000]*[×xX✕][\s\u3000]*(\d+)(?:[\s\u3000]*[¥￥][\s\u3000]*([\d,]+))?$/);if(!m)continue;
  let price=num(m[3]);
  // 價格在下一行；中間可能夾一行尺寸
  for(let k=1;k<=2&&price===null&&L[i+k];k++){const p=L[i+k].match(/^[¥￥]\s*([\d,]+)/);if(p)price=num(p[1]);else if(L[i+k].length>30||SUM.test(L[i+k])||/[×xX✕]\s*\d+$/.test(L[i+k]))break}
  out.push({code:'',name:cleanName(m[1]),price,qty:+m[2]})}
 return out}

/* ── 一封信 ── */
function parseMail(m){
 const s=half(m.subject),t=half(m.text),sh=shipInfo(t),type=mailType(s,t,sh.tr);if(!type)return null;
 const no=orderNo(s,t);if(!no&&!(type==='shipped'&&sh.tr))return null;
 const pick=re=>num((t.match(re)||[])[1]),it=items(String(m.text||''));
 const sub=pick(/(?:^|\n)[\s\[［]*(?:商品)?小計[\s\]］]*[:：]?\s*[¥￥\\]?\s*([\d,]+)/);
 // 有些官網「× 2」下面寫的是兩件加起來的錢：加總跟小計對得上時換回單價
 if(sub&&it.some(x=>x.qty>1)&&it.every(x=>x.price!=null)){const u=it.reduce((a,x)=>a+x.price*x.qty,0),l=it.reduce((a,x)=>a+x.price,0);
  if(u!==sub&&l===sub&&it.every(x=>x.price%x.qty===0))for(const x of it)x.price/=x.qty}
 const od=t.match(/(?:注文日時|注文日|購入日|日時)[\s\]］:：]*(\d{4})[年\/.\-]\s*(\d{1,2})[月\/.\-]\s*(\d{1,2})日?\s*(\d{1,2}:\d{2})?/),p2=x=>('0'+x).slice(-2);
 const br=t.match(/【([^】]*(?:発送|入荷)[^】]*)】/),ed=t.match(/(?:発送|出荷)予定日[\s\]］:：]*(20\d\d[年\/.\-]\s*\d{1,2}[月\/.\-]\s*\d{1,2})/);
 return{id:m.id,type,date:m.date,subject:m.subject,from:m.from||'',shop:m.name||m.from||'',orderNo:no,orderDate:od?`${od[1]}-${p2(od[2])}-${p2(od[3])}${od[4]?'T'+od[4]:''}`:'',items:it,subtotal:sub,
  total:pick(/(?:^|\n)[\s\[［【■]*(?:ご請求|お支払い?)?合計(?:金額)?(?:[（(]税込み?[)）])?[\s\]］】]*[:：]?\s*[¥￥\\]?\s*([\d,]+)/),
  carrier:sh.car,tracking:type==='shipped'?sh.tr:'',trackUrl:type==='shipped'?sh.url:'',eta:br?br[1].split('、')[0]:ed?ed[1]:''}}

/* 寄件網站：同一家的下單信和出貨信可能用不同子網域，只看後面兩段（co.jp 這種看三段） */
function shopKey(a){const h=String(a||'').split('@').pop().toLowerCase().split('.'),n=/^(co|ne|or|com)$/.test(h[h.length-2]||'')?3:2;return h.slice(-n).join('.')}
/* 腳本回傳的一包信 → {mails, unknown}。認不得的只留「同一家官網有認得其他信」的，廣告不列 */
function readRaw(j){const mails=[],un=[];for(const m of j.raw||[]){const r=parseMail(m);if(r)mails.push(r);else un.push(m)}
 const known=new Set(mails.map(m=>shopKey(m.from)));
 return{mails,unknown:[...un,...(j.rest||[])].filter(m=>known.has(shopKey(m.from))&&/発送|出荷|注文/.test(m.subject)).map(m=>({date:String(m.date).slice(0,10),subject:m.subject}))}}
const sameItems=(a,b)=>{const k=L=>(L||[]).map(x=>String(x.name).replace(/\s+/g,'')+'×'+(x.qty||1)).sort().join('|'),x=k(a);return!!x&&x===k(b)};
/* 沒寫訂單編號的發送信：同一家、還沒發送、商品和數量完全一樣的訂單只有一張，而且那張也只對得上這封，才自動接上；其餘交給使用者選 */
function joinLoose(mails,fix){const loose=mails.filter(m=>!m.orderNo),done=new Set(mails.filter(m=>m.orderNo&&m.type!=='ordered').filter(m=>m.type!=='delay').map(m=>m.orderNo)),ord=new Map();
 for(const m of mails)if(m.orderNo&&m.type==='ordered'&&!done.has(m.orderNo)&&m.items.length)ord.set(m.orderNo,m);
 const c=loose.map(m=>[...ord.values()].filter(o=>shopKey(o.from)===shopKey(m.from)&&String(o.date)<=String(m.date)&&sameItems(o.items,m.items)).map(o=>o.orderNo));
 const pend=[];loose.forEach((m,i)=>{const f=(fix||{})[m.id];if(f)m.orderNo=f;else if(c[i].length===1&&c.filter(x=>x.includes(c[i][0])).length===1)m.orderNo=c[i][0];else pend.push({...m,like:c[i]})});
 return pend}
const api={parseMail,readRaw,joinLoose,shopKey,sameItems};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.MAIL=api;
})(typeof window!=='undefined'?window:globalThis);
