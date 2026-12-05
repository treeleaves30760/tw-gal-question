import { zipSync, strToU8 } from 'fflate'
import { DetailedCellError } from 'hyperformula'
import { columnLetter } from '#shared/formula'
import type { Workbook, TabModel } from './workbook'

const esc = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // XML 1.0 不允許的控制字元
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

function download(name: string, data: Uint8Array | string, type: string) {
  const blob = new Blob([data as BlobPart], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const safeFile = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)

/** 目前分頁的計算結果存成 CSV（UTF-8 加 BOM，Excel 直接開不會亂碼） */
export function exportCsv(wb: Workbook, t: TabModel, filename: string) {
  const lines: string[] = []
  for (let r = 0; r < t.rowCount; r++) {
    const cells = t.columns.map((_, c) => {
      const v = wb.value(t, r, c)
      return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
    })
    if (t.tab.kind === 'free' && cells.every(c => c === '')) { lines.push(''); continue }
    lines.push(cells.join(','))
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  download(`${safeFile(filename)}-${safeFile(t.tab.name)}.csv`, `﻿${lines.join('\r\n')}\r\n`, 'text/csv;charset=utf-8')
}

/** Excel 分頁名稱最多 31 字，且不能有 []:*?/\ */
const sheetName = (s: string) => s.replace(/[[\]:*?/\\]/g, '').slice(0, 31) || 'Sheet'

/**
 * 整本活頁簿存成 XLSX：公式保留成公式（附上目前的計算結果），在 Excel、Numbers、Google 試算表打開都能繼續算。
 * 只用到最小的 SpreadsheetML 子集：inline string、公式、欄寬、凍結標題列、粗體標題。
 */
export function exportXlsx(wb: Workbook, filename: string) {
  const files: Record<string, Uint8Array> = {}
  const sheets = wb.tabs.map((t, i) => ({ t, name: sheetName(t.tab.name), file: `sheet${i + 1}.xml` }))

  for (const { t, file } of sheets) {
    const rows: string[] = []
    for (let r = 0; r < t.rowCount; r++) {
      const cells: string[] = []
      for (let c = 0; c < t.columns.length; c++) {
        const addr = { sheet: t.sheetId, row: r, col: c }
        const ref = `${columnLetter(c)}${r + 1}`
        const formula = wb.hf.getCellFormula(addr)
        const value = wb.hf.getCellValue(addr)
        const style = t.tab.kind === 'responses' && r === 0 ? ' s="1"' : ''
        if (formula) {
          const f = `<f>${esc(formula.slice(1))}</f>`
          if (typeof value === 'number') cells.push(`<c r="${ref}"${style}>${f}<v>${value}</v></c>`)
          else if (typeof value === 'boolean') cells.push(`<c r="${ref}" t="b"${style}>${f}<v>${value ? 1 : 0}</v></c>`)
          else if (value instanceof DetailedCellError) cells.push(`<c r="${ref}" t="e"${style}>${f}<v>${esc(value.value)}</v></c>`)
          else cells.push(`<c r="${ref}" t="str"${style}>${f}<v>${esc(String(value ?? ''))}</v></c>`)
        } else if (typeof value === 'number') {
          cells.push(`<c r="${ref}"${style}><v>${value}</v></c>`)
        } else if (value !== null && value !== undefined && value !== '') {
          cells.push(`<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(String(value))}</t></is></c>`)
        }
      }
      if (cells.length) rows.push(`<row r="${r + 1}">${cells.join('')}</row>`)
    }
    const cols = t.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${(c.width / 7).toFixed(1)}" customWidth="1"/>`).join('')
    const pane = t.tab.kind === 'responses'
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : ''
    files[`xl/worksheets/${file}`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}<cols>${cols}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`)
  }

  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map(s => `<Override PartName="/xl/worksheets/${s.file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`)
  files['_rels/.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  files['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`)
  files['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/${s.file}"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`)
  files['xl/styles.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`)

  const zip = zipSync(files, { level: 6 })
  const stamp = new Date().toISOString().slice(0, 10)
  download(`${safeFile(filename)}-${stamp}.xlsx`, zip, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
}
