/**
 * 代購帳本：Gmail 官網信件整理（第 2 版）
 * 只會「讀」信，不會寄信、不會刪信、不會改信。
 * 不用再填官網的寄件地址：日文的下單、發送、延遲、取消通知信都會自動找出來。
 * 這裡只負責找信和去掉個人資料；怎麼看懂信寫在帳本網站（mail.js），以後遇到新寫法只要更新網站，不用再重貼這份腳本。
 * 交給帳本的是信裡跟訂單有關的幾行字（編號、商品、金額、物流），姓名、地址、電話、信箱和登入連結都會先拿掉。
 */

// ★ 密鑰不寫在程式碼裡：到 Apps Script「專案設定 → 指令碼屬性」新增 TOKEN，值填帳本「設定 → 信件追蹤」裡的密鑰
const TOKEN = PropertiesService.getScriptProperties().getProperty('TOKEN') || '';

const VERSION = 2;

// 賣貨便的通知信（訂單成立、取消、取貨），用來回寫買家有沒有下單
const MYSHIP_SENDERS = ['no-reply@sp88.com'];

const MAX_THREADS = 300;

// 一般信件：標題或內文有訂單、發送用語。促銷分類裡的信：標題要更像訂單信才看
const FIND = '{subject:発送 subject:出荷 subject:注文 subject:配送 subject:受注 subject:お届け subject:購入 subject:キャンセル "発送いたしました" "発送しました" "発送されました" "出荷いたしました" "出荷しました" "出荷されました" "追跡番号" "送り状番号" "伝票番号"}';
const FIND_PROMO = '{subject:注文番号 subject:受注番号 subject:発送しました subject:発送完了 subject:出荷完了 subject:発送のご案内 subject:発送のお知らせ subject:ご注文ありがとうございます subject:ご注文内容}';
// 批發商電子報很多，標題常寫「発送」「出荷」，先排除可以快一點（就算沒排除也不會被當成訂單）
const SKIP = '-in:sent -in:draft -from:sp88.com -from:auto_reply@superdelivery.com';

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.code && p.state) return threadsCallback(p);
  if (!TOKEN || TOKEN.indexOf('請改成') === 0 || p.k !== TOKEN) return out({ error: 'unauthorized' });
  if (p.a === 'thauth') return out(threadsAuthUrl());
  if (p.a === 'threads') return out(threadsReplies(p.u || '', p.g || ''));
  if (p.a === 'thstatus') return out(threadsStatus(p.g || ''));
  if (p.a === 'thposts') return out(threadsPosts());
  const days = Math.min(Math.max(parseInt(p.days, 10) || 90, 1), 365);
  const shop = findShopMails(days);
  const myship = [];
  const q2 = '(' + MYSHIP_SENDERS.map(function (s) { return 'from:' + s; }).join(' OR ') + ') subject:賣貨便 newer_than:' + days + 'd';
  GmailApp.search(q2, 0, 200).forEach(function (th) {
    th.getMessages().forEach(function (m) {
      const r = parseMyship(m.getSubject(), m.getPlainBody(), m.getDate(), m.getBody());
      if (r) { r.id = m.getId(); myship.push(r); }
    });
  });
  return out({ v: VERSION, updated: new Date().toISOString(), read: shop.read, raw: shop.raw, rest: shop.rest, myship: myship });
}

/** 找出像訂單的信。raw：可以交給帳本看的；rest：標題像但內容沒有編號的，只給標題 */
function findShopMails(days) {
  const seen = {}, raw = [], rest = [];
  let read = 0;
  [FIND + ' -category:promotions', FIND_PROMO + ' category:promotions'].forEach(function (f) {
    const ths = [];
    for (let i = 0; i < MAX_THREADS; i += 100) {
      const part = GmailApp.search(f + ' ' + SKIP + ' newer_than:' + days + 'd', i, 100);
      Array.prototype.push.apply(ths, part);
      if (part.length < 100) break;
    }
    if (!ths.length) return;
    GmailApp.getMessagesForThreads(ths).forEach(function (ms) {
      ms.forEach(function (m) {
        const id = m.getId();
        if (seen[id] || m.isDraft()) return;
        seen[id] = 1; read++;
        const from = splitFrom(m.getFrom()), subject = m.getSubject();
        const r = slimMail(subject, m.getPlainBody(), function () { return m.getBody(); });
        const o = { id: id, date: m.getDate().toISOString(), from: from.addr, name: from.name, subject: subject };
        if (r) { o.text = r; raw.push(o); }
        else if (/発送|出荷|注文/.test(subject)) rest.push(o);
      });
    });
  });
  return { read: read, raw: raw, rest: rest.slice(0, 60) };
}

