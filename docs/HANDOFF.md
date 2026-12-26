# 專案交接（`brain-pulse`）

> 最後更新：2026-12-26｜負責窗口：`auto-rem-brain-pulse`｜狀態：`v002 · Beta`（已完成 `docs/REVIEW.md` Top 3 與關鍵 Bug 修繕並推送）

## 目標與使用情境
- **產品名稱**：60 秒專注體溫計 / Brain Pulse（排程 #11/12）
- **核心定位**：將「猩猩測試（順序短閃記憶 Chimp Test）」、「視覺反應時（ms）」與「方向抑制（Eriksen Flanker 箭頭）」壓縮為每日 1 分鐘清醒度自測，綁定習慣錨點（起床後／喝咖啡前／喝咖啡後／自由），並提供 14/30 天趨勢折線圖、個人最佳紀錄與單項獨立練習（強化猩猩連刷）。
- **裝置策略**：全裝置支援，手機單手直握優先（≥ 44px 觸控區、猩猩測試 4×5 網格、`pointerdown` 低延遲計時）；桌面支援鍵盤 `Space` / `Enter` / `←` `→` / `A` `D` / `Esc` / `?` / `Ctrl+S`。

## 使用者已確認的偏好、專案例外及原因
- 使用者明確授權直接開工、完整自動化驗收、本機 Git 提交、建倉推送並啟用 GitHub Pages（`v001 · Beta`）、投遞公開目錄佇列、收尾並 archive。
- **R053 分享鍵歸類**：成果／互動／自測型工具 → 放置於首頁趨勢卡右上角與結算畫面主按鈕。
- **Beta 標記**：`version.js` 維持 `const RELEASE = 'v002';`，頁首純文字顯示 `v002 · Beta by TaiOne`。
- **v002 修繕摘要（依 `docs/REVIEW.md`）**：
  1. **換關 1.2 秒防誤觸緩衝＋不跳秒計時**：`enterDailyPhase()` 進入 Reaction / Flanker 前加入 1.2s 鎖定緩衝（`state-prep` / `flanker.locked`）防止大拇指慣性搶跑；每日計時器改顯示本關剩餘秒數，消除 Reaction 提早完成造成的跳秒。
  2. **封堵放空拿 24 分與 `0ms` 髒資料**：`scoreChimp` / `scoreReaction` / `scoreFlanker` 零作答回傳 `0`；`finishDaily()` 若任一關零有效作答標記為未完成，不寫入 `history` 與 `best` 並停用分享鍵；Solo Chimp 零過關顯示 `--` 而非 `Lv 4`。
  3. **習慣錨點對比儀表板＋圖例＋分享洞見**：首頁 `.trend-card > .stats-row` 移除與 `.practice-grid` 重複的 PB，升級為「起床後／喝咖啡前／喝咖啡後（含咖啡前後差值徽章）」對比，趨勢圖補上圓點顏色與平均線圖例，分享文案自動帶入咖啡前後差值。
  4. **釋放干擾延遲＋結算主次重排＋介面微調**：`#resFlankerSub` 顯示 `flankerCost`（ms）；結算頁 `#resultHome` 升為主綠按鈕，`#resultShare` 與 `#resultRetry` 並列次要列；移除 `#practiceChimp.featured` 漸層、修正每日模式 `.chimp-toolbar` 置中、優化窄螢幕頂列與 44px 熱區（R100）、升級 `#toast` 為 Popover API Top Layer（R098）、名詞直白化（專注箭頭 / Arrow Focus）並同步 18 語系與單檔 `offline.html`。

