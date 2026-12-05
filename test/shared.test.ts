import { describe, expect, it } from 'vitest'
import { HUANGJUAN_2027 } from '#shared/presets'
import { cleanText, displayAnswer, validateSchema, validateSubmission } from '#shared/schema'
import { columnLetter, normalizeFormula, shiftFormulaRows } from '#shared/formula'

const good = { unit: 'key', work: 'AIR', kind: 'fill', spoiler: 'none', question: '夏天的___', answer: '天空', note: 'OP' }

describe('validateSubmission', () => {
  it('收下完整的投稿', () => {
    const r = validateSubmission(HUANGJUAN_2027, { respondent: { nickname: ' 阿明 ' }, groups: { questions: [good], proposals: [], packaging: [] } })
    expect(r.ok).toBe(true)
    expect(r.clean.respondent.nickname).toBe('阿明')
  })
  it('標出缺的欄位與「其他」補充', () => {
    const r = validateSubmission(HUANGJUAN_2027, { respondent: {}, groups: { questions: [{ ...good, unit: 'other', note: '' }] } })
    expect(r.errors['respondent.nickname']).toBeTruthy()
    expect(r.errors['questions.0.note']).toBeTruthy()
    expect(r.errors['questions.0.unit__other']).toBeTruthy()
  })
  it('拒絕不存在的選項與超過上限的題數', () => {
    const r = validateSubmission(HUANGJUAN_2027, { respondent: { nickname: 'x' }, groups: { questions: Array(61).fill({ ...good, kind: 'essay' }) } })
    expect(r.errors.questions).toMatch(/最多/)
    expect(r.errors['questions.0.kind']).toBe('選項不存在')
  })
})

describe('cleanText', () => {
  it('去掉控制字元與雙向覆寫，但保留 ZWJ emoji', () => {
    expect(cleanText('a‮b\u0007c', false)).toBe('abc')
    expect(cleanText('👨‍👩', false)).toBe('👨‍👩')
    expect(cleanText('一\n二', false)).toBe('一 二')
  })
})

describe('displayAnswer', () => {
  it('其他選項顯示補充文字', () => {
    const unit = HUANGJUAN_2027.groups[0]!.fields[0]!
    expect(displayAnswer(unit, { unit: 'other', unit__other: 'Navel' })).toBe('其他單元：Navel')
    expect(displayAnswer(unit, { unit: 'yuzusoft' })).toBe('單元一 柚子社')
  })
})

describe('validateSchema', () => {
  it('預設表單本身是合法的', () => {
    expect(validateSchema(HUANGJUAN_2027).ok).toBe(true)
  })
  it('擋下重複的欄位代號', () => {
    const bad = structuredClone(HUANGJUAN_2027)
    bad.groups[0]!.fields[1]!.key = 'unit'
    expect(validateSchema(bad).ok).toBe(false)
  })
})

describe('formula helpers', () => {
  it('幫中文分頁名稱補引號，字串裡的不動', () => {
    expect(normalizeFormula('=COUNTIF(題目!K:K,"題目!")', ['題目', '統計'])).toBe('=COUNTIF(\'題目\'!K:K,"題目!")')
    expect(normalizeFormula("='題目'!A1", ['題目'])).toBe("='題目'!A1")
    expect(normalizeFormula('=大題目!A1', ['題目'])).toBe('=大題目!A1')
  })
  it('整欄公式依列號位移，$ 鎖定的不動', () => {
    expect(shiftFormulaRows('=LEN(H2)&$A$1&B$2', 2, 7)).toBe('=LEN(H7)&$A$1&B$2')
    expect(shiftFormulaRows('=SUM(D:D)+"A2"', 2, 9)).toBe('=SUM(D:D)+"A2"')
    expect(shiftFormulaRows("='題目'!C2", 2, 4)).toBe("='題目'!C4")
  })
  it('欄位字母', () => {
    expect([0, 25, 26, 51, 52].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA'])
  })
})
