# 房東專用 Google Sheets 同步

本機模式可獨立使用。雲端模式透過 Google OAuth 呼叫 Apps Script API 執行檔，僅允許部署者本人操作。舊的公開網頁應用程式網址已停止使用，請維持封存狀態。

## 升級前先備份

- 從有編輯過的各台裝置分別匯出 JSON，另在 Drive 複製原試算表。請將副本保存在受保護的位置。
- 先以新的測試試算表和假資料驗收。新舊版本不要同時開啟或交替編輯。
- 保留原本的六張工作表。每張表只使用 A 欄，首列為 `data`，第二列開始每列一筆 JSON。請勿插入空白列或公式。有舊版缺欄、重複編號或孤立關聯時，先在副本核對修正。
- 個資、試算表、備份、OAuth 用戶端密鑰與實際部署資訊均不得提交到儲存庫。請使用獨立且受信任的網站來源，同一來源下的其他網站路徑也可使用瀏覽器儲存空間。

## 設定擁有者帳號

1. 建立或選用自己的標準 Google Cloud 專案，啟用 Google Apps Script API 與 Google Sheets API。在 [Apps Script 使用者設定](https://script.google.com/home/usersettings) 確認已允許 Apps Script API 存取。
2. 在同一個 Cloud 專案設定 OAuth 同意畫面與網頁應用程式用戶端。測試階段只新增自己的 Google 帳號作為測試使用者。授權的 JavaScript 來源請填實際來源，例如本機開發的 `http://localhost:5173`，不含路徑。僅需用戶端 ID，請勿把密鑰放進前端。
3. 在 Apps Script 建立專案，從「專案設定」把 Google Cloud 專案編號改為上一步的標準專案編號。顯示資訊清單檔，執行 `npm run build:shared`，在專案內使用產生的 `dist-ssr/owner/Code.gs` 和本目錄的 `appsscript.json`。原始碼 `Code.gs` 需與驗證及操作紀錄模組一併建置。資訊清單啟用 Sheets v4 進階服務，限定 API 執行檔存取權為 `MYSELF`。
4. 在「專案設定」的指令碼屬性新增 `OWNER_EMAIL` 和 `SPREADSHEET_ID`。前者填擁有者主要 Google 電子郵件地址，後者填試算表網址中 `/d/` 與 `/edit` 之間的 ID。試算表與指令碼專案皆應限制為本人存取。
5. 對新試算表可在編輯器執行一次 `initializeSheets_` 並完成授權。它會建立缺少的工作表並補上空白的表頭。六張表名稱為 `tenants`、`properties`、`contracts`、`repairRequests`、`individualAssets`、`potentialTenants`。
6. 在「部署 → 新增部署作業」選「API 執行檔」，確認只有本人可存取。記下該部署 ID。舊版網頁應用程式 ID、指令碼 ID 與試算表 ID 都不能替代它。
7. 在網站「系統設定」輸入 OAuth 用戶端 ID 和 API 執行檔部署 ID，按「載入 Google 登入服務」和「登入並比對 Google Sheets」。授權範圍包括 Google 試算表讀寫及辨識帳號的電子郵件地址。存取權杖只存在目前頁面的記憶體，重新載入或授權過期後請重新登入。

## 第一次連線與衝突處理

- 兩邊相同時會啟用同步。資料不同時會先暫停，列出每張表筆數。即使筆數相同也可能內容不同，請先各自匯出比較。兩邊都有獨有紀錄時，請在離線副本整合後再還原。
- 「保留本機並上傳」會用本機完整替換六張表。覆蓋既有資料前會觸發下載雲端副本。請先確認自行備份成功，瀏覽器可能攔截下載。
- 「保留雲端並下載」會替換本機資料，含待同步變更。系統會保留最近一次還原前快照。全空白資料不能在比對畫面覆蓋非空白的另一側。
- 連線期間每次編輯先存本機，停止編輯約 0.8 秒後同步。後端在鎖內核對版本，驗證所有列後以單次批次更新寫入，再回讀比對。其他裝置先寫入時會停止覆蓋。鎖無法阻止手動編輯試算表，請避免同時直接修改。
- 若同步失敗，先匯出本機副本。網路恢復後按「重試同步」。版本衝突時按「重新比對」。失去授權時重新登入。移除連線設定會保留本機資料。

## 驗收

1. 空白試算表與非空白本機首次連接，確認原紀錄仍在，下載空白表的選項不可用。
2. 上傳假資料後重新登入，比對六張表及收款明細。用另一裝置先修改，確認舊版本被拒絕。
3. 測試未登入與其他帳號，兩者都不得讀取或寫入。請勿透過放寬部署權限排除錯誤。
4. 模擬離線編輯後重新整理，確認本機變更及待同步提示仍在。

參考 [Google API 執行檔設定](https://developers.google.com/apps-script/api/how-tos/execute)、[執行端點與部署 ID](https://developers.google.com/apps-script/api/reference/rest/v1/scripts/run) 及 [Sheets 批次更新](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate)。

## 擁有者電子郵件提醒

此功能預設關閉，僅適用於已同步至 Google Sheets 的資料。通知只列筆數，無姓名、地址及金額。本機備份時間不會傳到雲端。試算表同步中斷時提醒可能過時。

1. 執行 `npm run build:reminders`。在獨立的私人 Apps Script 專案使用產生的 `dist-ssr/OwnerReminders.gs`，時區選 Asia/Taipei。這個專案不需要對外部署，也無須在原同步專案加入寄信權限。
2. 設定指令碼屬性 `SPREADSHEET_ID` 和 `OWNER_EMAIL`，只授權自己的帳號。先使用測試試算表，手動執行 `ownerDigest` 檢查讀取權限。此函式不會寄信。
3. 決定啟用時，由擁有者設定每日執行 `sendOwnerDigest` 的時間觸發條件，並將 `ENABLE_OWNER_EMAIL` 設成 `true`。只有觸發器執行身分符合擁有者、有待辦且同日未寄出時，才寄給執行帳號本人。刪除該設定或觸發器即可停用。
4. 租約剩 90、60 或 30 天，保固剩 30 或 7 天，租金 3 天內到期、逾期、押金未退、報修滿 7 天、物件所設稅款 30 天內到期或逾期且當年尚未登錄，以及帳務待核對時會彙整提醒。

參考 [Google 安裝型觸發條件](https://developers.google.com/apps-script/guides/triggers/installable) 和 [MailApp](https://developers.google.com/apps-script/reference/mail/mail-app)。
