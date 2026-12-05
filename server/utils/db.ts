import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { HUANGJUAN_2027 } from '#shared/presets'
import type { Answers, FormSchema } from '#shared/schema'

let db: Database.Database | null = null

const MIGRATIONS: string[] = [
  `
  CREATE TABLE admins (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    pw_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    last_login_at TEXT
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    expires_at TEXT NOT NULL
  );
  CREATE TABLE forms (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    schema_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE submissions (
    id INTEGER PRIMARY KEY,
    form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    respondent_json TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX submissions_form ON submissions(form_id, id);
  CREATE TABLE items (
    id INTEGER PRIMARY KEY,
    submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    group_key TEXT NOT NULL,
    position INTEGER NOT NULL,
    data_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_by TEXT
  );
  CREATE INDEX items_form_group ON items(form_id, group_key, id);
  CREATE TABLE tabs (
    id INTEGER PRIMARY KEY,
    form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('responses','free')),
    group_key TEXT,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    meta_json TEXT NOT NULL DEFAULT '{}',
    UNIQUE (form_id, name)
  );
  CREATE TABLE cells (
    tab_id INTEGER NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
    row_ref TEXT NOT NULL,
    col_ref TEXT NOT NULL,
    raw TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_by TEXT,
    PRIMARY KEY (tab_id, row_ref, col_ref)
  );
  `
]

function migrate(conn: Database.Database) {
  const version = conn.pragma('user_version', { simple: true }) as number
  for (let i = version; i < MIGRATIONS.length; i++) {
    conn.transaction(() => {
      conn.exec(MIGRATIONS[i]!)
      conn.pragma(`user_version = ${i + 1}`)
    })()
  }
}

