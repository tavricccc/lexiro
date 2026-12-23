# Agent notes

Lexiro 是純前端 SPA：Vite 8、React 19、React Router 8（data router，畫面全是 lazy route）、Tailwind 4、TanStack Query。沒有 server rendering。後端在 `../worker`。

- 結構：`src/app`（router、shell、導覽）、`src/data`（Worker API、Firebase Auth、query、學習紀錄佇列）、`src/domain`（無 UI 的純邏輯：出題、回合、房間題目、批次輸入解析）、`src/features/<區塊>`（各畫面）、`src/ui`（跨畫面的小元件）。
- 畫面分層：`src/app/stage.tsx` 讓每個畫面自成一層、各自捲動，舊畫面留在底下不卸載。怎麼進場由 `src/app/hierarchy.ts` 的 `presentationOf` 決定（`tab`、`push`、`sheet`、`modal`、`full`），新路由要在那裡歸類；堆疊規則是 `stack.ts` 的純函式。底下的畫面還掛著，所以不能靠卸載來關對話框或重設狀態，快捷鍵要看 `useScreen().active`。
- 離開畫面用 `useLeave()`（`back(父頁)`、`popTo(路徑)`）；連到已在底下的畫面會自動退回去。先關對話框再離開。
- 畫面主要動作放 `BottomBar`。會來去的區塊用 `Reveal`，同一畫面內換步驟用 `StepSlide`，兄弟檢視用 `Pane`。捲到最底的箭頭由 `ScreenScroller` 提供；畫面自己有捲動區才另放 `ScrollMore`。
- UI 元件一律用 `packages/design-kit`（`design-kit`）；toast 從 `sonner` 匯入。主色是 pine green，顏色只用 design-kit 的 token class（`text-danger`、`text-positive`、`text-highlight`、`bg-accent-soft` …），不要寫死色碼。
- Worker 的請求只走 `src/data/api.ts` 的 `api()`，錯誤用 `errorMessage()` 顯示。`ApiError.offline` 代表沒連上。
- Firebase 只能從 `src/data/firebase.ts` 匯入，其他檔案透過 `auth.ts`。`packages/contract` 裡不用 zod 的常數放 `values.ts`、`formats.ts`、`learning.ts`，schema 放 `schema.ts`、`learning-schema.ts`：網頁沒用到 schema 就不會載入 zod。
- 資料格式在 `packages/contract`（`@lexiro/contract`，zod + 型別）。Worker 的 `src/contract` 是同一份的複本：改了這裡就複製過去（`node ../worker/scripts/sync-contract.mjs`，App 用 `node ../app/scripts/sync-core.mjs`），兩邊一起跑檢查。只保留最新 API，不做版本並存或舊資料相容。
- 離線是唯讀：教材從 query 的 IndexedDB 快取讀（每個 query 一筆，資料變了才寫）；練習答案由 `src/data/learning.ts` 在本機排隊，連線後分批送出。進行中的回合存在 localStorage：題目 `lexiro:round-cards:<uid>` 開局寫一次，進度 `lexiro:round:<uid>` 每答一題寫。
- 帳號有兩個計數：`revision` 跟教材，`progress` 跟練習（作答、練習紀錄、目標、偏好）。`Lexiro-Progress(-Before)` 對得上快取的 `learning.revision` 才是自己的寫入、直接改快取；對不上就重抓 learning、rounds、prefs。這三個 query 的 `staleTime` 是 Infinity，靠 `/revision` 的 `progress` 判斷要不要重抓。
- 練習：一輪的狀態只由 `src/domain/round.ts` 的純函式改（`fill`、`swap`、`check`、`handIn`…），哪些答案算數由 `newAnswers(before, after)` 決定。有空格的文章整篇作答（`paper.tsx`：拖曳、點選、字母鍵都走同一套），其他題型一題一張（`step-card.tsx`、`answer.tsx`）。學測的題數與配分在 contract 的 `EXAM_PAPER`、`answerPoints`。
- 練習紀錄：結果頁用 `keepRound()`（`src/data/history.ts`）把整輪存進本機佇列，答案送完才送紀錄（`flushPractice()`）；同一輪再存會取代舊的，所以結果頁補標星也會留下。太大的一輪由 `fitRecord()` 只留答錯的卡。
- 「我」是入口頁，帳號、偏好、資料、AI 助理、關於、管理各自是子頁面（`src/features/me`）。新設定放進對應子頁，不要堆回入口頁。
- 瀏覽器設定從 `NEXT_PUBLIC_*` 環境變數讀（`src/data/config.ts`）；`vercel.json` 負責 Firebase `/__/auth` proxy、舊網址轉址與 SPA fallback。
- 一個 sense 的 `description` 一行一點、不加符號；用 `descriptionPoints()` 讀。`meaning` 只放中文意思（會當選項）。單字集裡的字一律 A→Z 顯示。
- 朗讀不自動播放，只有按鈕會念。拉丁文字（單字、分數、代碼）用 `font-latin`。
- 版本號由 CI 產生（`scripts/set-version.mjs`：`package.json` 的 major.minor + commit 數）。
- 開啟不等網路，新功能不要破壞這點：頁面外殼由 service worker 直接給；帳號先用上次記住的（`src/data/auth.ts`），Firebase 在背景載入再確認；`UpdateGate` 只在新版已經下載好時才切換，其餘在背景下載，沒碰過畫面就換、碰過就等下次開啟；單字集的內容在畫面打開後才從 IndexedDB 補回（`setsRestored`）。
- 根字級是 93.75%（15px），讓 rem 尺寸和 App 一致；放大某個元素前先對照 App 的 pt。
- 推之前：`npm run typecheck`、`npm run lint`、`npm test`、`npm run build`。
- 測試斷言使用者或呼叫端看得到的行為（回傳資料、儲存狀態、顯示文字）。一個 `it` 一個行為；預期的拒絕要斷言錯誤，不寫裸 `toThrow()`。