## 檔案分工、資料保存、版本與快取機制
- 核心檔案：`index.html`、`style.css`、`app.js`、`locales.js`、`site.js`、`download.js`、`versions.js`、`sw.js`、`version.js`、`manifest.webmanifest`
- 儲存鍵：`brain-pulse.language`（語系偏好）、`brain-pulse.data`（`schemaVersion: 1`，含 `prefs`、`best`、`history` 最多 120 筆）。全程 `try/catch` 且僅使用 `getItem` / `setItem` / `removeItem`，相容歷史封存隔離。
- 快取：`sw.js` 採 `browser`（連網自動檢查更新）與 `manual`（主畫面安裝版手動更新）雙快取隔離，並對測試進行中狀態（`window.__bpIsActive()`）保護不意外重整。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產生零 CDN 單檔 `offline.html`（內嵌完整樣式、程式與 MIT 授權全文，保留 `#otherApps` 與 `#feedback` 連結白名單）。
- 所有圖示（`tools/icons.mjs` 產製 180/192/512 PNG）、SVG、音效與程式碼皆為原創自製（見 `docs/RIGHTS.md`）。

## 本次更新的通用偏好與範本同步狀態
- 2026-12-25 依據 `webapp-kit` 最新範本與 `TASTE.md`、`design.md`、`publishing.md` 建立，並內建 `docs/WEBAPP-RULES.md` 快照。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- **Local 清單**：已透過 `node tools/catalog.mjs --add brain-pulse "60 秒專注體溫計"` 寫入 `catalog.local`；`catalog.mjs --refresh` 因本機 `4417` 服務未啟動而回傳 `fetch failed`，待啟動服務後刷新。
- **GitHub 公開目錄（`webApps`）**：已透過投遞箱 `node tools/publish-app.mjs brain-pulse --sync --queue` 排入佇列（`id: 7`、`version: v001`、`sha: 6169354b3b9eb9c42976299b559e54fbf5e53170`、`status: pending`），交由 `webApps` 專屬窗口批次消化。

## 本機預覽、測試、建置及發布指令
```powershell
node tools/icons.mjs
node tools/prepare-preview.mjs
node tools/preview.mjs
node --test tools/verify.mjs
node tools/smoke.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 儲存庫：`https://github.com/peterkuo/brain-pulse`（公開，`main` 分支根目錄 Pages，`https_enforced: true`）
- 正式網址：`https://peterkuo.github.io/brain-pulse/`
- 部署查證（2026-12-25）：GitHub Pages API 確認提交 `6169354b3b9eb9c42976299b559e54fbf5e53170` 部署 `status: built`（耗時 47.7s，`error: null`，`updated_at: 2026-12-25T08:28:33Z`）；本機對 `peterkuo.github.io` 直接 HTTPS 請求逾時（未完成線上 HTTP 200 實連抽檢，待網路可達環境補驗）。

## 已測項目與結果、實機待測項目
- `node --test tools/verify.mjs`（v002）：**17/17 PASS**（18 語系、單檔離線、雙快取更新隔離、GoatCounter 隱私範圍、歷史封存安全性、preview 白名單、零孤兒互動控件、僅用安全 `localStorage` 方法）
- `node tools/smoke.mjs`（v002）：**PASS**（桌面 `1280×800`、手機 `390×844` 無水平溢位、習慣錨點對比與咖啡差值驗證、猩猩連刷點 1 遮蓋、視覺反應／專注箭頭／60s 每日流程、`localStorage` 重整還原、`file://` 單檔離線互動、0 console/page error）
- `node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs brain-pulse`（v002）：**PASS（0 error, 0 warn）**
- `node C:\projects\webApp\webapp-kit\tools\stability-smoke.mjs brain-pulse`（v002）：**PASS（5/5 gates）**
- **待實機驗證**：iPhone Safari / Android Chrome 主畫面獨立視窗、觸控延遲與單手大拇指長期連刷手感、音效開關與跨裝置比較。

## 已知限制與下一步
- **CI workflow 略過**：本機 `gh` OAuth token 未含 `workflow` scope，已移除範本 `.github/workflows/verify.yml`，目前改由本機自動化測試把關。
- **Beta 轉正待辦**：其餘 14 語系翻譯精校、實機 iOS/Android 觸控延遲與單手大拇指手感實測、5 角色黑盒假人驗貨（Persona QA）。
- **未來可選功能**：猩猩連刷自選起始等級（例如直接從 Lv 6 起跳）、每日自測趨勢匯出 CSV。
