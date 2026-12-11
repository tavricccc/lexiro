# Lexiro

**英文單字，練到記得住。** Lexiro 是給準備學測、多益或任何英文考試的人用的單字練習 App：把單字整理成單字集，用八種題型反覆考同一個字，答錯告訴你為什麼，下一輪從最不熟的字開始。也可以讓 Claude 等 AI 助理透過 MCP 幫你建單字集、出題。

[介紹頁](https://tavricccc.github.io/lexiro/) · [開始練單字](https://lexiro.vercel.app/app) · [AI 助理怎麼接](#讓-ai-助理幫你出題mcp)

![Lexiro 介紹頁：英文單字，練到記得住](apps/web/landing/share.jpg)

## 能做什麼

| | |
| --- | --- |
| **單字庫** | 資料夾、單字集，一個字可以有多個詞義（詞性、中文意思、例句、補充）。貼上一整份清單會自動拆成詞性和意思。可以標星、搬移、複製、用連結分享給同學。 |
| **八種題型** | 看單字選意思、看意思選單字，學測五大題（詞彙題、綜合測驗、文意選填、篇章結構、閱讀測驗），以及由 AI 助理設計的自由題型。 |
| **練習** | 一輪題數自己選。每題即時解析，錯的選項說明錯在哪。中途關掉可以接著做，練完可以只重練錯題。 |
| **進度** | 每個詞義分開記熟悉度（新單字、見過、熟悉、精熟），有每日目標、連續天數、熱度圖和各題型答對率。 |
| **對戰** | 開房間傳代碼，最多 8 人同題搶答，結束後每個人看自己錯的題。 |
| **到處都能用** | 網頁是可安裝的 PWA，離線也能看教材、先作答，連上線再送出。另有原生 iOS App，跟網頁共用同一個帳號和資料。 |

## 讓 AI 助理幫你出題（MCP）

Lexiro 本身不呼叫任何模型。題目由你的 AI 助理產生，Lexiro 負責驗證格式、存起來、讓你練。

1. 在 Lexiro 的「我 → Agent 連線」複製 MCP 網址：`https://lexiro-agent.tavric.workers.dev/mcp`
2. 在 Claude 等助理新增自訂連接器，貼上網址，用 Lexiro 的 Google 帳號登入並允許存取。
3. 直接用中文講，例如：

   > 把這篇外電的生字建成一組「外電選字」，再出兩篇綜合測驗。

助理會建立單字集、寫入單字、讀出題規則、產生題目、先檢查格式再寫入。不想給它用了，在同一頁按「中斷」就好。

設計上的取捨：

- **只有 5 個工具**（`read`、`create_set`、`write`、`validate`、`delete`）。每次對話都要把工具說明送給模型，所以說明保持精簡，測試會擋住 tools/list 超過 9000 字元。
- **`read` 一次可以送 10 個請求**，列表預設只回摘要和分頁，助理不用為了一個字把整個單字集讀進來。
- **出題規則和輸出 schema 由伺服器提供**，助理照著產生；`validate` 只檢查不寫入，`write` 可選 `partial`（存好的、報壞的）或 `atomic`（有錯就全部不存）。
- **刪除前要先問使用者**，助理也被要求只回報實際結果。

詳細說明在 [`apps/worker/docs/agent-access.md`](apps/worker/docs/agent-access.md)。

## 架構

```mermaid
flowchart LR
    U[學習者] --> Web[網頁 PWA<br/>apps/web]
    U --> iOS[iOS App<br/>apps/app]
    Web <-->|REST + WebSocket| W[Cloudflare Worker<br/>apps/worker]
    iOS <-->|REST + WebSocket| W
    AI[AI 助理] -->|MCP + OAuth| W
    Web --> Auth[Firebase Auth]
    iOS --> Auth
    W --> D1[(D1<br/>教材與練習紀錄)]
    W --> DO[Durable Object<br/>對戰房間]
```

| 目錄 | 內容 | 技術 | 部署 |
| --- | --- | --- | --- |
| [`apps/web`](apps/web) | 網頁 PWA 與介紹頁 | Vite、React 19、React Router、Tailwind 4、TanStack Query | Vercel、GitHub Pages |
| [`apps/app`](apps/app) | iOS App | Expo、Expo Router、`@expo/ui` SwiftUI 元件 | EAS Update、未簽章 .ipa |
| [`apps/worker`](apps/worker) | 後端與 MCP 伺服器 | Cloudflare Workers、D1、Durable Objects、MCP SDK | Cloudflare（main push 自動部署） |

幾個值得一看的地方：

- **同一份資料格式**：zod schema 寫在 [`apps/web/packages/contract`](apps/web/packages/contract)，用腳本同步給後端和 App，三端驗證的是同一套規則。
- **離線與同步**：讀取走 IndexedDB／AsyncStorage 快取；作答先在裝置排隊，連線後分批送出。帳號有教材和練習兩個版本計數器，裝置分得出是自己寫的還是別台寫的，自己的改動不會再下載一次。
- **在免費額度內跑**：已登入請求有每人限流、每日讀取上限和停用開關，未登入的端點以 IP 限流，管理員可以從 GitHub Actions 查用量。
- **測試**：網頁與後端都用 Vitest；後端測試跑在 Miniflare 的本機 D1 上。

## 在本機跑

三個 app 各自有 `package-lock.json`，沒有 npm workspaces，指令都在各自目錄執行：

- 網頁：見 [`apps/web/README.md`](apps/web/README.md)（`npm ci && npm run dev`，需要 `.env.local`）
- 後端：見 [`apps/worker/README.md`](apps/worker/README.md)（只用本機 D1，不碰正式資料）
- iOS：見 [`apps/app/README.md`](apps/app/README.md)（`npx expo start`）

送出變更前，在改到的目錄跑 `npm run typecheck`、`npm run lint`、`npm test`、`npm run build`（App 沒有測試，跑 `npx tsc --noEmit` 和 `npx expo lint`）。給 AI 程式助理看的規則在各目錄的 `AGENTS.md`。
