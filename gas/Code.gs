/**
 * 代購帳本：Gmail 官網信件整理
 * 只會「讀」你指定寄件人的信，不會寄信、不會刪信、不會改信。
 * 回傳的資料只有訂單編號、商品、金額、物流單號等，不含姓名、地址、電話。
 */

// ★ 1. 密鑰不寫在程式碼裡：到 Apps Script「專案設定 → 指令碼屬性」新增 TOKEN，值填帳本「設定 → 信件追蹤」裡的密鑰
const TOKEN = PropertiesService.getScriptProperties().getProperty('TOKEN') || '';

// ★ 2. 要追蹤的官網寄件地址，之後有新的官網就加在這裡
const SENDERS = ['support@chiikawamarket.jp'];

// ★ 3. 賣貨便的通知信（訂單成立、取消、取貨），用來回寫買家有沒有下單
const MYSHIP_SENDERS = ['no-reply@sp88.com'];

const MAX_THREADS = 200;

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!TOKEN || TOKEN.indexOf('請改成') === 0 || p.k !== TOKEN) return out({ error: 'unauthorized' });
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
  if (/発送についてのご案内|発送完了|出荷完了|発送のお知らせ|出荷のお知らせ|発送しました|商品を発送/.test(subject)) type = 'shipped';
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
    || pick(/ご注文番号\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9\-]+)/);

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
    shipping: money('送料'),
    total: money('合計'),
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
    : /完成取貨|已取貨|完成取件/.test(subject) ? 'picked' : /未取|退回|退貨/.test(subject) ? 'unpicked' : '';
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