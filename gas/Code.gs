/**
 * 代購帳本：Gmail 官網信件整理
 * 只會「讀」你指定寄件人的信，不會寄信、不會刪信、不會改信。
 * 回傳的資料只有訂單編號、商品、金額、物流單號等，不含姓名、地址、電話。
 */

// ★ 1. 密鑰不寫在程式碼裡：到 Apps Script「專案設定 → 指令碼屬性」新增 TOKEN，值填帳本「設定 → 信件追蹤」裡的密鑰
const TOKEN = PropertiesService.getScriptProperties().getProperty('TOKEN') || '';

// ★ 2. 要追蹤的官網寄件地址，之後有新的官網就加在這裡
const SENDERS = ['support@chiikawamarket.jp', 'chiikawa_pocket_goodsstore_support@applibot.co.jp', 'order@chiikawamogumogu.shop']; // ちいかわマーケット、ちいかわぽけっとグッズストア、ちいかわもぐもぐ本舗

// ★ 3. 賣貨便的通知信（訂單成立、取消、取貨），用來回寫買家有沒有下單
const MYSHIP_SENDERS = ['no-reply@sp88.com'];

const MAX_THREADS = 200;

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.code && p.state) return threadsCallback(p);
  if (!TOKEN || TOKEN.indexOf('請改成') === 0 || p.k !== TOKEN) return out({ error: 'unauthorized' });
  if (p.a === 'thauth') return out(threadsAuthUrl());
  if (p.a === 'threads') return out(threadsReplies(p.u || '', p.g || ''));
  if (p.a === 'thstatus') return out(threadsStatus(p.g || ''));
  if (p.a === 'thposts') return out(threadsPosts());
  const days = Math.min(Math.max(parseInt(p.days, 10) || 90, 1), 365);
  const q = '(' + SENDERS.map(function (s) { return 'from:' + s; }).join(' OR ') + ') newer_than:' + days + 'd';
  const mails = [], unknown = [];
  let read = 0;
  GmailApp.search(q, 0, MAX_THREADS).forEach(function (th) {
    th.getMessages().forEach(function (m) {
      read++;
      const r = parseBody(m.getSubject(), m.getPlainBody(), m.getDate(), function () { return m.getBody(); });
      if (r) { r.id = m.getId(); mails.push(r); }
      else unknown.push({ date: m.getDate().toISOString().slice(0, 10), subject: m.getSubject() });
    });
  });
  const myship = [];
  const q2 = '(' + MYSHIP_SENDERS.map(function (s) { return 'from:' + s; }).join(' OR ') + ') subject:賣貨便 newer_than:' + days + 'd';
  GmailApp.search(q2, 0, MAX_THREADS).forEach(function (th) {
    th.getMessages().forEach(function (m) {
      const r = parseMyship(m.getSubject(), m.getPlainBody(), m.getDate(), m.getBody());
      if (r) { r.id = m.getId(); myship.push(r); }
    });
  });
  return out({ updated: new Date().toISOString(), read: read, mails: mails, unknown: unknown.slice(0, 30), myship: myship });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 把 HTML 信件轉成一行一行的純文字（純文字版讀不到商品時的備用） */