export function useDb(): Database.Database {
  if (db) return db
  const config = useRuntimeConfig()
  const file = path.resolve(String(config.databasePath || './data/gal-question.sqlite'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const conn = new Database(file)
  conn.pragma('journal_mode = WAL')
  conn.pragma('foreign_keys = ON')
  conn.pragma('busy_timeout = 5000')
  migrate(conn)
  db = conn
  seed(conn)
  return conn
}

/** 測試用：換成全新的記憶體資料庫 */
export function resetDbForTests(conn: Database.Database) {
  migrate(conn)
  conn.pragma('foreign_keys = ON')
  db = conn
}

function seed(conn: Database.Database) {
  const count = conn.prepare('SELECT COUNT(*) AS n FROM forms').get() as { n: number }
  if (count.n > 0) return
  const id = createForm(conn, 'huangjuan-2027', HUANGJUAN_2027)
  conn.prepare('UPDATE forms SET is_default = 1 WHERE id = ?').run(id)
  seedStatsTab(conn, id)
}

/**
 * 預設表單附一張「統計」分頁，示範公式怎麼引用回應分頁。
 * 題目分頁的欄位順序：A 編號、B 投稿時間、C 暱稱、D 所屬單元、E 作品名稱、F 題型、G 劇透程度、
 * H 題目、I 答案、J 註解、K 狀態、L 備註。
 */
function seedStatsTab(conn: Database.Database, formId: number) {
  const info = conn.prepare("INSERT INTO tabs (form_id, kind, name, position, meta_json) VALUES (?, 'free', '統計', 99, ?)")
    .run(formId, JSON.stringify({ rows: 40, cols: 8, widths: { 0: 170, 1: 96, 2: 96, 3: 96, 4: 96 } }))
  const tabId = Number(info.lastInsertRowid)
  const units = ['單元一 柚子社', '單元二 枕社', '單元三 Key 社', '總複習：廢萌', '總複習：劇情作', '其他單元*']
  const grid: string[][] = [['單元', '投稿題數', '已採用', '待審', '待修改']]
  units.forEach((u, i) => {
    const r = i + 2
    grid.push([
      u,
      `=COUNTIFS(題目!D:D,A${r},題目!K:K,"<>垃圾桶")`,
      `=COUNTIFS(題目!D:D,A${r},題目!K:K,"採用")`,
      `=COUNTIFS(題目!D:D,A${r},題目!K:K,"待審")`,
      `=COUNTIFS(題目!D:D,A${r},題目!K:K,"待修改")`
    ])
  })
  grid.push(['合計', '=SUM(B2:B7)', '=SUM(C2:C7)', '=SUM(D2:D7)', '=SUM(E2:E7)'])
  grid.push([])
  grid.push(['採用率', '=IF(B8=0,"",ROUND(C8/B8*100,1)&"%")'])
  grid.push([])
  grid.push(['這張表的格子都能改。公式寫法跟 Google 試算表一樣，例如 =COUNTIF(題目!K:K,"採用")；「其他單元*」的 * 代表任意文字。'])
  const insert = conn.prepare('INSERT INTO cells (tab_id, row_ref, col_ref, raw, updated_by) VALUES (?, ?, ?, ?, ?)')
  grid.forEach((row, r) => row.forEach((raw, c) => { if (raw) insert.run(tabId, String(r), String(c), raw, 'system') }))
}

/* ───────────── forms ───────────── */

export interface FormRow {
  id: number
  slug: string
  title: string
  schema: FormSchema
  status: 'open' | 'closed'
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

interface RawForm {
  id: number, slug: string, title: string, schema_json: string, status: 'open' | 'closed'
  is_default: number, created_at: string, updated_at: string
}

const toForm = (r: RawForm): FormRow => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  schema: JSON.parse(r.schema_json) as FormSchema,
  status: r.status,
  isDefault: r.is_default === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

export function createForm(conn: Database.Database, slug: string, schema: FormSchema): number {
  return conn.transaction(() => {
    const info = conn.prepare('INSERT INTO forms (slug, title, schema_json) VALUES (?, ?, ?)')
      .run(slug, schema.title, JSON.stringify(schema))
    const formId = Number(info.lastInsertRowid)
    syncResponseTabs(conn, formId, schema)
    return formId
  })()
}

export function getForm(id: number): FormRow | null {
  const r = useDb().prepare('SELECT * FROM forms WHERE id = ?').get(id) as RawForm | undefined
  return r ? toForm(r) : null
}

export function getFormBySlug(slug: string): FormRow | null {
  const r = useDb().prepare('SELECT * FROM forms WHERE slug = ?').get(slug) as RawForm | undefined
  return r ? toForm(r) : null
}

export function getDefaultForm(): FormRow | null {
  const r = useDb().prepare('SELECT * FROM forms WHERE is_default = 1 LIMIT 1').get() as RawForm | undefined
  return r ? toForm(r) : null
}

export function listForms() {
  const rows = useDb().prepare(`
    SELECT f.*,
      (SELECT COUNT(*) FROM submissions s WHERE s.form_id = f.id) AS submission_count,
      (SELECT MAX(created_at) FROM submissions s WHERE s.form_id = f.id) AS last_submission_at
    FROM forms f ORDER BY f.is_default DESC, f.updated_at DESC
  `).all() as (RawForm & { submission_count: number, last_submission_at: string | null })[]
  const counts = useDb().prepare(`
    SELECT form_id, group_key, COUNT(*) AS n FROM items WHERE status != 'trashed' GROUP BY form_id, group_key
  `).all() as { form_id: number, group_key: string, n: number }[]
  return rows.map((r) => {
    const form = toForm(r)
    return {
      id: form.id,
      slug: form.slug,
      title: form.title,
      kicker: form.schema.kicker ?? '',
      status: form.status,
      isDefault: form.isDefault,
      updatedAt: form.updatedAt,
      submissionCount: r.submission_count,
      lastSubmissionAt: r.last_submission_at,
      groups: form.schema.groups.map(g => ({
        key: g.key,
        title: g.title,
        count: counts.find(c => c.form_id === form.id && c.group_key === g.key)?.n ?? 0
      }))
    }
  })
}

/**
 * schema 改了之後，讓每個群組都有對應的回應分頁。
 * 群組改名時分頁一起改名，並把其他儲存格公式裡的舊分頁名稱換掉，免得公式變成 #REF!。
 */
export function syncResponseTabs(conn: Database.Database, formId: number, schema: FormSchema) {
  const tabs = conn.prepare("SELECT id, group_key, name FROM tabs WHERE form_id = ? AND kind = 'responses'")
    .all(formId) as { id: number, group_key: string, name: string }[]
  const maxPos = (conn.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM tabs WHERE form_id = ?').get(formId) as { p: number }).p
  let pos = maxPos + 1
  schema.groups.forEach((group) => {
    const existing = tabs.find(t => t.group_key === group.key)
    if (!existing) {
      const name = uniqueTabName(conn, formId, group.title)
      conn.prepare("INSERT INTO tabs (form_id, kind, group_key, name, position) VALUES (?, 'responses', ?, ?, ?)")
        .run(formId, group.key, name, pos++)
    } else if (existing.name !== group.title) {
      const name = uniqueTabName(conn, formId, group.title, existing.id)
      renameTab(conn, formId, existing.id, existing.name, name)
    }
  })
}

export function uniqueTabName(conn: Database.Database, formId: number, wanted: string, exceptId = 0): string {
  const base = wanted.replace(/[!'[\]:*?/\\]/g, '').trim().slice(0, 40) || '工作表'
  let name = base
  let n = 2
  while (conn.prepare('SELECT 1 FROM tabs WHERE form_id = ? AND name = ? AND id != ?').get(formId, name, exceptId)) {
    name = `${base} ${n++}`
  }
  return name
}

/** 分頁改名，同時改寫整份表單所有公式裡對它的參照 */
export function renameTab(conn: Database.Database, formId: number, tabId: number, oldName: string, newName: string) {
  conn.prepare('UPDATE tabs SET name = ? WHERE id = ?').run(newName, tabId)
  if (oldName === newName) return
  const cells = conn.prepare(`
    SELECT c.tab_id, c.row_ref, c.col_ref, c.raw FROM cells c JOIN tabs t ON t.id = c.tab_id
    WHERE t.form_id = ? AND c.raw LIKE '=%'
  `).all(formId) as { tab_id: number, row_ref: string, col_ref: string, raw: string }[]
  const update = conn.prepare('UPDATE cells SET raw = ? WHERE tab_id = ? AND row_ref = ? AND col_ref = ?')
  for (const cell of cells) {
    const next = replaceSheetRef(cell.raw, oldName, newName)
    if (next !== cell.raw) update.run(next, cell.tab_id, cell.row_ref, cell.col_ref)
  }
  // 回應分頁的整欄公式存在 meta 裡，一樣要改
  const metas = conn.prepare('SELECT id, meta_json FROM tabs WHERE form_id = ?').all(formId) as { id: number, meta_json: string }[]
  for (const t of metas) {
    const next = replaceSheetRef(t.meta_json, oldName, newName)
    if (next !== t.meta_json) conn.prepare('UPDATE tabs SET meta_json = ? WHERE id = ?').run(next, t.id)
  }
}

export function quoteSheet(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`
}

export function replaceSheetRef(text: string, oldName: string, newName: string): string {
  const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const quotedOld = `'${oldName.replace(/'/g, "''")}'`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const target = quoteSheet(newName)
  return text
    .replace(new RegExp(`${quotedOld}!`, 'g'), `${target}!`)
    .replace(new RegExp(`(^|[^A-Za-z0-9_'.])${escaped}!`, 'g'), `$1${target}!`)
}

/* ───────────── submissions ───────────── */

export function insertSubmission(formId: number, respondent: Answers, groups: Record<string, Answers[]>, source: string) {
  const conn = useDb()
  return conn.transaction(() => {
    const info = conn.prepare('INSERT INTO submissions (form_id, respondent_json, source) VALUES (?, ?, ?)')
      .run(formId, JSON.stringify(respondent), source)
    const submissionId = Number(info.lastInsertRowid)
    const insert = conn.prepare('INSERT INTO items (submission_id, form_id, group_key, position, data_json) VALUES (?, ?, ?, ?, ?)')
    let count = 0
    for (const [groupKey, list] of Object.entries(groups)) {
      list.forEach((answers, index) => {
        insert.run(submissionId, formId, groupKey, index, JSON.stringify(answers))
        count++
      })
    }
    return { submissionId, count }
  })()
}

export interface ItemRow {
  id: number
  submissionId: number
  groupKey: string
  createdAt: string
  respondent: Answers
  data: Answers
  status: string
  note: string
  updatedAt: string
  updatedBy: string | null
}

export function listItems(formId: number): ItemRow[] {
  const rows = useDb().prepare(`
    SELECT i.id, i.submission_id, i.group_key, i.data_json, i.status, i.note, i.updated_at, i.updated_by,
      s.created_at, s.respondent_json
    FROM items i JOIN submissions s ON s.id = i.submission_id
    WHERE i.form_id = ? ORDER BY i.id
  `).all(formId) as {
    id: number, submission_id: number, group_key: string, data_json: string, status: string, note: string
    updated_at: string, updated_by: string | null, created_at: string, respondent_json: string
  }[]
  return rows.map(r => ({
    id: r.id,
    submissionId: r.submission_id,
    groupKey: r.group_key,
    createdAt: r.created_at,
    respondent: JSON.parse(r.respondent_json) as Answers,
    data: JSON.parse(r.data_json) as Answers,
    status: r.status,
    note: r.note,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by
  }))
}
