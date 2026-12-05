# Gal同好會徵集平台

不用登入就能填的**徵集表單**，加上一個**可以打公式的試算表後台**。一個平台辦很多次活動：每個活動有自己的頁面，底下可以開好幾份表單，各有各的欄位、外觀與試算表。

網址是 `/<活動代號>/<表單代號>`，例如 `/huangjuan-2027/questions`。第一個活動是 2027/2/19–2/21 的 Galgame 評量卷（黃卷）題目徵集；舊網址 `/f/huangjuan-2027` 會自動轉過去。

## 功能

**活動與表單**

- 活動有「準備中／公開／已結束」三種狀態，公開的活動出現在首頁；活動頁列出收件中與已截止的表單
- 表單有「草稿／收件中／已截止」，可以設自動截止時間；草稿只有登入的主辦看得到，預覽送出不會存檔
- 新表單可以從範本（空白、黃卷題目徵集、活動回饋問卷）開始，或複製既有表單

**填表頁（免登入）**

- 題型：簡答、詳答、下拉、單選、多選（可加「其他：＿＿」）、數字（含單位、範圍、間隔）、日期、線性刻度、星等評分、Email、網址、**檔案／圖片上傳**；版面用的區段標題、說明文字、圖片
- **條件顯示**：「選了 A 才問 B」，可用 all／any／not 組合；被隱藏的欄位不檢查、不存檔
- 一個區塊可以只填一份（問卷、報名），也可以讓人一直加卡片（出題、投稿），並沿用上一張的部分欄位
- 四種風格：黃卷考卷、便箋、素白、夜橘海報，各有淺色與深色；可以再調重點色、紙色、文字色、字體、密度、封面圖，以及限定在這份表單內的**自訂 CSS**
- 草稿自動存在瀏覽器，送出失敗會保留內容並可複製成文字；缺漏的欄位會被標出並捲過去
- 手機寬度 400px 不會橫向捲動；鍵盤與螢幕閱讀器都可以用（每種風格都跑 axe 檢查）

**上傳**

- 只收 PNG、JPEG、GIF、WebP 與 PDF，用檔頭判斷真實格式（不收 SVG），單檔上限 10 MB
- 投稿附件只有主辦看得到；主辦上傳的素材（封面、表單內圖片）才公開
- 沒有跟著投稿送出的檔案 24 小時後自動清掉，整個平台有總容量上限

**後台（需登入）**

- 多位管理員帳號，密碼以 scrypt 雜湊，session cookie 為 httpOnly
- **活動管理**：活動頁資訊、外觀、表單排序、開關收件、複製連結
- **表單編輯器**（類似 Google 表單）：表頭、填表人欄位、區塊、所有題型、條件、外觀與介面文字，右側即時預覽；存檔前即時檢查並標出有問題的欄位
- **統計頁**：每一題的選項次數與比例、平均／中位數／分布、檔案數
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
- 點列號展開整列時可以看到附件縮圖
- 預設表單附一張「統計」分頁，用公式示範各單元投稿數、採用數、採用率
- **API 與 AI 助手**：後台「API」頁建立 token（讀／寫、可限定活動、可設到期），見下方說明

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

## API 與 AI 助手

`/api/v1` 是給程式與 AI 助手用的 REST API，用 `Authorization: Bearer gq_…` 驗證。`GET /api/v1` 會列出所有端點，`GET /api/v1/format` 是機器可讀的表單格式說明。

`scripts/gq.mjs` 是不用安裝套件的指令工具：

```bash
export GQ_URL=https://你的網址 GQ_TOKEN=gq_…
node scripts/gq.mjs whoami
node scripts/gq.mjs events
node scripts/gq.mjs validate form.json
node scripts/gq.mjs push <活動> form.json        # 建立或更新表單（預設草稿）
node scripts/gq.mjs status <活動> <表單> open
node scripts/gq.mjs summary <活動> <表單>
node scripts/gq.mjs responses <活動> <表單> --csv --out r.csv
```

`skills/gal-question-forms/SKILL.md` 是給 Claude 的技能說明：怎麼訪談、寫表單 JSON、驗證、存草稿、請主辦預覽後再開放。要讓 Claude Code 在任何專案都能用：

```bash
ln -s "$PWD/skills/gal-question-forms" ~/.claude/skills/gal-question-forms
```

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
