---
name: gal-question-forms
description: Create, edit, publish and analyse collection forms on the Gal同好會徵集平台 (tw-gal-question) through its REST API and the zero-dependency `gq` CLI. Use when the user wants to set up a new event or form (題目徵集、報名表、回饋問卷、投稿), change a form's fields/conditions/theme/custom CSS, open or close collection, or pull responses and statistics. Triggers: 問卷, 表單, 徵集, 報名, 回饋, 活動, gal-question, gq.
---

# Gal同好會徵集平台：幫使用者做表單

這個平台用來「辦很多次徵集」：一個**活動**（event）底下有好幾份**表單**（form），網址是 `/<活動代號>/<表單代號>`。每份表單可以有自己的欄位、條件顯示、外觀與自訂 CSS。主辦在後台用試算表檢視、審稿、算統計。

你的工作：跟使用者訪談 → 寫出表單 JSON → 驗證 → 存成**草稿** → 給使用者預覽 → 使用者同意後才開放收件。

## 0. 連線

工具是倉庫裡的 `scripts/gq.mjs`（Node 18+，不用安裝套件）。需要兩個環境變數：

```bash
export GQ_URL=https://平台網址        # 不要猜，問使用者
export GQ_TOKEN=gq_xxxxxxxx           # 主辦在後台「API」頁建立
node scripts/gq.mjs whoami            # 先確認權限：讀寫／唯讀、能碰哪些活動
```

- token 是機密：不要印出來、不要寫進檔案或 commit。使用者沒給就請他到後台「API」頁建立（只給需要的活動、選「讀寫」、設到期日），自己 export。
- 沒有 Node 也可以直接打 API：`Authorization: Bearer $GQ_TOKEN`，路徑在 `GET /api/v1`。

## 1. 先看格式與現況

```bash
node scripts/gq.mjs format     # 機器可讀的完整規格：題型、屬性、條件、主題、範本、審稿狀態
node scripts/gq.mjs events     # 目前有哪些活動與表單、各收幾份
```

**以 `format` 的輸出為準**；下面只是摘要。修改既有表單前一定先 `pull`，不要憑空重寫。

## 2. 訪談要問清楚的事

問完再動手，每題附建議選項讓使用者挑：

1. 這是哪個活動？新的就要活動名稱、代號（英文小寫、數字、連字號）、日期地點等資訊列。
2. 誰來填、要收什麼？一個人填**一份**（報名、回饋）還是可以**一次交很多筆**（出題、投稿）？
3. 每一筆要哪些欄位、哪些必填？有沒有「選了 A 才要問 B」？
4. 要不要收檔案或圖片？（會佔 NAS 空間，每檔 ≤10MB）
5. 外觀：沿用活動的風格，還是這份表單另外設定？
6. 什麼時候截止？要先草稿還是直接開放？（**預設草稿**）

## 3. 表單 JSON

`push` 吃這個檔案格式（也可以只給 `schema`，再用 `--slug` 指定代號）：

```json
{
  "slug": "feedback",
  "status": "draft",
  "closesAt": "2027-02-28T23:59:00+08:00",
  "schema": {
    "version": 2,
    "title": "會後回饋",
    "kicker": "Gal同好會・黃卷",
    "intro": "三分鐘填完，幫我們把下一次辦得更好。",
    "meta": [{ "label": "活動日期", "value": "2027/2/19–2/21" }],
    "chips": [],
    "respondent": [
      { "key": "nick", "label": "暱稱", "type": "text", "placeholder": "群組裡大家怎麼叫你" }
    ],
    "groups": [{
      "key": "fb", "title": "整體感受", "itemLabel": "回饋", "addLabel": "再一份",
      "min": 1, "max": 1,
      "fields": [
        { "key": "overall", "label": "整體滿意度", "type": "rating", "max": 5, "required": true },
        { "key": "again", "label": "下次還會來嗎", "type": "radio", "required": true,
          "options": [{ "value": "yes", "label": "會" }, { "value": "maybe", "label": "看情況" }, { "value": "no", "label": "不會" }] },
        { "key": "why_not", "label": "可以說說原因嗎", "type": "textarea",
          "showIf": { "field": "again", "op": "in", "value": ["maybe", "no"] } },
        { "key": "photos", "label": "現場照片", "type": "file", "accept": "image", "maxFiles": 3 }
      ]
    }],
    "thanks": "收到了，謝謝！",
    "labels": { "submit": "送出回饋" }
  }
}
```

重點規則：

