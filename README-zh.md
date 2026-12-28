# 國立臺北大學學生自治公開資料庫

[English](README.md) | [繁體中文](README-zh.md)

這個儲存庫是國立臺北大學學生自治會的公開資料與自動化工作流中心。

本專案將公開資料，包含學生代表名冊、自治法令與三峽校區學生議會的議事資料（如議案提案、委員會報告提案），儲存成結構化資料（多為 JSON），作為獨立的資料供應來源。本專案與前端網頁應用程式（如 [Legislative Hub](https://github.com/ntpusu/legislative-hub) 與三峽校區學生議會[二代提案查詢系統](https://github.com/ntpusu/open-parliament)）完全解耦，並透過自動化腳本定期更新，確保各該應用程式，均能取得最新、穩定的公開資料。

三峽校區學生議會資料的自動更新，只蒐集到 2026 年 11 月 16 日為止。

## 儲存庫架構

本儲存庫採扁平化結構設計，主要區分為自動化工作流、執行腳本與資料儲存三部分：

- **`.github/workflows/`**
  包含 GitHub Actions 排程腳本，負責定期觸發資料更新任務。
- **`scripts/`**
  存放負責實際執行資料獲取與轉換之 Node.js 腳本。
- **`data/`**
  存放由腳本生成之最新結構化議事資料，例如：
  - `bill_latestTerm.json`：最新屆次之議案資料。
  - `bill_pastTerms.json`：歷屆之議案資料歸檔。
  - `committeeReports.json`：各委員會政策建議報告與學生會回覆。
  - `statute-list.json`：自治法規清單。
  - `statutes/**.md`：自治法規文字檔（備份，見下方說明）。
  - `representatives.json`：各會議學生代表名冊、席次分配、代表名單。

## 自動化工作流機制

本專案利用 GitHub Actions 進行資料的自動化維護。排程任務會定期執行 `scripts/` 目錄下的程式，自動從 Google Workplaces 獲取並處理最新議事內容。

當腳本比對發現資料有實質更新時，GitHub Actions 會自動將變更寫入 `data/` 目錄中的 JSON 檔案，並自動產生 Commit 推送至本儲存庫，確保資料庫狀態常保最新，減少人工介入維護的成本。

### 自治法規備份

`data/statutes/` 是備份，**不是正式資料**，條文以正式公布版本為準。

- 共通法規與三峽校區法規，每日從三峽校區學生議會的[法規資料庫](https://ntpusp.github.io/Parliamentspage/Law/)備份。各系學會法規不在備份範圍內。
- 臺北校區法規（`4301`、`4302`、`5105`）與草案（`6999`）不會自動更新。
- 檔名為本會四位數法規代碼；front matter 的 `parliamentCode` 為學生議會法規資料庫的代碼（如 `L013`）。沒有 `parliamentCode` 的檔案不會被自動更新。
- 學生議會新增法規時，會先以其代碼存檔（如 `L049.md`），並在 GitHub Actions 顯示警告。請編列四位數代碼後將檔案改名，下次備份時就會列入 `statute-list.json`。

## 系統整合與資料獲取

本專案本身不包含前端渲染邏輯。主專案（如議會網站前端）或其他應用程式，應透過 **jsDelivr CDN** 獲取本儲存庫 `data/` 目錄下的 JSON 檔案。jsDelivr 會自動鏡像本儲存庫的 `main` 分支，並提供穩定的全球節點加速。

**建議使用的 CDN 基礎 URL：**

```
https://cdn.jsdelivr.net/gh/ntpusu/legislative-data@main/data/{filename}
```

**實作建議（敬請開發者留意）：**
由於本儲存庫每日更新，每次資料更新後將透過 GitHub Actions 自動呼叫 jsDelivr 清除快取（Cache Purge），確保資料即時性，爰不建議正式環境中直接使用 GitHub 原生 Raw URL，以免過度消耗頻寬，觸發可能的請求限制。若主專案仍有進一步的快取需求，似可考慮於伺服器端（如 Nuxt Server API）額外實作應用層快取。

## 維護單位

本儲存庫的資料，學生代表名冊由三峽校區學生會維護，法規由各主管單位自行維護（共通與三峽校區法規備份自三峽校區學生議會的法規資料庫），三峽校區學生議會的議事資料由其秘書處負責管理與維護。

自動化腳本之調整或系統架構變更，由學生自治會的會網小組處理。
