# brain-pulse 專案規範

本專案（60 秒專注體溫計 / Brain Pulse）遵循 `../webapp-kit/AGENTS.md` 及核心文件（`design.md`、`languages.md`、`legal.md`、`publishing.md`、`docs/TASTE.md`）。

## 專案例外與定位
- **版本狀態**：目前為 `v001 · Beta`（沿用三位數版號，`version.js` 維持 `const RELEASE = 'v001';`，頁首顯示 `v001 · Beta by TaiOne`）。
- **語言策略**：`tools/directory-names.json` 完整填入 18 語系名稱；`locales.js` 涵蓋 18 語系鍵位（首版以英文、繁中、簡中、日文為完整精校，其餘語系於 Beta 轉正前逐項精校）。
- **分享鍵歸類（R053）**：屬於「成果／互動／自測型工具」，分享按鈕置於首頁趨勢卡片右上角與結算畫面主按鈕。
- **儲存隔離相容**：`app.js` 僅呼叫 `localStorage.getItem` / `setItem` / `removeItem`（帶 `schemaVersion: 1` 與 `try/catch`），供 `tools/history.mjs` 自動封存隔離。
- **無聲音訊底線**：音效提示預設關閉（`sound: false`），僅在用戶手動開啟並發生點擊／訊號時播放極短 Web Audio 提示音，絕無無聲防休眠音訊。
- **離線白名單**：`tools/verify.mjs` 與 `tools/history.mjs` 僅放行 `#otherApps`（`https://peterkuo.github.io/webApps/`）與 `#feedback`（`https://peterkuo.github.io/webApps/feedback/?...`），其餘外部資源一律禁止。
- **健康聲明**：明載僅供個人專注與作息參考，非醫療器材或診斷工具。

## 常用指令
```powershell
node tools/icons.mjs
node tools/prepare-preview.mjs
node tools/preview.mjs
node --test tools/verify.mjs
node tools/smoke.mjs
```
