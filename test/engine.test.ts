import { describe, expect, it } from 'vitest'
import { FormulaEngine, CellError, type Scalar } from '#shared/sheet'
import { normalizeFormula } from '#shared/formula'

const T = (s: string) => `'${s}`

/** 一個跟正式資料很像的小活頁簿：題目分頁＋統計分頁 */
function book() {
  const 題目 = [
    ['編號', '投稿時間', '暱稱', '所屬單元', '作品名稱', '題型', '劇透程度', '題目', '答案', '註解', '狀態', '備註'],
    [1, T('2026-12-05 14:55'), T('阿明'), T('單元一 柚子社'), T('千戀＊萬花'), T('選擇'), T('無'), T('誰？'), T('芳乃'), T('x'), '採用', null],
    [2, T('2026-12-05 15:10'), T('小橘'), T('單元一 柚子社'), T('RIDDLE JOKER'), T('填空'), T('輕微'), T('___'), T('茉優'), T('y'), '待審', null],
    [3, T('2026-12-06 09:00'), T('阿明'), T('單元三 Key 社'), T('AIR'), T('是非'), T('無'), T('對嗎'), T('對'), T('z'), '採用', null],
    [4, T('2026-12-06 10:30'), T('Rin'), T('其他單元：喵'), T('Sakura'), T('簡答'), T('重度'), T('為何'), T('因為'), T('w'), '垃圾桶', null]
  ]
  const e = FormulaEngine.buildFromSheets({ 題目, 統計: [[]] })
  const sheet = e.getSheetId('統計')!
  const calc = (f: string) => e.calculate(normalizeFormula(f, ['題目', '統計']), sheet)
  return { e, calc, sheet }
}
const code = (v: Scalar) => (v instanceof CellError ? v.value : v)

describe('公式引擎：基本運算', () => {
  const { calc } = book()
  it('四則、次方、百分比、優先順序', () => {
    expect(calc('=1+2*3')).toBe(7)
    expect(calc('=(1+2)*3')).toBe(9)
    expect(calc('=-2^2')).toBe(4)
    expect(calc('=2^3^2')).toBe(64)
    expect(calc('=50%*10')).toBe(5)
    expect(calc('=0.1+0.2=0.3')).toBe(true)
  })
  it('文字串接與比較（不分大小寫）', () => {
    expect(calc('="第"&3&"題"')).toBe('第3題')
    expect(calc('="abc"="ABC"')).toBe(true)
    expect(calc('=1<"a"')).toBe(true)
    expect(calc('="He said ""hi"""')).toBe('He said "hi"')
  })
  it('錯誤值', () => {
    expect(code(calc('=1/0'))).toBe('#DIV/0!')
    expect(code(calc('="a"+1'))).toBe('#VALUE!')
    expect(code(calc('=NOPE(1)'))).toBe('#NAME?')
    expect(code(calc('=abc'))).toBe('#NAME?')
    expect(code(calc('=不存在!A1'))).toBe('#REF!')
    expect(code(calc('=SUM(1,'))).toBe('#ERROR!')
    expect(code(calc('=IFERROR(1/0,"x")'))).toBe('x')
    expect(code(calc('=ISNA(#N/A)'))).toBe(true)
  })
  it('全形標點會被轉成半形', () => {
    expect(calc('=SUM（1，2）')).toBe(3)
    expect(calc('=COUNTA（題目！C2:C9）')).toBe(4)
  })
})

