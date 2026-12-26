# CLAUDE.md

Coin Master 每週活動時刻表：純靜態網站（無建置、無框架、無相依套件），部署在 GitHub Pages（https://der46.github.io/coin-schedule/），可安裝為 PWA。介面主要使用者是繁體中文玩家，回覆與文案預設用繁體中文。

## 本機執行

需要本機伺服器（`fetch` 載入 JSON、Service Worker 不能用 `file://`）：

```bash
python -m http.server 8000
```

打開 http://localhost:8000。改了 `app.js` / `style.css` 後若畫面沒變，是 Service Worker 快取（cache-first）造成的：在 DevTools 取消註冊 SW 並清除 Cache Storage 再重整。

沒有測試、lint 或建置流程；修改後用 `node --check app.js` 檢查語法，再實際開頁面確認（桌面與 375px 手機寬度、中文與至少一種其他語言）。

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `index.html` | 頁面骨架；`#nowCard`（現在進行中）、星期按鈕、`#scheduleView`（當日清單）都由 `app.js` 渲染 |
| `app.js` | 全部邏輯：載入 JSON、時區換算、解析活動、渲染、PWA 安裝提示 |
| `tools.js` | 工具清單 `TOOLS`（名稱 key、圖示、路徑、`match` 規則、`related`），**14 站共用**：本站產生首頁與側邊欄，其他 13 站在頁尾載入它顯示「相關工具」，名稱取自本站 `i18n.json`。其他站的玩家可能用舊瀏覽器，寫法要保守 |
| `og.jpg` | 分享到 LINE 時的預覽圖（1200×630），每站根目錄各有一張（coin_fetch 在 `docs/`） |
| `style.css` | 樣式；類別顏色 `.cat-*` / `.event-badge.*`（village、coin、hammer、card、mission、default） |
| `data.json` | 每週活動資料，`/1`~`/7` = 星期一~星期日 |
| `current-events.json` | 本期限時活動 `{ tool, start, end }`（台灣時間 `YYYY-MM-DD HH:MM`，`tool` = `TOOLS` 的 `id`），進行中的會排到「活動攻略」最前面 |
| `i18n.json` | 介面文字，9 種語言：zh-Hant、en、vi、ja、ko、th、id、es、pt-BR |
| `schedule-dictionaries.json` | 活動名稱的翻譯字典（中文 → 各語言，字串取代，長的 key 優先） |
| `timezone-map.json` | 時區地圖：`regions` 是 SVG path，`cities` 是 `[IANA 名稱, 國碼, x, y, regions 索引]`（-1 = 只能搜尋、點地圖不會選到），`anchors` 是大國的額外判定點（避免點越南北部卻選到寮國）。由 timezone-boundary-builder 2026f 的 `timezones-now` 用 mapshaper 簡化而成；授權 ODbL，視窗內的 OpenStreetMap 標示不可移除 |
| `service-worker.js` | 離線快取；`CACHE_NAME` 版本號；`calendar.ics?d=` 路由把 `app.js` 產生的 .ics 以 `text/calendar` 回應（iOS 加入行事曆用） |
| `manifest.json`、`icons/` | PWA 設定與圖示 |
| `mark.webp`、`team-*.webp` | 大佬群 logo（開場與頁尾視窗）與四隊截圖 |

## data.json 格式

```json
{ "command": "/1", "title": "星期一活動", "description": "⏰星期一活動時間表⏰2026/8整合更新\n\n05:05 金槌🔨（1H）\n10:05 完村獎勵（登入後30Min）\n17:05 鬼牌競賽👻" }
```

- `description` 每行 `HH:MM 活動名稱（持續時間）（備註）`；不是 `HH:MM` 開頭的行視為標題，其中的 `YYYY/M` 會顯示為更新日期。
- 時間一律是 **UTC+8** 原始時間，`app.js` 會換算成使用者在時區地圖選的時區（`localStorage` 的 `coin999_timezone`，IANA 名稱），沒選過就用**裝置所在時區**（與語言無關），可能跨到前/後一天。每個活動用它本週實際時刻（`getSourceOccurrenceMs()`）的 UTC 偏移換算，所以夏令/冬令時間切換當週也正確；不要改回固定偏移。`getNowInCurrentTimezone()` 回傳的 Date 只能用 `getUTC*()` 讀取。行事曆視窗的時間刻意維持裝置時區，因為手機行事曆就是這樣顯示。
- 持續時間：括號內「數字 + 單位」（`H`、`Min`，也接受 `小時`、`分`），前面可帶文字如 `登入後`（會變成備註）。**沒有可靠來源就不要寫時長**，畫面會顯示「未標時長」。
- 其他括號內容都當成備註標籤；`———文字———` 這種行會顯示成分隔線。
- 類別由 `getEventCategory()` 依關鍵字判斷（建村/完村→村落、金槌/🔨→金槌、卡牌/完冊→卡牌、金幣→金幣、其他活動關鍵字→活動）。

