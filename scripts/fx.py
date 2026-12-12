"""每天抓匯率，寫成 fx.json 給帳本讀。
臺灣銀行網站會擋 GitHub 的自動程式，所以改用免費的 open.er-api.com（每天更新一次的市場匯率）。
抓不到或數字不合理就不寫檔，保留前一天的。"""
import json, sys, urllib.request, datetime

URL = 'https://open.er-api.com/v6/latest/TWD'
WANT = ['JPY', 'KRW', 'USD', 'CNY', 'HKD', 'THB', 'EUR', 'GBP']

req = urllib.request.Request(URL, headers={'User-Agent': 'buy-for-me-fx'})
j = json.loads(urllib.request.urlopen(req, timeout=30).read().decode('utf-8'))
if j.get('result') != 'success':
    sys.exit('匯率服務回傳失敗：%r' % j.get('error-type'))
rates = j.get('rates') or {}
fx = {}
for c in WANT:
    v = rates.get(c)
    if v:
        fx[c] = round(1 / v, 6)  # 換成「1 外幣 = 多少台幣」
if 'JPY' not in fx or not (0.1 < fx['JPY'] < 0.4):
    sys.exit('日幣匯率不合理或沒抓到，不更新：%r' % fx.get('JPY'))

now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
out = {'day': now.strftime('%Y-%m-%d'), 'at': now.strftime('%Y/%m/%d %H:%M ') + '市場匯率（open.er-api.com）', 'fx': fx}
with open('fx.json', 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print(out)