function splitFrom(s) {
  const m = String(s || '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  return m ? { name: m[1].trim(), addr: m[2].trim().toLowerCase() } : { name: '', addr: String(s || '').trim().toLowerCase() };
}

// 看得到編號才算訂單信：「注文番号」「追跡番号」這類字後面真的有號碼
const HAS_NO = /(?:注文|受注|受付|追跡|送り状|伝票|オーダー|問い?合わ?せ)(?:伝票)?\s?(?:番号|コード|ID|No\.?)[\s\u3000)）\]］】:：は#＃]*[A-Za-z0-9][A-Za-z0-9\-]{3,}|注文\s*[#＃]\s*\d{3,}/i;
const HAS_CODE = /[A-Z]{3,}-\d{5,}/;
const hasNo = function (x) { return HAS_NO.test(x) || HAS_CODE.test(x); };
// 登入碼、密碼信一律不看
const SECRET = /認証|確認コード|ワンタイム|パスワード|ログイン|驗證碼|验证码|您的代碼|verification|one-time|passcode/i;
const CARRIER_URL = /kuronekoyamato|sagawa-exp|japanpost|fukutsu|seino|e-service\.seino|dhl\.com|fedex\.com/i;

/** 只留跟訂單有關的行，拿掉個人資料。不像訂單信回傳 '' */
function slimMail(subject, plain, html) {
  subject = String(subject || '');
  if (SECRET.test(subject)) return '';
  let t = slimText(plain);
  const enough = function (x) { return hasNo(x) && /(?:[×xX✕]\s*\d|数量|個数|点数|商品名)/.test(x); };
  if (!enough(t) && typeof html === 'function' && (hasNo(subject + '\n' + t) || t.length < 200)) {
    const h = slimText(stripHtml(html())); // 有些官網的純文字版沒有商品，改讀網頁版
    if (hasNo(h) || h.length > t.length) t = h;
  }
  return hasNo(subject) || hasNo(t) ? (t || ' ').slice(0, 12000) : '';
}

