# 代購帳本（可同步版）設定說明

這包檔案是把你的代購帳本做成「獨立網頁／可加到手機主畫面」的版本，資料存在你自己的 Firebase 雲端資料庫，手機、平板、電腦登入同一個帳號就會自動同步，沒網路也能先記，連線後自動補上。

全部設定大約 20～30 分鐘，只需要做一次。

---

## 一、建立 Firebase 專案（免費）

1. 到 https://console.firebase.google.com ，用 Google 帳號登入，按「建立專案」，名字隨意（例如 daigou）。Google Analytics 可以關掉。
2. 左邊選單 **建構 → Authentication → 開始使用 → 登入方式**，啟用 **Google**（要用「用 Google 登入」按鈕時）和／或 **電子郵件／密碼**，儲存。
   Google 登入需要再做一步：Authentication → **設定 → 授權網域 → 新增網域**，加入你放網頁的網域（例如 `你的帳號.github.io` 或 `xxx.pages.dev`）。
3. 左邊選單 **建構 → Firestore Database → 建立資料庫**
   - 位置選 `asia-east1`（台灣）
   - 模式選「正式版模式」
4. 建好後進入 Firestore 的 **規則** 分頁，把裡面的內容全部換成本資料夾的 `firestore.rules` 內容，按「發布」。這一步很重要，它讓每個帳號只能讀寫自己的資料。
5. 左上角齒輪 → **專案設定 → 一般 → 你的應用程式 → 按 `</>`（網頁）** → 取個名字註冊（不用勾 Hosting）→ 會看到一段 `firebaseConfig`。
6. 打開本資料夾的 `firebase-config.js`，把那段裡的六個值貼進去（apiKey、authDomain、projectId、storageBucket、messagingSenderId、appId），存檔。
   這些值不是密碼，公開沒關係，真正的保護是第 4 步的規則。

## 二、放到網路上

任選一個，全部檔案放在最外層就好（`index.html` 要在最外層）。

**GitHub Pages**
1. 在 GitHub 新增 repository（Public），把本資料夾所有檔案上傳。
2. Settings → Pages → Source 選 `Deploy from a branch`、Branch 選 `main`、資料夾選 `/ (root)` → Save。
3. 1～3 分鐘後，用 `https://你的帳號.github.io/repo名稱/` 開啟。

**Cloudflare Pages（更簡單）**
1. 到 Cloudflare 的 Workers & Pages → 建立 → Pages → 上傳資產（Direct Upload）。
2. 把整個資料夾拖進去，部署後會得到一個網址。

> 必須用 https 網址開啟，直接雙擊 index.html 不會同步。

## 三、第一次使用

1. 開啟網址，會出現登入視窗。按「用 Google 登入」選你的 Google 帳號；或用 Email 和密碼，按「第一次使用？建立帳號」。
   注意：Google 登入和 Email 登入算不同的帳號，資料是分開的，請固定用同一種方式登入每個裝置。
2. 之後每個裝置用同一組 Email／密碼登入即可。右上角的狀態燈顯示「已同步雲端」就代表連上了。

## 四、備份與還原

- **設定 → 備份 → 複製完整備份**：把團、客人、設定和運費紀錄複製成一段文字，貼到記事本或雲端硬碟保存。
- 換新帳號或資料出錯時，到 **設定 → 備份** 把那段文字貼進還原框，按「還原」。

## 五、加到手機主畫面

- **iPhone**：用 Safari 開啟網址 → 分享 → 加入主畫面。
- **Android**：用 Chrome 開啟 → 右上角 ⋮ → 安裝應用程式（或加到主畫面）。

---

## 給客人看的公開進度頁

開團列表的「公開」欄和單團頁右上角都可以切換公開或不公開，預設每團都是不公開。打開後，客人可以在公開頁看到這團的進度、截止時間、品項團價和每一車剩下的名額。

公開頁只放這些資料：團名、作品、進度和日期、截止時間、官方預計出貨、預計抵台、品項名稱和團價、每車每個品項用了幾個和上限。客人名字、每個人買多少、付款、成本、官網訂單或追蹤編號、轉運地址都不會放上去。

第一次使用前，要先到 Firebase 的 Firestore「規則」分頁，把內容換成本資料夾最新的 `firestore.rules`，按「發布」。沒做這一步，按「公開」會出現「公開頁還沒開好」。

公開頁網址是 `view.html?u=你的帳號代碼`，在開團列表右上角或單團頁按「複製公開頁連結」就能拿到。所有公開中的團都在同一個連結裡，關掉公開會馬上從公開頁拿掉。公開頁的名額會在你每次修改那一團時更新。

## 其他自動功能

- **官網信件和賣貨便訂單**：`gas/Code.gs` 是放在 Google Apps Script 的小程式，只讀指定寄件人的信，回傳訂單編號、品項、金額、物流單號和狀態，不含姓名、地址、電話。密鑰放在 Apps Script 的「指令碼屬性」裡的 `TOKEN`，不寫在程式碼裡。網址和密鑰填在帳本的 **設定 → 信件追蹤**，可以加好幾個信箱，每個信箱各自部署一份腳本。
- **自動部署信件腳本**（可不用）：`.github/workflows/deploy-gas.yml` 會在 `gas/` 有改動時用 clasp 推到 Apps Script。要用的話，在 GitHub 的 Secrets 放 `CLASPRC_JSON`（第二個信箱放 `CLASPRC_JSON_2`），Variables 放 `SCRIPT_ID`／`SCRIPT_ID_2`。沒設定就會略過，改用手動貼上。
- **每日匯率**：`.github/workflows/fx.yml` 每天抓一次匯率存成 `fx.json`，帳本開啟時自動帶入。已經開的團用開團當時記下的匯率，不會跟著變。

## 注意事項

- **「貼截圖讀喊單」在這個版本不能用**，那個功能要靠 Claude 頁面提供。這版會自動隱藏截圖按鈕，貼文字喊單照常可用。
- 忘記密碼：登入畫面沒有找回功能，請到 Firebase Console → Authentication → 使用者，找到帳號後可以重設。
- 費用：Firebase 的免費方案（Spark）對單人記帳的用量綽綽有餘。
- 想讓幫手一起用：請對方各自建立帳號是看不到你的資料的（資料依帳號分開）。要共用同一份帳本，直接共用同一組 Email／密碼，或之後再請我加共享權限。
- 更新程式：網頁直接放在這個 GitHub repository，`main` 有新版本後 1～3 分鐘網址就會換成新版，`firebase-config.js` 不用動。
