import { describe, expect, it } from 'vitest'
import { checkSchema, evaluateCondition, validateSubmission, visibleFields, cleanFieldValue, type FormSchema } from '#shared/schema'
import { checkCss, scopeCss, themeCss, validateTheme, mergeTheme } from '#shared/theme'
import { FEEDBACK_FORM, FORM_TEMPLATES, HUANGJUAN_2027 } from '#shared/presets'

describe('範本', () => {
  it('每個範本都通過 checkSchema', () => {
    for (const [key, t] of Object.entries(FORM_TEMPLATES)) {
      const r = checkSchema(t.schema)
      expect(r.errors, key).toEqual([])
      expect(r.schema?.version).toBe(2)
    }
  })
  it('黃卷範本保留 labels 與主題', () => {
    const r = checkSchema(HUANGJUAN_2027)
    expect(r.schema?.labels?.submit).toBe('送出 {n} 題')
    expect(r.schema?.theme?.preset).toBe('exam')
  })
})

describe('checkSchema', () => {
  const base = (): FormSchema => structuredClone(FEEDBACK_FORM)
  it('錯誤會帶路徑', () => {
    const s = base()
    s.groups[0]!.fields[0]!.type = 'nope' as never
    const r = checkSchema(s)
    expect(r.ok).toBe(false)
    expect(r.errors[0]!.path).toMatch(/^groups\[0\]\.fields\[0\]/)
  })
  it('條件不能引用後面的欄位', () => {
    const s = base()
    s.groups[0]!.fields[0]!.showIf = { field: 'comment', op: 'filled' }
    const r = checkSchema(s)
    expect(r.ok).toBe(false)
    expect(r.errors.some(e => e.path.includes('showIf'))).toBe(true)
  })
  it('條件的選項值要存在', () => {
    const s = base()
    s.groups[0]!.fields[3]!.showIf = { field: 'again', op: 'eq', value: 'whatever' }
    expect(checkSchema(s).ok).toBe(false)
  })
  it('image 區塊要有素材編號', () => {
    const s = base()
    s.groups[0]!.fields.push({ key: 'pic', label: '', type: 'image' })
    expect(checkSchema(s).ok).toBe(false)
  })
})

describe('條件顯示', () => {
  const fields = FEEDBACK_FORM.groups[0]!.fields
  it('選了「不會」才出現原因欄', () => {
    expect(visibleFields(fields, { again: 'yes' }).has('why_not')).toBe(false)
    expect(visibleFields(fields, { again: 'no' }).has('why_not')).toBe(true)
  })
  it('all / any / not', () => {
    const look = (r: string) => ({ a: '3', b: ['x', 'y'] } as Record<string, string | string[]>)[r]
    expect(evaluateCondition({ all: [{ field: 'a', op: 'gte', value: 3 }, { field: 'b', op: 'includes', value: ['x'] }] }, look)).toBe(true)
    expect(evaluateCondition({ any: [{ field: 'a', op: 'lt', value: 1 }, { field: 'b', op: 'excludes', value: ['z'] }] }, look)).toBe(true)
    expect(evaluateCondition({ not: { field: 'a', op: 'filled' } }, look)).toBe(false)
  })
  it('隱藏的必填欄位不檢查、也不存', () => {
    const r = validateSubmission(FEEDBACK_FORM, {
      respondent: {},
      groups: { feedback: [{ overall: '4', difficulty: '3', again: 'yes', why_not: '不該被存下來' }] }
    })
    expect(r.ok).toBe(true)
    expect(r.clean.groups.feedback![0]!.why_not).toBeUndefined()
  })
})