function slimText(text) {
  const NUM = /[¥￥\\]\s*[\d,]+|[\d,]+\s*[（(]?円|[×xX✕]\s*\d+|\d\s*(?:点|個|枚|冊|本|セット)|数量|個数|点数|単価|価格|金額|合計|小計|商品名|品名|商品コード|内訳/;
  const KEY = /注文|受注|受付番号|日時|発送|出荷|配送|予定|追跡|送り状|伝票|問い?合わ?せ番号|キャンセル|取り?消|遅延|遅れ|入荷|購入|ヤマト|佐川|日本郵便|ゆうパック|西濃|福山|sagawa|yamato|japan post|dhl|fedex|kuronekoyamato|japanpost|fukutsu/i;
  const LABEL = /番号|送り状|追跡|伝票/;
  const PRIVATE = /〒|\bTEL\b|電話|住所|お名前|様\s*$|届け先|注文者|@|クレジット|Mastercard|VISA|JCB|下4桁|で終わる|(?:都|道|府|県)\s?.{1,8}[市区郡町村]|(?:^|[^\d-])\d{3}-\d{4}(?![\d-])/i;
  const L = String(text || '').replace(/\r/g, '').split('\n').map(function (s) {
    return s.replace(/https?:\/\/[^\s<>"'）)]+/g, function (u) { return CARRIER_URL.test(u) ? u : ''; })
      .replace(/[\s\u3000\u00a0\u00ad\u034f\u200b-\u200f\u2060\ufeff]+/g, ' ').trim()
      .replace(/^(?!.{0,6}(?:お客|皆|神|王)様).{1,30}?\s?様\s?(?=この度|いつも|ご注文|お世話)/, ''); // 「○○ 様 ご注文の商品を…」只留後半
  }).filter(function (s) { return s && /[^\s\-–—=_*＊━─|/+()（）]/.test(s); });
  const isNo = function (s) { return /^[A-Za-z]{0,3}[\d\- ]{8,}[A-Za-z]{0,2}$/.test(s); };
  return L.filter(function (s, i) {
    const labelled = LABEL.test(s) && /\d{4}/.test(s);
    if (PRIVATE.test(s) && !labelled) return false;
    if (/(?:^|[^\d-])0\d{1,3}-\d{2,4}-\d{4}(?![\d-])/.test(s) && !labelled) return false; // 電話
    if (isNo(s)) return i > 0 && LABEL.test(L[i - 1]); // 單獨一行的號碼：上一行是「追跡番号」之類才留
    if (NUM.test(s) || KEY.test(s)) return true;
    for (let k = 1; k <= 3; k++) { // 價格、數量前面幾行多半是商品名稱；中間隔著地址或標題就不算
      const n = L[i + k];
      if (!n || PRIVATE.test(n)) return false;
      if (NUM.test(n)) return true;
      if (KEY.test(n)) return false;
    }
    return false;
  }).join('\n');
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 把 HTML 信件轉成一行一行的純文字；物流公司的連結留在文字後面 */
function stripHtml(html) {
  return String(html || '')
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, function (a, u, t) { return CARRIER_URL.test(u) ? t + '\n' + u.replace(/&amp;/g, '&') + '\n' : t; })
    .replace(/<(br|\/p|\/div|\/tr|\/td|\/th|\/h\d|\/li)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&yen;|&#165;/g, '¥').replace(/&times;|&#215;/g, '×')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, function (a, n) { return String.fromCodePoint(+n); })
    .replace(/\n\s*\n+/g, '\n');
}

/** 把 HTML 表格拆成一列一列的儲存格文字 */
function tableRows(html) {
  var rows = [], tr, td, reTr = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  while ((tr = reTr.exec(String(html || '')))) {
    var cells = [], reTd = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    while ((td = reTd.exec(tr[1]))) cells.push(stripHtml(td[1]).replace(/\s+/g, ' ').trim());
    if (cells.length) rows.push(cells);
  }
  return rows;
}

/** 解析賣貨便通知信；收件者姓名、門市、電話一律不讀。不是訂單通知回傳 null */
function parseMyship(subject, body, date, html) {
  subject = String(subject || '');
  var type = /訂單成立/.test(subject) ? 'ordered' : /訂單取消|取消訂單/.test(subject) ? 'cancel'
    : /完成取貨|已取貨|完成取件/.test(subject) ? 'picked'
    : /未取|未於.{0,10}取貨|退回|退貨/.test(subject) ? 'unpicked' : ''; // 例如「買家未於3天內取貨」
  if (!type) return null;
  var text = String(body || '') + '\n' + stripHtml(html);
  var no = (text.match(/CM\d{10,}/) || [])[0] || '';
  if (!no) return null;
  var money = function (s) { var m = String(s || '').match(/[\d,]+/); return m ? parseInt(m[0].replace(/,/g, ''), 10) : null; };
  var r = { type: type, date: (date instanceof Date ? date : new Date(date)).toISOString(), orderNo: no, shop: '', pay: '', items: [], total: null };
  if (type === 'ordered' && html) {
    var rows = tableRows(html), inItems = false;
    rows.forEach(function (c) {
      var k = c[0] || '';
      if (/^賣場名稱/.test(k)) r.shop = c[1] || '';
      else if (/^付款方式/.test(k)) r.pay = c[1] || '';
      else if (/^商品名稱$/.test(k) && /單價/.test(c[1] || '')) inItems = true;
      else if (/^商品總額|^運費|^訂單總額|^買家回饋/.test(k)) { inItems = false; if (/^訂單總額/.test(k)) r.total = money(c[1]); }
      else if (inItems && c.length >= 4) r.items.push({ name: k, price: money(c[1]), qty: money(c[2]) || 1, sub: money(c[3]) });
    });
  }
  return r;
}

/** 在 Apps Script 編輯器裡選這個函式按「執行」，可以在「執行記錄」看到找到哪些信 */
function testRun() {
  var r = findShopMails(30);
  Logger.log('讀了 ' + r.read + ' 封，像訂單的有 ' + r.raw.length + ' 封\n' + r.raw.map(function (m) { return m.date.slice(0, 10) + '  ' + m.name + '  ' + m.subject; }).join('\n'));
}
/* ───────── Threads 開團留言 ─────────
 * 只「讀」你自己貼文底下的回覆（帳號、留言文字、時間），不會發文、不會回覆、不會按讚。
 * 需要在「專案設定 → 指令碼屬性」放 THREADS_APP_ID、THREADS_APP_SECRET（Meta 開發者後台的 Threads 應用程式編號和密鑰），
 * 然後在帳本按「連接 Threads 帳號」授權一次。授權後的存取權杖存在 THREADS_TOKEN，每週自動延長，不會寫進程式碼。
 */
const TH_API = 'https://graph.threads.net/v1.0';
function thProps() { return PropertiesService.getScriptProperties(); }
function thRedirect() { return ScriptApp.getService().getUrl(); }

function threadsAuthUrl() {
  const P = thProps(), id = String(P.getProperty('THREADS_APP_ID') || '').trim(), sec = String(P.getProperty('THREADS_APP_SECRET') || '').trim();
  if (!id || !sec) return { error: 'threads_no_app' };
  const st = Utilities.getUuid();
  P.setProperty('THREADS_STATE', st);
  P.setProperty('THREADS_STATE_AT', String(Date.now()));
  return {
    url: 'https://threads.net/oauth/authorize?client_id=' + encodeURIComponent(id) +
      '&redirect_uri=' + encodeURIComponent(thRedirect()) +
      '&scope=threads_basic,threads_read_replies&response_type=code&state=' + encodeURIComponent(st),
    redirect: thRedirect()
  };
}

function threadsCallback(p) {
  const P = thProps(), st = P.getProperty('THREADS_STATE'), at = +P.getProperty('THREADS_STATE_AT') || 0;
  const page = function (msg) { return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width"><p style="font:16px sans-serif;padding:24px">' + msg + '</p>'); };
  if (!st || p.state !== st || Date.now() - at > 30 * 60 * 1000) return page('授權連結已過期，請回帳本再按一次「連接 Threads 帳號」。');
  P.deleteProperty('THREADS_STATE');
  try {
    const code = String(p.code).replace(/#_$/, '');
    const r1 = JSON.parse(UrlFetchApp.fetch('https://graph.threads.net/oauth/access_token', {
      method: 'post', muteHttpExceptions: true,
      payload: { client_id: String(P.getProperty('THREADS_APP_ID') || '').trim(), client_secret: String(P.getProperty('THREADS_APP_SECRET') || '').trim(), grant_type: 'authorization_code', redirect_uri: thRedirect(), code: code }
    }).getContentText());
    if (!r1.access_token) throw new Error((r1.error && r1.error.message) || '拿不到權杖');
    const r2 = JSON.parse(UrlFetchApp.fetch('https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=' +
      encodeURIComponent(String(P.getProperty('THREADS_APP_SECRET') || '').trim()) + '&access_token=' + encodeURIComponent(r1.access_token), { muteHttpExceptions: true }).getContentText());
    if (!r2.access_token) throw new Error((r2.error && r2.error.message) || '換不到長期權杖');
    P.setProperty('THREADS_TOKEN', r2.access_token);
    P.setProperty('THREADS_TOKEN_AT', String(Date.now()));
    return page('Threads 已連接，可以關掉這一頁回到帳本。');
  } catch (err) {
    return page('連接失敗：' + String(err.message || err).replace(/[<>&]/g, '') + '。請回帳本再試一次。');
  }
}

function thGet(path) {
  const P = thProps();
  let tk = P.getProperty('THREADS_TOKEN');
  if (!tk) throw new Error('threads_not_connected');
  const age = Date.now() - (+P.getProperty('THREADS_TOKEN_AT') || 0);
  if (age > 7 * 86400000) {
    const r = JSON.parse(UrlFetchApp.fetch('https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=' + encodeURIComponent(tk), { muteHttpExceptions: true }).getContentText());
    if (r.access_token) { tk = r.access_token; P.setProperty('THREADS_TOKEN', tk); P.setProperty('THREADS_TOKEN_AT', String(Date.now())); }
  }
  const url = path.indexOf('http') === 0 ? path : TH_API + path + (path.indexOf('?') < 0 ? '?' : '&') + 'access_token=' + encodeURIComponent(tk);
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true }), j = JSON.parse(res.getContentText() || '{}');
  if (j.error) {
    if (j.error.code === 190) throw new Error('threads_not_connected');
    throw new Error(j.error.message || 'Threads 讀取失敗');
  }
  return j;
}

function thShortcode(u) {
  u = String(u || '').trim();
  let m = u.match(/threads\.(?:net|com)\/@[^\/]+\/post\/([A-Za-z0-9_-]+)/);
  if (m) return m[1];
  if (/threads\.(?:net|com)\/share\//.test(u) || /threads\.(?:net|com)\/t\//.test(u)) {
    let cur = u;
    for (let i = 0; i < 4; i++) {
      const r = UrlFetchApp.fetch(cur, { followRedirects: false, muteHttpExceptions: true });
      const h = r.getHeaders(), loc = h.Location || h.location;
      if (!loc) { const b = r.getContentText().match(/\/@[^\/"']+\/post\/([A-Za-z0-9_-]+)/); return b ? b[1] : ''; }
      m = String(loc).match(/\/post\/([A-Za-z0-9_-]+)/);
      if (m) return m[1];
      cur = /^https?:/.test(loc) ? loc : 'https://www.threads.com' + loc;
    }
  }
  return '';
}

function threadsReplies(u, gid) {
  try {
    const sc = thShortcode(u);
    if (!sc) return { error: 'threads_bad_link' };
    const me = thGet('/me?fields=id,username');
    let post = null, next = '/me/threads?fields=id,shortcode,permalink,text,timestamp&limit=100', pages = 0;
    while (next && !post && pages < 6) {
      const j = thGet(next);
      (j.data || []).forEach(function (x) { if (!post && (x.shortcode === sc || String(x.permalink || '').indexOf('/post/' + sc) >= 0)) post = x; });
      next = j.paging && j.paging.next; pages++;
    }
    if (!post) return { error: 'threads_not_found' };
    if (gid) thWatch(gid, post.id);
    const replies = [];
    next = '/' + post.id + '/replies?fields=id,username,text,timestamp,permalink,hide_status&reverse=false&limit=100'; pages = 0;
    while (next && pages < 20) {
      const j = thGet(next);
      (j.data || []).forEach(function (x) {
        if (!x.text || x.username === me.username) return;
        replies.push({ id: x.id, user: x.username || '', text: x.text, time: x.timestamp || '', hidden: !!(x.hide_status && x.hide_status !== 'NOT_HUSHED' && x.hide_status !== 'UNHUSHED') });
      });
      next = j.paging && j.paging.next; pages++;
    }
    if (gid) { try { thProps().setProperty('THREADS_SEEN_' + String(gid).replace(/[^\w-]/g, '').slice(0, 40), JSON.stringify({ at: Date.now(), ids: replies.map(function (r) { return r.id; }).slice(-400) })); } catch (e) {} }
    return { post: { id: post.id, url: post.permalink || '', text: String(post.text || '').slice(0, 80), time: post.timestamp || '' }, owner: me.username, replies: replies };
  } catch (err) {
    const m = String(err.message || err);
    return { error: m === 'threads_not_connected' ? m : 'threads_failed', detail: m.slice(0, 200) };
  }
}

/* 帳本自動幫進行中的團找對應的開團貼文：回傳你自己最近 100 篇貼文的網址、時間和前 500 字（不含任何留言）。 */
function threadsPosts() {
  try {
    const posts = [];
    let next = '/me/threads?fields=id,shortcode,permalink,text,timestamp&limit=100', pages = 0;
    while (next && pages < 1) {
      const j = thGet(next);
      (j.data || []).forEach(function (x) { if (x.permalink) posts.push({ id: x.id, url: x.permalink, text: String(x.text || '').slice(0, 500), time: x.timestamp || '' }); });
      next = j.paging && j.paging.next; pages++;
    }
    return { posts: posts };
  } catch (err) {
    const m = String(err.message || err);
    return { error: m === 'threads_not_connected' ? m : 'threads_failed', detail: m.slice(0, 200) };
  }
}

/* ───────── Threads 背景定時讀留言 ─────────
 * 帳本讀過某一團的貼文後，這篇貼文就會被記下來（THREADS_WATCH），
 * 定時觸發器 threadsPoll 每 15 分鐘讀一次這些貼文的留言，只記下留言編號，讓帳本知道有幾則新留言。
 * 留言內容等你打開「從 Threads 帶入」才會讀，仍由你勾選才加進團。
 * 觸發器第一次讀留言時會自動建立；也可以在編輯器選 setupThreadsTrigger 按執行。
 */
const TH_KEEP_DAYS = 45;
function thWatchList() { try { return JSON.parse(thProps().getProperty('THREADS_WATCH') || '{}'); } catch (e) { return {}; } }
function thWatch(gid, mediaId) {
  gid = String(gid).replace(/[^\w-]/g, '').slice(0, 40);
  if (!gid) return;
  const W = thWatchList();
  W[gid] = { id: mediaId, at: Date.now() };
  thProps().setProperty('THREADS_WATCH', JSON.stringify(W));
  try { setupThreadsTrigger(); } catch (e) {}
}
function setupThreadsTrigger() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'threadsPoll'; });
  if (!has) ScriptApp.newTrigger('threadsPoll').timeBased().everyMinutes(15).create();
}
function threadsPoll() {
  const P = thProps(), W = thWatchList(), now = Date.now();
  let owner = '';
  try { owner = thGet('/me?fields=username').username; } catch (e) { return; }
  Object.keys(W).forEach(function (gid) {
    if (now - (W[gid].at || 0) > TH_KEEP_DAYS * 86400000) { delete W[gid]; P.deleteProperty('THREADS_SEEN_' + gid); return; }
    try {
      const ids = [];
      let next = '/' + W[gid].id + '/replies?fields=id,username&reverse=false&limit=100', pages = 0;
      while (next && pages < 10) {
        const j = thGet(next);
        (j.data || []).forEach(function (x) { if (x.username !== owner) ids.push(x.id); });
        next = j.paging && j.paging.next; pages++;
      }
      P.setProperty('THREADS_SEEN_' + gid, JSON.stringify({ at: now, ids: ids.slice(-400) }));
    } catch (e) {}
  });
  P.setProperty('THREADS_WATCH', JSON.stringify(W));
}
function threadsStatus(gids) {
  const P = thProps(), W = thWatchList(), keep = String(gids || '').split(',').filter(Boolean), res = {};
  let changed = false;
  Object.keys(W).forEach(function (gid) {
    if (keep.length && keep.indexOf(gid) < 0) { delete W[gid]; P.deleteProperty('THREADS_SEEN_' + gid); changed = true; return; }
    try { const v = JSON.parse(P.getProperty('THREADS_SEEN_' + gid) || 'null'); if (v) res[gid] = v; } catch (e) {}
  });
  if (changed) P.setProperty('THREADS_WATCH', JSON.stringify(W));
  const trig = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'threadsPoll'; });
  return { status: res, trigger: trig };
}