function stripHtml(html) {
  return String(html || '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(br|\/p|\/div|\/tr|\/td|\/th|\/h\d|\/li)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&yen;|&#165;/g, '¥').replace(/&times;|&#215;/g, '×')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n\s*\n+/g, '\n');
}

function cleanName(raw) {
  raw = String(raw || '').trim();
  return raw.replace(/【[^】]*】/g, '').replace(/\s+/g, ' ').trim() || raw;
}

/** 從信件文字裡抓商品。支援兩種格式：
 *  (1) 純文字版「商品コード ... / 商品名 ... / 販売単価 ... / 個数 ...」
 *  (2) 新版「商品名 × 數量」下一行「¥單價」 */
function extractItems(body) {
  var lines = body.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  var items = [], cur = null, m, i;
  lines.forEach(function (l) {
    if ((m = l.match(/^商品コード\s*[.．…・]+\s*(.+)$/))) {
      cur = { code: m[1].trim(), name: '', price: null, qty: 1 };
      items.push(cur);
    } else if (cur && (m = l.match(/^商品名\s*[.．…・]+\s*(.+)$/))) {
      cur.name = cleanName(m[1]);
    } else if (cur && (m = l.match(/^販売単価\s*[.．…・]+\s*([\d,]+)円/))) {
      cur.price = parseInt(m[1].replace(/,/g, ''), 10);
    } else if (cur && (m = l.match(/^個数\s*[.．…・]+\s*(\d+)/))) {
      cur.qty = parseInt(m[1], 10);
    }
  });
  if (items.length) return items;
  for (i = 0; i < lines.length; i++) {
    m = lines[i].match(/^(.{6,}?)[\s\u3000]*[×xX✕][\s\u3000]*(\d+)(?:[\s\u3000]*[¥￥][\s\u3000]*([\d,]+))?$/);
    if (!m) continue;
    var price = m[3] ? parseInt(m[3].replace(/,/g, ''), 10) : null;
    if (price === null && lines[i + 1]) {
      var pm = lines[i + 1].match(/^[¥￥][\s\u3000]*([\d,]+)/);
      if (pm) price = parseInt(pm[1].replace(/,/g, ''), 10);
    }
    items.push({ code: '', name: cleanName(m[1]), price: price, qty: parseInt(m[2], 10) });
  }
  return items;
}

/** 解析一封信；不是訂單相關的信回傳 null。html 是 HTML 版本（可省略） */
function parseBody(subject, body, date, html) {
  subject = String(subject || '');
  body = String(body || '').replace(/\r/g, '');
  var type = 'other';
  if (/発送についてのご案内|発送完了|出荷完了|発送のお知らせ|出荷のお知らせ|発送しました|商品を発送|発送されました|発送について|配送について|配送情報/.test(subject)) type = 'shipped'; // 後面幾個是 Shopify 系（もぐもぐ本舗）常見的出貨信標題
  else if (/ご注文内容の確認|ご注文ありがとうございます|ご注文確認|注文確認/.test(subject)) type = 'ordered';
  else if (/キャンセル/.test(subject)) type = 'cancel';
  else if (/遅延|遅れ|予定日.*変更|発送.*変更/.test(subject)) type = 'delay';
  if (type === 'other' && /注文/.test(subject) && /[A-Z]{3,}-\d{5,}/.test(subject + body)) type = 'ordered';
  if (type === 'other') return null;

  var items = extractItems(body);
  var text = body;
  if (!items.length && typeof html === 'function') html = html(); // 只有純文字找不到品項時才讀 HTML 版本
  if (!items.length && html) {
    var t2 = stripHtml(html), it2 = extractItems(t2);
    if (it2.length || body.length < 80) { items = it2; text = t2; }
  }
  var pick = function (re) { var m = text.match(re) || body.match(re); return m ? m[1] : ''; };
  var no = (subject.match(/[A-Z]{3,}-\d{5,}/) || [])[0]
    || pick(/受注(?:番号|コード)\]?\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9\-]+)/)
    || pick(/ご注文番号\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9\-]+)/)
    || (subject.match(/注文番号\s*[:：]\s*#?([A-Za-z0-9\-]+)/) || [])[1] // ぽけっと：「（注文番号: 80805）」、もぐもぐ本舗：「注文番号：#155537」
    || pick(/注文番号\s*[:：]\s*#?([A-Za-z0-9][A-Za-z0-9\-]+)/)
    || pick(/注文\s*#(\d{4,})/);

  var num = function (s) { return s ? parseInt(String(s).replace(/,/g, ''), 10) : null; };
  var od = text.match(/\[(?:注文日時|日時)\]\s*(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2}:\d{2})?/);
  var orderDate = od ? od[1] + '-' + ('0' + od[2]).slice(-2) + '-' + ('0' + od[3]).slice(-2) + (od[4] ? 'T' + od[4] : '') : '';
  var tracking = pick(/送り状番号\s*[:：]\s*([0-9\-]+)/) || pick(/(?:追跡番号|お問い合わせ番号)\s*[:：]?\s*([0-9\-]{8,})/);
  var trackUrl = (text.match(/https?:\/\/[^\s<>"]*(?:kuronekoyamato|sagawa-exp|japanpost)[^\s<>"]*/) || [])[0] || '';
  var br = text.match(/【([^】]*(?:発送|入荷)[^】]*)】/);
  var eta = br ? br[1].split('、')[0] : '';
  var money = function (label) {
    return num(pick(new RegExp(label + '\\s*[:：]?\\s*[¥￥]?\\s*([\\d,]+)\\s*円?')));
  };

  return {
    type: type,
    date: (date instanceof Date ? date : new Date(date)).toISOString(),
    subject: subject,
    orderNo: no,
    orderDate: orderDate,
    items: items,
    subtotal: money('小計'),
    shipping: money('送料') ?? money('配送'),
    total: num(pick(/(?:^|\n)[\s\[【■]*(?:ご請求)?合計(?:金額)?[\]】]?\s*[:：]?\s*[¥￥]?\s*([\d,]+)\s*円?/)) ?? money('合計'), // 只認行首的「合計」，避免抓到「税金合計」
    carrier: pick(/配送会社\s*(\S+)/),
    tracking: tracking,
    trackUrl: trackUrl,
    eta: eta
  };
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

/** 列出官網最近寄來的每一封信的日期和標題，用來檢查有哪些標題沒被認出來 */
function listSubjects() {
  var q = '(' + SENDERS.map(function (s) { return 'from:' + s; }).join(' OR ') + ') newer_than:180d';
  GmailApp.search(q, 0, 100).forEach(function (th) {
    th.getMessages().forEach(function (m) {
      var ok = parseBody(m.getSubject(), m.getPlainBody(), m.getDate(), m.getBody());
      Logger.log(m.getDate().toISOString().slice(0, 10) + '  ' + (ok ? '[' + ok.type + '] ' : '[略過] ') + m.getSubject());
    });
  });
}

/** 在 Apps Script 編輯器裡選這個函式按「執行」，可以在「執行記錄」看到解析結果，確認有抓到信 */
function testRun() {
  var r = JSON.parse(doGet({ parameter: { k: TOKEN, days: '30' } }).getContent());
  Logger.log(r.error ? r.error : ('共 ' + r.mails.length + ' 封\n' + JSON.stringify(r.mails.slice(0, 3), null, 1)));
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