describe('公式引擎：統計分頁會用到的寫法', () => {
  const { calc } = book()
  it('跨分頁 COUNTIF／COUNTIFS，含萬用字元與不等於', () => {
    expect(calc('=COUNTIF(題目!K:K,"採用")')).toBe(2)
    expect(calc('=COUNTIFS(題目!D:D,"單元一 柚子社",題目!K:K,"<>垃圾桶")')).toBe(2)
    expect(calc('=COUNTIF(題目!D:D,"其他單元*")')).toBe(1)
    expect(calc('=COUNTIF(題目!A:A,">2")')).toBe(2)
    expect(calc("=COUNTIF('題目'!C:C,\"阿明\")")).toBe(2)
    expect(calc('=COUNTIF(題目!E:E,"千戀*")')).toBe(1)
    expect(calc('=COUNTIF(題目!E:E,"?IR")')).toBe(1)
    expect(calc('=COUNTIF(題目!L:L,"")')).toBe(4)
  })
  it('採用率', () => {
    expect(calc('=IF(4=0,"",ROUND(2/3*100,1)&"%")')).toBe('66.7%')
  })
  it('不重複人數、陣列運算', () => {
    expect(calc('=COUNTUNIQUE(題目!C2:C9)')).toBe(3)
    expect(calc('=COUNTA(UNIQUE(題目!C2:C5))')).toBe(3)
    expect(calc('=SUMPRODUCT((題目!C2:C5="阿明")*(題目!K2:K5="採用"))')).toBe(2)
    expect(calc('=SUMPRODUCT(LEN(題目!I2:I5))')).toBe(7)
    expect(calc('=SUM(IF(題目!K2:K5="採用",1,0))')).toBe(2)
    expect(calc('=ROWS(FILTER(題目!A2:A5,題目!G2:G5="無"))')).toBe(2)
  })
  it('查找', () => {
    expect(calc('=VLOOKUP(3,題目!A:E,5,FALSE)')).toBe('AIR')
    expect(calc('=INDEX(題目!E:E,MATCH("小橘",題目!C:C,0))')).toBe('RIDDLE JOKER')
    expect(calc('=XLOOKUP("rin",題目!C2:C5,題目!B2:B5)')).toBe('2026-12-06 10:30')
    expect(calc('=XLOOKUP("無此人",題目!C2:C5,題目!B2:B5,"—")')).toBe('—')
    expect(code(calc('=VLOOKUP(99,題目!A:E,2,FALSE)'))).toBe('#N/A')
  })
  it('文字與日期函數（中文以字為單位）', () => {
    expect(calc('=LEN("千戀＊萬花")')).toBe(5)
    expect(calc('=TRIM("　 甲   乙　丙　")')).toBe('甲 乙　丙')
    expect(calc('=TRIM("　   ")')).toBe('')
    expect(calc('=LEFT("千戀＊萬花",2)&RIGHT("abc")')).toBe('千戀c')
    expect(calc('=MID("單元一 柚子社",5,3)')).toBe('柚子社')
    expect(calc('=FIND("柚",題目!D2)')).toBe(5)
    expect(calc('=SUBSTITUTE("a-b-c","-","/",2)')).toBe('a-b/c')
    expect(calc('=TEXTJOIN("、",TRUE,題目!C2:C5)')).toBe('阿明、小橘、阿明、Rin')
    expect(calc('=YEAR(題目!B2)*100+MONTH(題目!B2)')).toBe(202612)
    expect(calc('=TEXT(題目!B3,"yyyy/mm/dd hh:mm")')).toBe('2026/12/05 15:10')
    expect(calc('=TEXT(DATE(2027,2,19),"m月d日 ddd")')).toBe('2月19日 週五')
    expect(calc('=TEXT(1234.567,"#,##0.0")')).toBe('1,234.6')
    expect(calc('=TEXT(0.256,"0%")')).toBe('26%')
    expect(calc('=DAYS("2027-02-19","2026-12-05")')).toBe(76)
    expect(calc('=REGEXMATCH(題目!E3,"^RIDDLE")')).toBe(true)
  })
  it('四捨五入與餘數照 Excel 規則', () => {
    expect(calc('=ROUND(2.5,0)')).toBe(3)
    expect(calc('=ROUND(-2.5,0)')).toBe(-3)
    expect(calc('=ROUND(1.005,2)')).toBe(1.01)
    expect(calc('=ROUND(1234,-2)')).toBe(1200)
    expect(calc('=MOD(-3,2)')).toBe(1)
  })
  it('參數數量錯誤會說明', () => {
    const v = calc('=IF()')
    expect(v).toBeInstanceOf(CellError)
    expect((v as CellError).message).toMatch(/IF 需要/)
  })
})

describe('公式引擎：儲存格與重算', () => {
  it('改了格子，依賴它的公式跟著變', () => {
    const e = FormulaEngine.buildFromSheets({ S: [[1, 2, '=A1+B1']] })
    const s = e.getSheetId('S')!
    expect(e.getCellValue({ sheet: s, row: 0, col: 2 })).toBe(3)
    e.setCellContents({ sheet: s, row: 0, col: 0 }, [[10]])
    expect(e.getCellValue({ sheet: s, row: 0, col: 2 })).toBe(12)
    expect(e.getCellFormula({ sheet: s, row: 0, col: 2 })).toBe('=A1+B1')
    expect(e.doesCellHaveFormula({ sheet: s, row: 0, col: 0 })).toBe(false)
  })
  it('輸入字面值：數字、百分比、布林、以單引號強制文字', () => {
    const e = FormulaEngine.buildFromSheets({ S: [['12', '5%', 'true', "'007", '=', '2027-02-19']] })
    const v = (c: number) => e.getCellValue({ sheet: 0, row: 0, col: c })
    expect([v(0), v(1), v(2), v(3), v(4), v(5)]).toEqual([12, 0.05, true, '007', '=', '2027-02-19'])
    expect(e.getCellSerialized({ sheet: 0, row: 0, col: 3 })).toBe("'007")
  })
  it('循環參照回傳 #CYCLE!，不會當掉', () => {
    const e = FormulaEngine.buildFromSheets({ S: [['=B1', '=A1', '=C1+1']] })
    expect(code(e.getCellValue({ sheet: 0, row: 0, col: 0 }))).toBe('#CYCLE!')
    expect(code(e.getCellValue({ sheet: 0, row: 0, col: 2 }))).toBe('#CYCLE!')
  })
  it('很長的參照鏈（累計欄）也算得出來', () => {
    const rows: (number | string)[][] = [[1]]
    for (let r = 2; r <= 20000; r++) rows.push([`=A${r - 1}+1`])
    const e = FormulaEngine.buildFromSheets({ S: rows })
    expect(e.getCellValue({ sheet: 0, row: 19999, col: 0 })).toBe(20000)
  })
  it('ROW()、COLUMN() 與整欄範圍只算到有資料的列', () => {
    const e = FormulaEngine.buildFromSheets({ S: [[1], [2], [3], ['=ROW()*10+COLUMN()', '=SUM(A:A)']] })
    expect(e.getCellValue({ sheet: 0, row: 3, col: 0 })).toBe(41)
    expect(e.getCellValue({ sheet: 0, row: 3, col: 1 })).toBe(47)
    e.setCellContents({ sheet: 0, row: 0, col: 0 }, [['=SUM(A:A)']])
    expect(code(e.getCellValue({ sheet: 0, row: 0, col: 0 }))).toBe('#CYCLE!')
  })
})
