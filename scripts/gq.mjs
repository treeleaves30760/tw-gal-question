#!/usr/bin/env node
/**
 * gq：Gal同好會徵集平台的指令工具（給人用，也給 AI 助手用）。
 * 不需要安裝任何套件，Node 18 以上即可。
 *
 * 環境變數：
 *   GQ_URL    平台網址，例如 https://example.com
 *   GQ_TOKEN  後台「API」頁建立的 token（gq_ 開頭）
 *
 * 執行 `node scripts/gq.mjs help` 看所有指令。
 */
import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'

const HELP = `用法：node scripts/gq.mjs <指令> [參數]

查詢
  whoami                                確認連線與 token 權限
  format                                表單格式說明（題型、條件、主題、範本）
  events                                列出活動與表單
  event <活動>                           活動詳細
  pull <活動> <表單> [--out 檔名]          下載表單（含 schema），可以改完再 push
  responses <活動> <表單> [--group g] [--status s] [--csv] [--out 檔名]
  summary <活動> <表單>                   每一題的統計

修改（需要 write 權限）
  validate <檔案>                        只檢查表單檔或 schema，不存檔
  event-push <檔案>                      建立或更新活動（檔案有 slug、title、summary、meta、theme、status）
  push <活動> <檔案> [--slug 代號] [--status draft|open|closed]
                                        建立或更新表單；檔案可以是 { slug, status, closesAt, schema } 或單純的 schema
  status <活動> <表單> <draft|open|closed>  改表單狀態
  event-status <活動> <draft|live|archived>
  upload <圖片> [--event 活動]            上傳圖片素材，回傳 id（放進 theme.cover 或 image 欄位）
  review <回應編號> [--status s] [--note 文字]  改審稿狀態或備註

共通選項
  --json   原樣輸出伺服器回應
`

const argv = process.argv.slice(2)
const flags = {}
const args = []
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a.startsWith('--')) {
    const key = a.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) flags[key] = true
    else { flags[key] = next; i++ }
  } else args.push(a)
}
const [cmd, ...rest] = args

const BASE = (process.env.GQ_URL || '').replace(/\/$/, '')
const TOKEN = process.env.GQ_TOKEN || ''

function die(msg, code = 1) {
  process.stderr.write(`${msg}\n`)
  process.exit(code)
}

async function api(method, path, body, { raw = false, form = null } = {}) {
  if (!BASE) die('請先設定 GQ_URL（平台網址），例如 export GQ_URL=https://example.com')
  if (!TOKEN) die('請先設定 GQ_TOKEN（到後台「API」頁建立）')
  const headers = { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' }
  let payload
  if (form) payload = form
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  let res
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body: payload })
  } catch (e) {
    die(`連不上 ${BASE}：${e.message}`)
  }
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) {
    const msg = data?.message || data?.statusMessage || text || res.statusText
    process.stderr.write(`錯誤 ${res.status}：${msg}\n`)
    const issues = data?.data?.errors
    if (Array.isArray(issues)) for (const e of issues) process.stderr.write(`  ✗ ${e.path ? `${e.path}：` : ''}${e.message}\n`)
    const warns = data?.data?.warnings
    if (Array.isArray(warns)) for (const w of warns) process.stderr.write(`  ! ${w.path ? `${w.path}：` : ''}${w.message}\n`)
    process.exit(2)
  }
  return raw ? text : data
}

const enc = encodeURIComponent
const out = (data) => process.stdout.write(`${typeof data === 'string' ? data : JSON.stringify(data, null, 2)}\n`)
function need(n, usage) { if (rest.length < n) die(`用法：node scripts/gq.mjs ${usage}`) }
async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch (e) { die(`讀不到 ${file}：${e.message}`) }
}
function printWarnings(w) {
  if (Array.isArray(w) && w.length) for (const x of w) process.stderr.write(`  ! ${x.path ? `${x.path}：` : ''}${x.message}\n`)
}
const formPath = (ev, f) => `/api/v1/events/${enc(ev)}/forms/${enc(f)}`

