"""每天抓臺灣銀行牌告匯率，寫成 fx.json 給帳本讀。
用「即期賣出」；沒有即期報價的幣別（例如韓元）改用「現金賣出」。抓不到或格式不對就不寫檔，保留前一天的。"""
import csv, io, json, sys, urllib.request, datetime

URL = 'https://rate.bot.com.tw/xrt/flcsv/0/day'
WANT = ['JPY', 'KRW', 'USD', 'CNY', 'HKD', 'THB', 'EUR', 'GBP']

req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0'})
raw = urllib.request.urlopen(req, timeout=30).read().decode('utf-8-sig')
rows = list(csv.reader(io.StringIO(raw)))
head = [h.strip() for h in rows[0]]
# 標題列：幣別,匯率,現金,即期,遠期…,匯率,現金,即期,遠期…（前半是本行買入，後半是本行賣出）
sell = [i for i, h in enumerate(head) if h == '匯率'][1]
cash_i = head.index('現金', sell)
spot_i = head.index('即期', sell)

def val(r, i):
    try:
        v = float(r[i])
        return v if v > 0 else None
    except (ValueError, IndexError):
        return None

fx, used_cash = {}, []
for r in rows[1:]:
    if not r:
        continue
    code = r[0].strip()[:3]
    if code not in WANT:
        continue
    v = val(r, spot_i)
    if v is None:
        v = val(r, cash_i)
        if v is not None:
            used_cash.append(code)
    if v is not None:
        fx[code] = v

if 'JPY' not in fx or not (0.1 < fx['JPY'] < 0.4):
    sys.exit('日幣匯率不合理或沒抓到，不更新：%r' % fx.get('JPY'))

now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
note = '臺灣銀行即期賣出' + ('（' + '、'.join({'KRW': '韓元'}.get(c, c) for c in used_cash) + '為現金賣出）' if used_cash else '')
out = {'day': now.strftime('%Y-%m-%d'), 'at': now.strftime('%Y/%m/%d %H:%M ') + note, 'fx': fx}
with open('fx.json', 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print(out)