- **群組（groups）**：`max: 1` 是單一區塊（問卷、報名）；`max > 1` 讓人一直加卡片（出題、投稿），`itemLabel` 裡的 `{n}` 會換成編號，`carryOver` 列出「下一張卡沿用」的欄位。`min: 0` 代表整組選填。
- **key**：英文小寫開頭、`a-z0-9_`，同一層不可重複。**已經有回應的欄位不要改 key 或刪掉**——舊資料會對不上，伺服器會回警告。改 label 沒關係。
- **題型**：text、textarea、select、radio、checkbox、number、date、scale、rating、email、url、file；版面用 heading、note、image（不收答案）。
- **選項**：`{ value, label, hint?, other? }`。`value` 是存進資料庫的代號，上線後別改；`other: true` 會多一格說明。
- **條件**（`showIf`）：`{ field, op, value }`，可以用 `all` / `any` / `not` 組合。只能引用**同群組裡排在前面**的欄位，或 `respondent.<key>`。被隱藏的欄位不檢查必填，也不會存。
- **圖片**：`image` 區塊與 `theme.cover` 需要素材編號，先 `node scripts/gq.mjs upload 圖檔.png --event 活動`，把回傳的 id 填進去，並一定要寫 `alt`。

## 4. 外觀

活動有預設主題，表單的 `schema.theme` 可以整個覆蓋（換 `preset` 時不繼承活動的其他設定）。

| preset | 適合 |
|---|---|
| `exam` 黃卷考卷 | 題目徵集、考卷感、遊戲化 |
| `letter` 便箋 | 心得、回饋、留言 |
| `minimal` 素白 | 報名表、資料密集的問卷 |
| `night` 夜橘海報 | 宣傳性強的徵集、晚上看的活動 |

可調：`scheme`（auto/light/dark）、`accent`/`paper`/`ink`（`#rrggbb`）、`displayFont`/`bodyFont`（字體代號見 `format`）、`density`（comfortable/compact）、`cover`、`coverAlt`、`css`。

自訂 CSS 會自動限定在這份表單裡；不能 `@import`、`@font-face`、外部 `url()`、`<`。可用 class：`.gq-form .gq-head .gq-section .gq-card .gq-field .gq-submit`，變數：`--paper --paper-hi --ink --pencil --rule --red --serif --sans`。顏色對比不足時伺服器會給警告——照著修，不要忽略。

## 5. 流程

```bash
# 新活動（檔案裡有 slug、title、summary、meta、theme；status 先用 draft）
node scripts/gq.mjs event-push event.json

# 寫好表單 → 驗證 → 存草稿
node scripts/gq.mjs validate form.json        # 有 ✗ 一定要修；! 是提醒，跟使用者說明
node scripts/gq.mjs push <活動> form.json      # 檔案 status 寫 draft
```

`push` 會印出表單頁與後台網址。請使用者**登入後台後**打開表單頁預覽（草稿只有主辦看得到，預覽送出不會存檔），確認後才：

```bash
node scripts/gq.mjs status <活動> <表單> open
node scripts/gq.mjs event-status <活動> live    # 活動還是 draft 的話，公開才會出現在首頁
```

修改既有表單：

```bash
node scripts/gq.mjs pull <活動> <表單> --out form.json
# 改 form.json
node scripts/gq.mjs validate form.json && node scripts/gq.mjs push <活動> form.json
```

## 6. 看結果

```bash
node scripts/gq.mjs summary <活動> <表單>                 # 每題統計：選項次數、平均／中位數、檔案數
node scripts/gq.mjs responses <活動> <表單> --csv --out r.csv
node scripts/gq.mjs responses <活動> <表單> --status pending
node scripts/gq.mjs review <回應編號> --status accepted --note "很好的題目"
```

審稿狀態：pending 待審、accepted 採用、maybe 保留、revise 待修改、duplicate 重複、rejected 不採用、trashed 垃圾桶。回應裡的答案會轉成好讀的文字（`answers`），原始值在 `raw`。幫使用者整理結果時引用回應編號，方便他回後台對照。

## 不要做的事

- 不要沒問過就把表單設成 `open` 或把活動設成 `live`——一公開任何人都能填。
- 不要刪除或改掉已有回應的欄位 key 與選項 value。
- 不要把回應裡的個人資料（暱稱以外的聯絡方式等）貼到其他服務。
- 不要猜平台網址或 token。
- 刪除活動只能在後台做（要輸入代號確認），API 不提供。