function toCsv(items) {
  const cols = new Map()
  const add = k => { if (!cols.has(k)) cols.set(k, k) }
  for (const k of ['id', 'createdAt', 'group', 'statusLabel', 'note']) add(k)
  for (const it of items) {
    for (const k of Object.keys(it.respondent)) add(`respondent.${k}`)
    for (const k of Object.keys(it.answers)) add(`answers.${k}`)
  }
  const get = (it, k) => {
    if (k.startsWith('respondent.')) return it.respondent[k.slice(11)] ?? ''
    if (k.startsWith('answers.')) return it.answers[k.slice(8)] ?? ''
    return it[k] ?? ''
  }
  const esc = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  return [[...cols.keys()].map(esc).join(','), ...items.map(it => [...cols.keys()].map(k => esc(get(it, k))).join(','))].join('\n')
}

switch (cmd) {
  case 'whoami': {
    const d = await api('GET', '/api/v1')
    if (flags.json) out(d)
    else out(`已連上 ${BASE}\ntoken「${d.token.name}」：${d.token.scope === 'write' ? '讀寫' : '唯讀'}，範圍：${d.token.event ?? '所有活動'}`)
    break
  }
  case 'format': out(await api('GET', '/api/v1/format')); break
  case 'events': {
    const list = await api('GET', '/api/v1/events')
    if (flags.json) { out(list); break }
    if (!list.length) { out('還沒有活動'); break }
    for (const e of list) {
      out(`${e.slug}  ${e.title}  [${e.status}]  ${e.url}`)
      for (const f of e.forms) out(`  └ ${f.slug}  ${f.title}  [${f.status}${f.status === 'open' && !f.accepting ? '，已過截止' : ''}]  ${f.submissions} 份回應  ${f.url}`)
    }
    break
  }
  case 'event': need(1, 'event <活動>'); out(await api('GET', `/api/v1/events/${enc(rest[0])}`)); break
  case 'pull': {
    need(2, 'pull <活動> <表單>')
    const f = await api('GET', formPath(rest[0], rest[1]))
    const file = { slug: f.slug, status: f.status, closesAt: f.closesAt, schema: f.schema }
    if (flags.out) { await writeFile(flags.out, `${JSON.stringify(file, null, 2)}\n`); out(`已存到 ${flags.out}`) } else out(file)
    break
  }
  case 'responses': {
    need(2, 'responses <活動> <表單>')
    const q = new URLSearchParams()
    if (flags.group) q.set('group', flags.group)
    if (flags.status) q.set('status', flags.status)
    const items = []
    let after = 0
    for (;;) {
      if (after) q.set('after', String(after))
      const page = await api('GET', `${formPath(rest[0], rest[1])}/responses?${q}`)
      items.push(...page.items)
      if (!page.next) break
      after = page.next
    }
    const text = flags.csv ? toCsv(items) : JSON.stringify(items, null, 2)
    if (flags.out) { await writeFile(flags.out, `${text}\n`); out(`${items.length} 筆，已存到 ${flags.out}`) } else out(text)
    break
  }
  case 'summary': need(2, 'summary <活動> <表單>'); out(await api('GET', `${formPath(rest[0], rest[1])}/summary`)); break
  case 'validate': {
    need(1, 'validate <檔案>')
    const doc = await readJson(rest[0])
    const schema = doc.schema ?? doc
    const r = await api('POST', '/api/v1/validate', { schema })
    if (flags.json) { out(r); break }
    for (const e of r.errors) process.stderr.write(`  ✗ ${e.path ? `${e.path}：` : ''}${e.message}\n`)
    printWarnings(r.warnings)
    out(r.ok ? `通過檢查（${r.warnings.length} 個提醒）` : `有 ${r.errors.length} 個錯誤`)
    process.exit(r.ok ? 0 : 3)
  }
  case 'event-push': {
    need(1, 'event-push <檔案>')
    const doc = await readJson(rest[0])
    if (!doc.slug) die('活動檔需要 slug')
    const list = await api('GET', '/api/v1/events')
    const exists = list.some(e => e.slug === doc.slug)
    const r = exists ? await api('PATCH', `/api/v1/events/${enc(doc.slug)}`, doc) : await api('POST', '/api/v1/events', doc)
    printWarnings(r.warnings)
    out(flags.json ? r : `${exists ? '已更新' : '已建立'}活動 ${r.slug}（${r.status}）：${r.url}`)
    break
  }
  case 'push': {
    need(2, 'push <活動> <檔案> [--slug 代號]')
    const doc = await readJson(rest[1])
    const wrapped = doc.schema !== undefined
    const schema = wrapped ? doc.schema : doc
    const slug = flags.slug || (wrapped ? doc.slug : undefined)
    if (!slug) die('需要表單代號：檔案裡寫 slug，或加 --slug')
    const body = { schema }
    const status = flags.status || (wrapped ? doc.status : undefined)
    if (status) body.status = status
    if (wrapped && doc.closesAt !== undefined) body.closesAt = doc.closesAt
    const ev = await api('GET', `/api/v1/events/${enc(rest[0])}`)
    const exists = ev.forms.some(f => f.slug === slug)
    const r = exists
      ? await api('PATCH', formPath(rest[0], slug), body)
      : await api('POST', `/api/v1/events/${enc(rest[0])}/forms`, { slug, ...body })
    printWarnings(r.warnings)
    out(flags.json ? r : `${exists ? '已更新' : '已建立'}表單 ${r.event}/${r.slug}（${r.status}）\n  表單頁：${r.url}\n  後台：${r.adminUrl}`)
    break
  }
  case 'status': {
    need(3, 'status <活動> <表單> <draft|open|closed>')
    const r = await api('PATCH', formPath(rest[0], rest[1]), { status: rest[2] })
    out(flags.json ? r : `${r.event}/${r.slug} 現在是 ${r.status}${r.status === 'open' && !r.accepting ? '（但已過截止時間）' : ''}`)
    break
  }
  case 'event-status': {
    need(2, 'event-status <活動> <draft|live|archived>')
    const r = await api('PATCH', `/api/v1/events/${enc(rest[0])}`, { status: rest[1] })
    out(flags.json ? r : `${r.slug} 現在是 ${r.status}`)
    break
  }
  case 'upload': {
    need(1, 'upload <圖片> [--event 活動]')
    let buf
    try { buf = await readFile(rest[0]) } catch (e) { die(`讀不到 ${rest[0]}：${e.message}`) }
    const form = new FormData()
    form.append('file', new Blob([buf]), basename(rest[0]))
    if (flags.event) form.append('event', String(flags.event))
    const r = await api('POST', '/api/v1/assets', undefined, { form })
    out(flags.json ? r : `已上傳 ${r.name}（${r.width ?? '?'}×${r.height ?? '?'}）\n  id：${r.id}\n  網址：${BASE}${r.url}`)
    break
  }
  case 'review': {
    need(1, 'review <回應編號> [--status s] [--note 文字]')
    const body = {}
    if (flags.status) body.status = flags.status
    if (typeof flags.note === 'string') body.note = flags.note
    if (!Object.keys(body).length) die('要給 --status 或 --note')
    const r = await api('PATCH', `/api/v1/items/${enc(rest[0])}`, body)
    out(flags.json ? r : `#${r.id} → ${r.statusLabel}${r.note ? `（備註：${r.note}）` : ''}`)
    break
  }
  case undefined: case 'help': case '-h': out(HELP); break
  default: die(`沒有「${cmd}」這個指令\n\n${HELP}`)
}