## 修改時注意

- **新增介面文字**：在 `i18n.json` 的 **9 種語言都要加同一個 key**；樣板用 `{n}`、`{t}`、`{time}` 佔位，透過 `tf(key, vars)` 取代。
- **新增活動名稱**：若需翻譯，加進 `schedule-dictionaries.json` 各語言。持續時間單位（`H`/`Min`）不要放進字典，否則解析會失效。
- **改了 `app.js`、`tools.js`、`style.css`、`index.html`、`timezone-map.json` 或圖示**：把 `service-worker.js` 的 `CACHE_NAME` 版本號 +1，已安裝的使用者才會更新。其他 JSON 檔是 network-first，不需要改版號。
- **語言是 14 個網站共用的**：`localStorage` 的 `coin999_lang`，只在使用者選語言時寫入，值為 zh-Hant、en、vi、ja、ko、th、id、es、pt（本站內部的 pt-BR 寫入時轉成 pt）。其他網站左上角都有連回本站的首頁按鈕。
- **新增或調整工具連結**：只改 `tools.js` 的 `TOOLS`，首頁、側邊欄與其他站頁尾的相關工具都由它產生；`match` 是時刻表活動（中文原文）對應到該工具的規則。工具一律在同一分頁開啟，選單名稱要和該頁的名稱一致。
- **新版提示** `#updateBar`：新的 Service Worker 接手（`controllerchange`），或重新回到頁面時發現 `data.json`／`current-events.json` 變了（最多每 10 分鐘檢查一次）才出現，按下後重新載入。不要自動重新載入。
- **自選常用**：`localStorage` 的 `coin999_pinned_tools`（工具 id 陣列，最多 3 個），顯示在頁首 `#pinnedTools`。
- **已結束的活動**預設收合在 `#endedToggle`，不記住展開狀態；`#jumpNowBtn` 在看不到「現在」線或選了別天時出現。
- 手機（≤520px）活動列刻意排得緊湊，不要加回未開始活動的進度條。
- 插入 HTML 的所有資料都要經過 `escapeHtml()`。
- `localStorage` 讀寫要包 try/catch（用 `readPref` / `writePref`）。
- 不要用 `transition: all`；數字/時間用 `font-variant-numeric: tabular-nums`；手機版（≤520px）不可出現水平捲動。
- 檔案使用 **CRLF** 換行；用腳本做多行比對/取代前先把 `\r\n` 正規化。
- 不需要時不要加入建置工具、框架或外部 CDN 相依。

## 渲染流程（app.js）

`loadSettings()`（i18n + 字典）→ `loadData()` → `selectTodayForCurrentLanguageTimezone()` → `selectItem()` → `renderScheduleView()`（同時呼叫 `renderNowCard()`）。
活動解析在 `parseScheduleDescriptionForSourceItem()` / `parseEventText()`；以「一週分鐘數」（`weekStart`、`WEEK_MINUTES`）判斷進行中、已結束、即將開始，跨午夜的活動會出現在隔天的「延續自前一天」。`refreshLiveViews()` 每 30 秒更新一次。

## 頁尾署名與大佬群 Logo

標題下方緞帶：大佬群製作（`#heroMarkBtn` 按鈕，和頁尾一樣打開 `#markDialog`）；頁尾最後一行：Copyright © {年份} 大佬群 製作（年份由 `app.js` 填入 `#copyrightYear`）。「大佬群」是 `#markBtn` 按鈕，打開 `#markDialog` Logo 視窗；原本的「CSL製作」已依使用者要求移除。不要更動這些署名。

- 開場動畫：`<body>` 開頭的 `#splash`（`mark.webp`），純 CSS 淡入淡出，`initSplash()` 在 `animationend`、點擊或 1.8 秒後移除。
- Logo 視窗：`initMarkDialog()` / `showTeam(i)`（-1 = logo，0~3 = `team-cm/sof/gangster/cmb.webp`）。四個 `.mark-hot` 熱區的百分比是依 1024px 原圖量出來的（數值寫在 index.html 註解）；換 logo 圖就要重量並用 `elementFromPoint` 驗證。
- `.mark-body` 必須用 `flex: 1 1 auto`，不能用 `flex: 1`（iOS Safari 會把內容壓扁）。
