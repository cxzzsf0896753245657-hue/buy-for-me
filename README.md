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

## 四、把現有資料搬過來

1. 開啟 claude.ai 上原本的代購帳本 → **設定 → 備份 → 複製完整備份**，貼到記事本暫存。
2. 開啟新網址並登入 → **設定 → 備份**，把剛才的內容貼進還原的輸入框，按「還原」。
3. 確認團、客人、設定都在之後，原本 claude.ai 那邊就不要再記帳了（兩邊是兩份獨立的資料，不會互通）。

## 五、加到手機主畫面

- **iPhone**：用 Safari 開啟網址 → 分享 → 加入主畫面。
- **Android**：用 Chrome 開啟 → 右上角 ⋮ → 安裝應用程式（或加到主畫面）。

---

## 注意事項

- **「貼截圖讀喊單」在這個版本不能用**，那個功能要靠 Claude 頁面提供。這版會自動隱藏截圖按鈕，貼文字喊單照常可用。
- 忘記密碼：登入畫面沒有找回功能，請到 Firebase Console → Authentication → 使用者，找到帳號後可以重設。
- 費用：Firebase 的免費方案（Spark）對單人記帳的用量綽綽有餘。
- 想讓幫手一起用：請對方各自建立帳號是看不到你的資料的（資料依帳號分開）。要共用同一份帳本，直接共用同一組 Email／密碼，或之後再請我加共享權限。
- 更新程式：之後我改了功能，會給你新的 `index.html`，覆蓋掉網路上的舊檔即可，`firebase-config.js` 不用動。
