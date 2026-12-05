import type { FormSchema } from './schema'

/**
 * 第一個徵集活動：2027 Galgame 評量卷（黃卷）。
 * 伺服器第一次啟動、資料庫裡還沒有任何表單時，會以這份 schema 建立預設表單。
 * 之後一律在後台的表單編輯器修改，這裡不會再被讀取。
 */
export const HUANGJUAN_2027: FormSchema = {
  version: 1,
  kicker: 'Galgame 評量卷・黃卷',
  title: 'Gal同好會題目徵集',
  intro: '群友出題，每題都要有「題目、答案、註解」。題目會編進活動當天發的紙本評量卷，註解印在解答頁，讓大家寫完還能對答案、看出處。可以一次出好幾題，草稿會自動存在這台裝置上。',
  meta: [
    { label: '活動日期', value: '2027/2/19（五）至 2/21（日）' },
    { label: '規格', value: '單面 B4．紙本．解答附註解' }
  ],
  chips: ['單元一 柚子社', '單元二 枕社', '單元三 Key 社', '總複習：廢萌', '總複習：劇情作', '其他單元（開放提案）'],
  respondent: [
    {
      key: 'nickname',
      label: '暱稱',
      type: 'text',
      required: true,
      placeholder: '群組裡的暱稱',
      maxLength: 40
    }
  ],
  groups: [
    {
      key: 'questions',
      title: '題目',
      description: '一張卡片一題。按「再加一題」時，新卡片會沿用上一題的單元與作品。',
      itemLabel: '第 {n} 題',
      addLabel: '再加一題',
      min: 1,
      max: 60,
      carryOver: ['unit', 'work'],
      fields: [
        {
          key: 'unit',
          label: '所屬單元',
          type: 'select',
          required: true,
          half: true,
          otherLabel: '單元名稱',
          options: [
            { value: 'yuzusoft', label: '單元一 柚子社' },
            { value: 'makura', label: '單元二 枕社' },
            { value: 'key', label: '單元三 Key 社' },
            { value: 'moe', label: '總複習：廢萌' },
            { value: 'story', label: '總複習：劇情作' },
            { value: 'other', label: '其他單元', other: true }
          ]
        },
        {
          key: 'work',
          label: '作品名稱',
          type: 'text',
          required: true,
          half: true,
          placeholder: '例：千戀＊萬花',
          maxLength: 120
        },
        {
          key: 'kind',
          label: '題型',
          type: 'radio',
          required: true,
          options: [
            { value: 'choice', label: '選擇題' },
            { value: 'fill', label: '填空題' },
            { value: 'truefalse', label: '是非題' },
            { value: 'short', label: '簡答題' },
            { value: 'match', label: '配對題' },
            { value: 'misc', label: '其他' }
          ]
        },
        {
          key: 'spoiler',
          label: '劇透程度',
          type: 'radio',
          required: true,
          options: [
            { value: 'none', label: '無' },
            { value: 'light', label: '輕微' },
            { value: 'heavy', label: '重度' }
          ]
        },
        {
          key: 'question',
          label: '題目',
          type: 'textarea',
          required: true,
          help: '若是其他形式，例如圖片題、配對題、表格、連連看，請把呈現方式也寫在這裡。',
          placeholder: '（　　）下列哪一位角色……\n(A) …　(B) …　(C) …　(D) …'
        },
        {
          key: 'answer',
          label: '答案',
          type: 'textarea',
          required: true,
          maxLength: 1000
        },
        {
          key: 'note',
          label: '註解',
          type: 'textarea',
          required: true,
          help: '說明出處與解題理由，會印在解答頁。',
          placeholder: '出處：共通線第 3 章……'
        }
      ]
    },
    {
      key: 'proposals',
      title: '提案新單元',
      description: '想看到柚子社、枕社、Key 社以外的單元？提案時請估一下題量，一個單元需要能出滿一面。',
      itemLabel: '提案 {n}',
      addLabel: '提一個新單元',
      min: 0,
      max: 10,
      optional: true,
      fields: [
        { key: 'name', label: '單元名稱', type: 'text', required: true, maxLength: 80 },
        { key: 'idea', label: '構想與預估題量', type: 'textarea', required: true, maxLength: 2000 },
        {
          key: 'self',
          label: '是否願意自己出題',
          type: 'radio',
          required: true,
          options: [
            { value: 'yes', label: '願意' },
            { value: 'some', label: '可以出一部分' },
            { value: 'no', label: '只提點子' }
          ]
        }
      ]
    },
    {
      key: 'packaging',
      title: '成品包裝點子',
      description: '封面、裝訂、信封、印章、贈品……任何讓黃卷更像「一回事」的點子都歡迎。',
      itemLabel: '點子 {n}',
      addLabel: '提一個包裝點子',
      min: 0,
      max: 10,
      optional: true,
      fields: [
        { key: 'idea', label: '包裝點子', type: 'textarea', required: true, maxLength: 2000 }
      ]
    }
  ],
  thanks: '收到了！主辦會在整理題目時聯絡需要確認的地方。想到新題目隨時可以再出一批。'
}
