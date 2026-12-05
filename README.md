# Gal同好會題目徵集

不用登入就能投稿的「徵集表單」，加上一個**可以打公式的試算表後台**。

第一個用途是 2027/2/19–2/21 活動的 Galgame 評量卷（黃卷）：群友出題，每題都有題目、答案、註解。之後的其他徵集也能沿用：在後台新增表單、拖拉欄位，就有新的投稿頁和自己的試算表。

## 功能

**投稿頁（免登入）**

- 照紙本評量卷排版：卷頭表格、姓名格（暱稱）、「範圍」、「一、題目」與「附加題」
- 可以一次寫很多題。「再加一題」會沿用上一題的單元與作品，焦點直接跳到題型
- 選項用紅筆圈起來；送出時，缺的欄位會被紅筆批改，並捲到第一個要補的地方
- 草稿自動存在瀏覽器（localStorage），重新整理不會遺失，送出成功才清除
- 刪掉的題目可以在 8 秒內按「復原」找回來
- 送出失敗時，內容會保留，並提供「複製成文字」當備援
- 淺色與深色模式；手機寬度 400px 不會出現橫向捲動；鍵盤操作和螢幕閱讀器都可以用

**後台（需登入）**

- 多位管理員帳號，密碼以 scrypt 雜湊，session cookie 為 httpOnly
- **表單編輯器**（類似 Google 表單）：卷頭、投稿人欄位、可重複的區塊、欄位題型、選項（含「其他：＿＿」）、哪些欄位要沿用。右側即時預覽
- **試算表**（類似 Google 試算表）：
  - 每個區塊一張回應分頁，另外可以自己開分頁
  - 公式引擎是自己寫的（`shared/sheet/`），寫法跟 Google 試算表相同，可以跨分頁引用（`=COUNTIFS(題目!D:D,A2,題目!K:K,"採用")`），全形逗號、括號也看得懂
  - 支援 128 個常用函數：彙總（SUM、COUNTIFS、SUMIFS、AVERAGEIFS、COUNTUNIQUE…）、邏輯（IF、IFS、IFERROR、SWITCH…）、查找（VLOOKUP、INDEX／MATCH、XLOOKUP、FILTER、UNIQUE、SORT）、文字（LEN、TEXTJOIN、SUBSTITUTE、REGEXMATCH、TEXT…）、日期（TODAY、DATE、YEAR、DAYS、DATEDIF…），以及陣列運算（`SUMPRODUCT((C2:C99="阿明")*(K2:K99="採用"))`）
  - 照 Google 試算表的習慣，直接打 `題目!D:D` 就好，中文分頁名稱的引號會自動補上
  - 可以新增「自訂欄」，並設定整欄公式，以第 2 列為準自動套到每一列
  - 審稿狀態（待審／採用／保留／待修改／重複／不採用／垃圾桶），可批次標記
  - 搜尋、篩選、排序（只改變畫面，公式看到的列順序不變）
  - 鍵盤導覽、可以直接用中文輸入法在格子裡打字、從 Excel 複製貼上、拖曳欄寬
  - 點列號展開整列，完整閱讀與修改長文字
  - 每 20 秒自動同步，看得到其他管理員的修改和新投稿
  - 匯出 CSV（目前分頁）與 Excel（整本，公式保留）
- 預設表單附一張「統計」分頁，用公式示範各單元投稿數、採用數、採用率

## 技術

Nuxt 4（Vue 3 + Nitro）、SQLite（better-sqlite3）、fflate（產生 XLSX）。公式引擎自行開發，不依賴任何傳染性授權的套件。

安全基線：

- 全站 CSP 與安全標頭
- 寫入請求驗證同源
- 依 IP（IPv6 以 /64 為單位）分層限流
- 蜜罐欄位
- 文字先做 NFC 正規化，並移除控制字元與雙向覆寫字元
- 投稿來源只存加鹽雜湊，不存原始 IP
- 容器以非 root、唯讀根檔案系統執行，NetworkPolicy 預設拒絕連線

## 開發

```bash
npm install
cp .env.example .env      # 設定第一個管理員帳密
npm run dev               # http://localhost:3000，後台在 /admin
npm test                  # 單元測試
npm run build && npm run test:e2e   # E2E（Playwright，含 axe 無障礙檢查與手機寬度）
node scripts/shots.mjs / shots      # 截圖：400px／1440px × 淺色／深色
```

第一次啟動時，如果資料庫裡還沒有管理員，會用 `NUXT_ADMIN_USERNAME`／`NUXT_ADMIN_PASSWORD` 建立第一個帳號。之後要加人，請到後台「管理員」頁新增。

## 部署（k3s + host nginx）

部署檔在 `deploy/`，全部使用 placeholder。真實的主機與網域不放在這個 repo。

```bash
# 在部署主機上
git clone https://github.com/treeleaves30760/tw-gal-question.git && cd tw-gal-question
cp .env.example .env                                   # 管理員帳密、NUXT_SOURCE_SALT
cp deploy/k3s/deploy.env.example deploy/k3s/deploy.env # APP_HOST、NODE_CIDR、APP_NODEPORT
./deploy/k3s/scripts/build-image.sh 0.1.0              # 需要 tty（sudo 匯入 containerd）
./deploy/k3s/scripts/deploy.sh
# nginx vhost：deploy/nginx-gal-question.conf.example → /etc/nginx/conf.d/，再跑 certbot
```

之後的更新只要跑一行，會依序拉程式碼、備份 SQLite、建映像、部署、驗收：

```bash
./deploy/k3s/scripts/update.sh
```

## 授權

MIT。

為了保持可以閉源再利用，執行時用到的套件只收 MIT、ISC、BSD、Apache-2.0 等寬鬆授權；遇到 GPL 之類的傳染性授權套件，就自己開發替代品。檢查方式：`npx license-checker-rseidelsohn --production --summary`。
