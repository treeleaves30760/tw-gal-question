import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { HUANGJUAN_2027 } from '#shared/presets'
import type { Answers, FormSchema, MetaPair } from '#shared/schema'
import type { ThemeSpec } from '#shared/theme'

let db: Database.Database | null = null

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')"

type Migration = string | ((conn: Database.Database) => void)

const MIGRATIONS: Migration[] = [
  `
  CREATE TABLE admins (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    pw_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    last_login_at TEXT
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    expires_at TEXT NOT NULL
  );
  CREATE TABLE forms (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    schema_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    updated_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE TABLE submissions (
    id INTEGER PRIMARY KEY,
    form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    respondent_json TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW})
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
    updated_at TEXT NOT NULL DEFAULT (${NOW}),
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
    updated_at TEXT NOT NULL DEFAULT (${NOW}),
    updated_by TEXT,
    PRIMARY KEY (tab_id, row_ref, col_ref)
  );
  `,
  // v2：從「單一表單」變成「活動 → 多份表單」的平台；加上 API token 與上傳檔案
  (conn) => {
    conn.exec(`
      CREATE TABLE events (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        meta_json TEXT NOT NULL DEFAULT '[]',
        theme_json TEXT NOT NULL DEFAULT '{"preset":"minimal"}',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','archived')),
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (${NOW}),
        updated_at TEXT NOT NULL DEFAULT (${NOW})
      );
      CREATE TABLE forms_v2 (
        id INTEGER PRIMARY KEY,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        slug TEXT NOT NULL,
        title TEXT NOT NULL,
        schema_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','closed')),
        closes_at TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        legacy_slug TEXT,
        created_at TEXT NOT NULL DEFAULT (${NOW}),
        updated_at TEXT NOT NULL DEFAULT (${NOW}),
        UNIQUE (event_id, slug)
      );
    `)
    // 舊的每份表單各自變成一個活動；網址 /f/<舊代號> 之後會轉到 /<活動>/<表單>
    const old = conn.prepare('SELECT * FROM forms ORDER BY is_default DESC, id').all() as {
      id: number, slug: string, title: string, schema_json: string, status: string, is_default: number, created_at: string, updated_at: string
    }[]
    const insertEvent = conn.prepare('INSERT INTO events (id, slug, title, summary, meta_json, theme_json, status, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const insertForm = conn.prepare('INSERT INTO forms_v2 (id, event_id, slug, title, schema_json, status, position, legacy_slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)')
    old.forEach((f, i) => {
      const schema = JSON.parse(f.schema_json) as FormSchema
      const isExam = Boolean(schema.kicker?.includes('黃卷'))
      const eventTitle = schema.kicker ? (schema.kicker.includes('・') ? `${schema.kicker.replace('・', '（')}）` : schema.kicker) : f.title
      insertEvent.run(
        f.id, f.slug, eventTitle, '', JSON.stringify(schema.meta ?? []),
        JSON.stringify({ preset: isExam ? 'exam' : 'minimal' }), 'live', old.length - i, f.created_at, f.updated_at
      )
      if (isExam && !schema.labels) {
        schema.labels = { submit: '送出 {n} 題', done: '收到 {n} 筆，謝謝出題！', again: '再出一批', remove: '刪除這題', counter: '已出' }
      }
      insertForm.run(f.id, f.id, isExam ? 'questions' : 'main', f.title, JSON.stringify({ ...schema, version: 2 }), f.status, f.slug, f.created_at, f.updated_at)
    })
    conn.exec(`
      DROP TABLE forms;
      ALTER TABLE forms_v2 RENAME TO forms;
      CREATE INDEX forms_event ON forms(event_id, position);
      CREATE TABLE api_tokens (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        hint TEXT NOT NULL,
        admin_id INTEGER REFERENCES admins(id) ON DELETE CASCADE,
        event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
        scope TEXT NOT NULL CHECK (scope IN ('read','write')),
        created_at TEXT NOT NULL DEFAULT (${NOW}),
        last_used_at TEXT,
        expires_at TEXT,
        revoked_at TEXT
      );
      CREATE TABLE uploads (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('asset','attachment')),
        event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
        form_id INTEGER REFERENCES forms(id) ON DELETE CASCADE,
        field_key TEXT,
        submission_id INTEGER REFERENCES submissions(id) ON DELETE CASCADE,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        name TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT (${NOW})
      );
      CREATE INDEX uploads_pending ON uploads(kind, submission_id, created_at);
      CREATE INDEX uploads_submission ON uploads(submission_id);
    `)
  }
]

function migrate(conn: Database.Database) {
  const version = conn.pragma('user_version', { simple: true }) as number
  if (version >= MIGRATIONS.length) return
  // 重建資料表時要先關掉外鍵，否則 DROP TABLE 會連帶刪掉投稿
  conn.pragma('foreign_keys = OFF')
  try {
    for (let i = version; i < MIGRATIONS.length; i++) {
      conn.transaction(() => {
        const m = MIGRATIONS[i]!
        if (typeof m === 'string') conn.exec(m)
        else m(conn)
        const broken = conn.pragma('foreign_key_check') as unknown[]
        if (broken.length) throw new Error(`資料庫升級後外鍵不一致（${broken.length} 筆），已還原`)
        conn.pragma(`user_version = ${i + 1}`)
      })()
    }
  } finally {
    conn.pragma('foreign_keys = ON')
  }
}

export function dataDir() {
  const config = useRuntimeConfig()
  return path.dirname(path.resolve(String(config.databasePath || './data/gal-question.sqlite')))
}

export function useDb(): Database.Database {
  if (db) return db
  const config = useRuntimeConfig()
  const file = path.resolve(String(config.databasePath || './data/gal-question.sqlite'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const conn = new Database(file)
  conn.pragma('journal_mode = WAL')
  conn.pragma('busy_timeout = 5000')
  migrate(conn)
  conn.pragma('foreign_keys = ON')
  db = conn
  seed(conn)
  return conn
}

function seed(conn: Database.Database) {
  const count = conn.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }
  if (count.n > 0) return
  const eventId = addEvent(conn, {
    slug: 'huangjuan-2027',
    title: 'Galgame 評量卷（黃卷）',
    summary: '活動當天發的紙本評量卷，題目由群友徵集。寫好題目、答案、註解就能投稿。',
    meta: HUANGJUAN_2027.meta,
    theme: { preset: 'exam' },
    status: 'live'
  })
  const { theme: _theme, ...schema } = HUANGJUAN_2027
  const formId = createForm(conn, eventId, 'questions', schema, 'open')
  seedStatsTab(conn, formId)
}

/**
 * 黃卷表單附一張「統計」分頁，示範公式怎麼引用回應分頁。
 * 題目分頁的欄位順序：A 編號、B 投稿時間、C 暱稱、D 所屬單元、E 作品名稱、F 題型、G 劇透程度、
 * H 題目、I 答案、J 註解、K 狀態、L 備註。
 */
export function seedStatsTab(conn: Database.Database, formId: number) {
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

/* ───────────── events ───────────── */

export type EventStatus = 'draft' | 'live' | 'archived'
export interface EventRow {
  id: number
  slug: string
  title: string
  summary: string
  meta: MetaPair[]
  theme: ThemeSpec
  status: EventStatus
  position: number
  createdAt: string
  updatedAt: string
}
interface RawEvent {
  id: number, slug: string, title: string, summary: string, meta_json: string, theme_json: string
  status: EventStatus, position: number, created_at: string, updated_at: string
}
const toEvent = (r: RawEvent): EventRow => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  summary: r.summary,
  meta: JSON.parse(r.meta_json) as MetaPair[],
  theme: JSON.parse(r.theme_json) as ThemeSpec,
  status: r.status,
  position: r.position,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

export interface EventInput { slug: string, title: string, summary?: string, meta?: MetaPair[], theme?: ThemeSpec, status?: EventStatus }

export function addEvent(conn: Database.Database, e: EventInput): number {
  const pos = (conn.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM events').get() as { p: number }).p
  const info = conn.prepare('INSERT INTO events (slug, title, summary, meta_json, theme_json, status, position) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(e.slug, e.title, e.summary ?? '', JSON.stringify(e.meta ?? []), JSON.stringify(e.theme ?? { preset: 'minimal' }), e.status ?? 'draft', pos)
  return Number(info.lastInsertRowid)
}

export function getEvent(id: number): EventRow | null {
  const r = useDb().prepare('SELECT * FROM events WHERE id = ?').get(id) as RawEvent | undefined
  return r ? toEvent(r) : null
}
export function getEventBySlug(slug: string): EventRow | null {
  const r = useDb().prepare('SELECT * FROM events WHERE slug = ?').get(slug) as RawEvent | undefined
  return r ? toEvent(r) : null
}
export function listEvents(filter?: { statuses?: EventStatus[], ids?: number[] }): EventRow[] {
  let rows = (useDb().prepare('SELECT * FROM events ORDER BY position DESC, id DESC').all() as RawEvent[]).map(toEvent)
  if (filter?.statuses) rows = rows.filter(r => filter.statuses!.includes(r.status))
  if (filter?.ids) rows = rows.filter(r => filter.ids!.includes(r.id))
  return rows
}

/* ───────────── forms ───────────── */

export type FormStatus = 'draft' | 'open' | 'closed'
export interface FormRow {
  id: number
  eventId: number
  eventSlug: string
  slug: string
  title: string
  schema: FormSchema
  status: FormStatus
  closesAt: string | null
  position: number
  legacySlug: string | null
  createdAt: string
  updatedAt: string
}

interface RawForm {
  id: number, event_id: number, event_slug: string, slug: string, title: string, schema_json: string, status: FormStatus
  closes_at: string | null, position: number, legacy_slug: string | null, created_at: string, updated_at: string
}

const toForm = (r: RawForm): FormRow => ({
  id: r.id,
  eventId: r.event_id,
  eventSlug: r.event_slug,
  slug: r.slug,
  title: r.title,
  schema: JSON.parse(r.schema_json) as FormSchema,
  status: r.status,
  closesAt: r.closes_at,
  position: r.position,
  legacySlug: r.legacy_slug,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

/** 現在是否收件：狀態是 open 而且還沒過截止時間 */
export const isAccepting = (f: Pick<FormRow, 'status' | 'closesAt'>) => f.status === 'open' && (!f.closesAt || new Date(f.closesAt).getTime() > Date.now())

const FORM_SELECT = 'SELECT f.*, e.slug AS event_slug FROM forms f JOIN events e ON e.id = f.event_id'

export function createForm(conn: Database.Database, eventId: number, slug: string, schema: FormSchema, status: FormStatus = 'draft', closesAt: string | null = null): number {
  return conn.transaction(() => {
    const pos = (conn.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM forms WHERE event_id = ?').get(eventId) as { p: number }).p
    const info = conn.prepare('INSERT INTO forms (event_id, slug, title, schema_json, status, closes_at, position) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(eventId, slug, schema.title, JSON.stringify(schema), status, closesAt, pos)
    const formId = Number(info.lastInsertRowid)
    syncResponseTabs(conn, formId, schema)
    return formId
  })()
}

export function getForm(id: number): FormRow | null {
  const r = useDb().prepare(`${FORM_SELECT} WHERE f.id = ?`).get(id) as RawForm | undefined
  return r ? toForm(r) : null
}
export function getFormByPath(eventSlug: string, formSlug: string): FormRow | null {
  const r = useDb().prepare(`${FORM_SELECT} WHERE e.slug = ? AND f.slug = ?`).get(eventSlug, formSlug) as RawForm | undefined
  return r ? toForm(r) : null
}
export function getFormByLegacySlug(slug: string): FormRow | null {
  const r = useDb().prepare(`${FORM_SELECT} WHERE f.legacy_slug = ?`).get(slug) as RawForm | undefined
  return r ? toForm(r) : null
}
export function listEventForms(eventId: number): FormRow[] {
  return (useDb().prepare(`${FORM_SELECT} WHERE f.event_id = ? ORDER BY f.position, f.id`).all(eventId) as RawForm[]).map(toForm)
}

/** 後台列表用：每份表單的投稿數與各區塊筆數 */
export function formStats(formIds: number[]) {
  const out = new Map<number, { submissions: number, last: string | null, groups: Record<string, number> }>()
  if (!formIds.length) return out
  const marks = formIds.map(() => '?').join(',')
  const subs = useDb().prepare(`SELECT form_id, COUNT(*) AS n, MAX(created_at) AS last FROM submissions WHERE form_id IN (${marks}) GROUP BY form_id`)
    .all(...formIds) as { form_id: number, n: number, last: string }[]
  const items = useDb().prepare(`SELECT form_id, group_key, COUNT(*) AS n FROM items WHERE status != 'trashed' AND form_id IN (${marks}) GROUP BY form_id, group_key`)
    .all(...formIds) as { form_id: number, group_key: string, n: number }[]
  for (const id of formIds) out.set(id, { submissions: 0, last: null, groups: {} })
  for (const s of subs) Object.assign(out.get(s.form_id)!, { submissions: s.n, last: s.last })
  for (const i of items) out.get(i.form_id)!.groups[i.group_key] = i.n
  return out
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

export function insertSubmission(formId: number, respondent: Answers, groups: Record<string, Answers[]>, source: string, uploadIds: string[] = []) {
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
    // 上傳的附件認領到這份投稿；之後不會被當成孤兒清掉
    const claim = conn.prepare("UPDATE uploads SET submission_id = ? WHERE id = ? AND kind = 'attachment' AND form_id = ? AND submission_id IS NULL")
    for (const id of uploadIds) claim.run(submissionId, id, formId)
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

export function listItems(formId: number, filter: { group?: string, status?: string, since?: string, afterId?: number, limit?: number } = {}): ItemRow[] {
  const where = ['i.form_id = ?']
  const args: (string | number)[] = [formId]
  if (filter.group) { where.push('i.group_key = ?'); args.push(filter.group) }
  if (filter.status) { where.push('i.status = ?'); args.push(filter.status) }
  if (filter.since) { where.push('s.created_at >= ?'); args.push(filter.since) }
  if (filter.afterId) { where.push('i.id > ?'); args.push(filter.afterId) }
  const limit = filter.limit ? ` LIMIT ${Math.max(1, Math.min(5000, Math.trunc(filter.limit)))}` : ''
  const rows = useDb().prepare(`
    SELECT i.id, i.submission_id, i.group_key, i.data_json, i.status, i.note, i.updated_at, i.updated_by,
      s.created_at, s.respondent_json
    FROM items i JOIN submissions s ON s.id = i.submission_id
    WHERE ${where.join(' AND ')} ORDER BY i.id${limit}
  `).all(...args) as {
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
