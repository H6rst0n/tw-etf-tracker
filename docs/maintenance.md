# 維護手冊

## 專案結構

| 目錄              | 用途                                                   |
| ----------------- | ------------------------------------------------------ |
| src/domain        | 日期、交易成本、股利資格、分割、區間損益與 XIRR        |
| src/market        | 公開行情轉換、已核對的分割公告、FinMind 查詢及快取更新 |
| src/storage       | 本機 IndexedDB、交易驗證、版本比對、備份和匯入         |
| src/features      | 繁體中文介面、表單、走勢圖、明細及績效                 |
| src/sync          | 選用的個人 Drive 同步，公開本機版未啟用                |
| scripts           | 盤後行情更新、站點檔案及內容檢查                       |
| tests、e2e        | 會計邏輯、來源防護、匯入與瀏覽器驗收                   |
| .github/workflows | GitHub Pages 發布與盤後更新                            |

## GitHub Pages

1. 公開儲存庫的 Settings → Pages → Build and deployment → Source 選 GitHub Actions。根目錄的 Vite 設定使用相對路徑，可放在專案子路徑。
2. 推送到 main 或在 Actions 選「Publish tracker and refresh quotes」→ Run workflow。建置機使用 Node.js 24 與鎖檔，執行資料檢查、測試、建置。推送或手動發布還會跑隔離瀏覽器情境。部署步驟只上傳 dist，來源檔、瀏覽器測試輸出和本機資料不會當成網頁發布。
3. 每週一至五依台北時間預排 08:43、12:43、16:43、18:17、20:17 與 21:43。前兩個時段用來因應 GitHub 可能延遲數小時的情況。以執行當下的台北時間為準，16:30 以前只允許補齊前一日或更早的盤後行情。若正式站的三個市場已齊全，後續排程會略過來源下載與發布。
4. 工作流程會讀取正式站現有的 market.json，與專案隨附快照比對，採較新的有效版本。驗證民國及西元日期、欄位、異常筆數、不同日資料混雜、重複代號和失效價格。無成交時保留該檔上次有效日期。興櫃採日均價與成交量，拒絕盤中快照。轉板期間同一代號同時出現在不同行情檔時，以較新市場為準，同日優先上市、上櫃。程式更新與手動部署可在行情來源離線時使用已驗證快照。
5. 在網站標題下方確認日期，再進入「設定與資料」查看上市／上櫃收盤及興櫃日均價分別更新至哪一天。確認僅發布預期的網站檔案。不得上傳真實交易檔、使用者備份、憑證、私人資料、FinMind 原始查詢內容或測試紀錄檔。

行情下載若連線中斷、逾時或遇到伺服器錯誤，等待兩秒後僅重試一次。無權限、流量限制或欄位異常時保留該市場前次版本。三個來源都失敗時排程不會取代目前網站。股市休市或三個市場皆無變動時也會保留舊站。

[GitHub Actions 排程](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)可能因平台負載而延遲，公開儲存庫長期無活動可能在 60 天後停用。請定期查看 Actions 最近執行結果，有停用提示時按 Enable workflow，再手動補跑。若資料日期或格式異常，先查看 Check public quotes 步驟的警告，確認來源恢復再重跑。

## 更新及復原

- 本機更新執行 npm run quotes。檔案會先寫入暫存檔，再替換 public/market.json。將正式站的網址透過 PUBLISHED_BASE 傳入可先取回目前快照。
- 修改計算或來源前先加入測試。透過 npm run verify 及 npm run test:ui 驗證。明確設定 LIVE_CHECK=1 才進行真實歷史查詢。請使用虛構持股。
- 上線失敗時目前成功版本仍在。先在 Actions 查看失敗的步驟。短暫網路異常可用 Re-run failed jobs。程式碼有誤時以 git revert 建立回復提交，審查後推送，不必改寫既有歷史。
- 如新日期的行情本身已證實有誤，先暫停排程，從前次有效行情或官方同日修訂檔重建，暫時略過讀回有誤的線上快照再手動部署。比對三個市場日期、代表性價格與異常筆數後恢復正常檢查和排程。
- 保護 main 分支和工作流程，僅讓可信任的維護者發布前端程式。同一帳號 GitHub Pages 的其他專案可能共享瀏覽器來源。建議使用只部署可信程式的獨立來源。更換網域前提醒所有使用者手動備份，因為原網站的 IndexedDB 不會跟著移轉。

## 備份與移轉

一般備份是可直接解析的 JSON。選用的加密備份只保護下載的檔案。請維持舊版讀取相容性，避免更改既有版本的參數。locked-v1 使用瀏覽器的 [Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/deriveKey)，PBKDF2-HMAC-SHA-256 迭代 600,000 次，每檔產生 16 位元組隨機鹽與 12 位元組隨機初始向量，以 [AES-256-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) 保護資料。網站不留存密碼。匯入後兩種備份均要通過格式、交易及合併檢查。帳本內容以 20 MB 為上限，加密檔的檔案上限為 28 MB。

## Google Drive 模組

**此版本以本機帳本公開，無須設定任何 Google 服務。** 記帳、行情、試算、範本和備份可獨立運作。沒有公開 Web Client ID 時，正式建置會隱藏連線入口，內容安全政策會阻擋向 Google 載入程式與連線。開發伺服器的本機預覽可用模擬服務測試，正式站不提供臨時貼上用戶端的入口。

如日後決定開放同步，需先確定可對外公開的支援信箱、服務條款、網站來源及隱私說明，再依下列步驟驗收。

1. 按 [Google Cloud 說明](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)建立網站專用專案，啟用 Google Drive API。開發者管理網站身分，每位使用者各自選擇是否授權自己的帳本。Google Workspace API [標準方案](https://developers.google.com/workspace/guides/quota-pricing)有配額限制，無需開通帳單、付費試用或 Scaled Tier。
2. 設定 Google Auth Platform 品牌、對象與支援信箱，核對 Google 使用者資料政策。先限定測試使用者。僅申請 openid 及 [drive.appdata](https://developers.google.com/workspace/drive/api/guides/appdata)。不要申請整個雲端硬碟的存取權。
3. 新增網頁應用程式 OAuth 用戶端。授權的 JavaScript 來源只含協定、主機名稱和必要連接埠，不加儲存庫路徑。使用該來源下所有站點都受信任的網域。依 [Google 正式發布規定](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance)處理網域驗證、首頁與隱私頁。若來源無法驗證，先維持本機版。
4. 在開發環境以 .env.local 指定 VITE_GOOGLE_CLIENT_ID，公開部署時使用同名 GitHub Actions Repository variable。Web Client ID 可公開，私密金鑰、API 金鑰和個人權杖都不可放在前端。必須同步更新隱私說明中功能開放狀態。
5. 在乾淨的兩台裝置用同一個獨立 Google 測試帳號驗證交易、股利、同步、斷網、跳窗被封鎖、取消與重新授權。再用另一個測試帳號確認隔離。通過後才開放一般使用者。各裝置將自己的版本寫入各自的快照，單檔同步上限 5 MB。值有衝突時保留雙方並核對，禁止無提示覆蓋。
6. 瀏覽器僅將[短效存取權杖](https://developers.google.com/identity/oauth2/web/guides/use-token-model)保留在記憶體。關閉、重整或到期後可能需要重新連線。授權失效時顯示站內提示，按「重新連線」才打開 Google 視窗。斷網時延後重試。若要關閉公開同步，先請大家下載備份，移除變數後重新發布。