describe('新題型驗證', () => {
  const schema: FormSchema = {
    version: 2, title: 't', meta: [], chips: [], respondent: [],
    groups: [{
      key: 'g', title: 'g', itemLabel: 'x', addLabel: 'y', min: 1, max: 1,
      fields: [
        { key: 'n', label: '人數', type: 'number', min: 1, max: 10, step: 1 },
        { key: 's', label: '刻度', type: 'scale', min: 1, max: 5 },
        { key: 'r', label: '星', type: 'rating', max: 5 },
        { key: 'd', label: '日', type: 'date' },
        { key: 'e', label: '信', type: 'email' },
        { key: 'u', label: '網', type: 'url' },
        { key: 'f', label: '檔', type: 'file', maxFiles: 1 }
      ]
    }]
  }
  const run = (answers: Record<string, string | string[]>, opts = {}) => validateSubmission(schema, { respondent: {}, groups: { g: [answers] } }, opts)
  it('全形數字正規化', () => {
    expect(run({ n: '００７' }).clean.groups.g![0]!.n).toBe('7')
    expect(run({ n: '7' }).clean.groups.g![0]!.n).toBe('7')
  })
  it('範圍與間隔', () => {
    expect(run({ n: '11' }).ok).toBe(false)
    expect(run({ n: '2.5' }).ok).toBe(false)
    expect(run({ s: '6' }).ok).toBe(false)
    expect(run({ r: '0' }).ok).toBe(false)
  })
  it('日期、Email、網址', () => {
    expect(run({ d: '2027-02-30' }).ok).toBe(false)
    expect(run({ d: '2027-02-28' }).ok).toBe(true)
    expect(run({ e: 'a@b' }).ok).toBe(false)
    expect(run({ u: 'javascript:alert(1)' }).ok).toBe(false)
    expect(run({ u: 'https://example.com' }).ok).toBe(true)
  })
  it('檔案數量與伺服器端確認', () => {
    expect(run({ f: ['aaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbb'] }).ok).toBe(false)
    expect(run({ f: ['../../etc/passwd'] }).ok).toBe(false)
    expect(run({ f: ['aaaaaaaaaaaaaaaaaaaaaaaa'] }, { checkUpload: () => '檔案已失效' }).ok).toBe(false)
    expect(run({ f: ['aaaaaaaaaaaaaaaaaaaaaaaa'] }, { checkUpload: () => null }).ok).toBe(true)
  })
  it('cleanFieldValue 單欄修改', () => {
    expect(cleanFieldValue(schema.groups[0]!.fields[0]!, { n: '3' })).toEqual({ value: { n: '3' }, error: null })
    expect(cleanFieldValue(schema.groups[0]!.fields[0]!, { n: 'abc' }).error).toBeTruthy()
  })
})

describe('主題', () => {
  it('擋掉危險的 CSS', () => {
    expect(checkCss('@import url(https://evil.example/x.css);').errors.length).toBeGreaterThan(0)
    expect(checkCss('.a{background:url(https://evil.example/t.png)}').errors.length).toBeGreaterThan(0)
    expect(checkCss('</style><script>alert(1)</script>').errors.length).toBeGreaterThan(0)
    expect(checkCss('.a{color:red}}body{display:none').errors.length).toBeGreaterThan(0)
    expect(checkCss('.a{content:"\\3c"}').errors.length).toBeGreaterThan(0)
    expect(checkCss('.gq-card > .x { color: red }').errors).toEqual([])
  })
  it('自訂 CSS 被包進範圍，keyframes 拉到外層', () => {
    const out = scopeCss('@keyframes k{from{opacity:0}} .gq-card{animation:k 1s}', '.S')
    expect(out.startsWith('@keyframes k')).toBe(true)
    expect(out).toContain('.S{.gq-card{animation:k 1s}}')
  })
  it('顏色對比不足給警告，格式錯給錯誤', () => {
    expect(validateTheme({ preset: 'minimal', ink: '#eeeeee', scheme: 'light' }).warnings.length).toBeGreaterThan(0)
    expect(validateTheme({ preset: 'minimal', accent: 'red' }).errors.length).toBeGreaterThan(0)
    expect(validateTheme({ preset: 'nope' }).errors.length).toBeGreaterThan(0)
  })
  it('表單主題覆蓋活動主題', () => {
    expect(mergeTheme({ preset: 'exam', accent: '#112233' }, { preset: 'exam', density: 'compact' })).toMatchObject({ preset: 'exam', accent: '#112233', density: 'compact' })
    expect(mergeTheme({ preset: 'exam', accent: '#112233' }, { preset: 'night' })).toEqual({ preset: 'night' })
  })
  it('themeCss 只輸出有調整的變數', () => {
    expect(themeCss({ preset: 'minimal' }, '.S')).toBe('')
    expect(themeCss({ preset: 'minimal', accent: '#123456', scheme: 'light' }, '.S')).toContain('--red:#123456')
  })
})
