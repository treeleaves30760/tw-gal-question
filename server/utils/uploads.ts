import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { createError, getRequestHeader, readMultipartFormData, setResponseHeaders, type H3Event } from 'h3'
import type { FileAccept } from '#shared/schema'

/**
 * 上傳檔案。兩種：
 * - asset：主辦上傳的素材（封面、表單裡的圖片），公開，網址 /api/assets/<id>
 * - attachment：填表的人上傳的附件，只有後台與 API 看得到；送出投稿前是「待認領」，24 小時沒認領就清掉
 *
 * 只收圖片（PNG、JPEG、GIF、WebP）與 PDF，一律看檔案開頭的位元組判斷種類，不相信副檔名與 Content-Type。
 * 不收 SVG（裡面可以藏 script）。
 */

export interface UploadRow {
  id: string
  kind: 'asset' | 'attachment'
  event_id: number | null
  form_id: number | null
  field_key: string | null
  submission_id: number | null
  mime: string
  size: number
  sha256: string
  name: string
  width: number | null
  height: number | null
  created_by: string | null
  created_at: string
}

const SIGNATURES: { mime: string, test: (b: Buffer) => boolean, kind: 'image' | 'document' }[] = [
  { mime: 'image/png', kind: 'image', test: b => b.length > 8 && b.readUInt32BE(0) === 0x89504E47 && b.readUInt32BE(4) === 0x0D0A1A0A },
  { mime: 'image/jpeg', kind: 'image', test: b => b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF },
  { mime: 'image/gif', kind: 'image', test: b => b.length > 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1')) },
  { mime: 'image/webp', kind: 'image', test: b => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { mime: 'application/pdf', kind: 'document', test: b => b.length > 5 && b.subarray(0, 5).toString('latin1') === '%PDF-' }
]

export function sniff(buf: Buffer) {
  return SIGNATURES.find(s => s.test(buf)) ?? null
}

export function accepts(accept: FileAccept, kind: 'image' | 'document') {
  return accept === 'any' || accept === kind
}

/** 讀圖片寬高（讀不到就回 null，不影響上傳） */
export function imageSize(buf: Buffer, mime: string): { width: number, height: number } | null {
  try {
    if (mime === 'image/png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
    if (mime === 'image/gif') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
    if (mime === 'image/webp') {
      const chunk = buf.subarray(12, 16).toString('latin1')
      if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) }
      if (chunk === 'VP8L') { const b = buf.readUInt32LE(21); return { width: (b & 0x3FFF) + 1, height: ((b >> 14) & 0x3FFF) + 1 } }
      if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3FFF, height: buf.readUInt16LE(28) & 0x3FFF }
    }
    if (mime === 'image/jpeg') {
      let i = 2
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xFF) { i++; continue }
        const marker = buf[i + 1]!
        const len = buf.readUInt16BE(i + 2)
        if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) }
        }
        i += 2 + len
      }
    }
  } catch { /* 壞檔就不要尺寸 */ }
  return null
}

export const newUploadId = () => randomBytes(18).toString('base64url')

export function uploadDir() {
  return path.join(dataDir(), 'uploads')
}
function filePath(id: string) {
  return path.join(uploadDir(), id.slice(0, 2), id)
}

/** 檔名只留可以顯示的部分 */
export function cleanFileName(name: string | undefined, mime: string) {
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'application/pdf': '.pdf' }[mime] ?? ''
  let base = String(name ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001F\u007F]/g, '').replace(/\.[A-Za-z0-9]{1,5}$/, '').trim().slice(0, 80)
  if (!base) base = 'file'
  return base + ext
}

function quotaBytes() {
  const mb = Number(useRuntimeConfig().uploadQuotaMb)
  return (Number.isFinite(mb) && mb > 0 ? mb : 1500) * 1024 * 1024
}

/**
 * 讀進 multipart 表單裡的單一檔案。先看 Content-Length 擋掉超大的請求，
 * 沒有 Content-Length（分段傳輸）一律拒收，避免把整個大檔讀進記憶體。
 */
export async function readSingleFile(event: H3Event, maxBytes: number) {
  const length = Number(getRequestHeader(event, 'content-length'))
  if (!Number.isFinite(length) || length <= 0) throw createError({ statusCode: 411, message: '上傳需要 Content-Length' })
  if (length > maxBytes + 64 * 1024) throw createError({ statusCode: 413, message: `檔案太大，上限 ${Math.round(maxBytes / 1024 / 1024)} MB` })
  const parts = await readMultipartFormData(event)
  const file = parts?.find(p => p.name === 'file' && p.filename !== undefined)
  if (!file) throw createError({ statusCode: 400, message: '沒有收到檔案（欄位名稱要是 file）' })
  if (file.data.length > maxBytes) throw createError({ statusCode: 413, message: `檔案太大，上限 ${Math.round(maxBytes / 1024 / 1024)} MB` })
  if (!file.data.length) throw createError({ statusCode: 400, message: '檔案是空的' })
  const fields = Object.fromEntries((parts ?? []).filter(p => p.filename === undefined && p.name).map(p => [p.name!, p.data.toString('utf8').slice(0, 200)]))
  return { data: file.data, filename: file.filename, fields }
}

export function storeUpload(input: {
  data: Buffer, filename?: string, kind: 'asset' | 'attachment', accept: FileAccept
  eventId?: number | null, formId?: number | null, fieldKey?: string | null, createdBy?: string | null
}) {
  const sig = sniff(input.data)
  if (!sig) throw createError({ statusCode: 415, message: '只收 PNG、JPEG、GIF、WebP 圖片或 PDF' })
  if (!accepts(input.accept, sig.kind)) {
    throw createError({ statusCode: 415, message: input.accept === 'image' ? '這一欄只收圖片' : '這一欄只收 PDF' })
  }
  const db = useDb()
  const used = (db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM uploads').get() as { n: number }).n
  if (used + input.data.length > quotaBytes()) throw createError({ statusCode: 507, message: '伺服器的檔案空間滿了，請通知主辦' })

  const id = newUploadId()
  const file = filePath(id)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, input.data, { mode: 0o600 })
  const size = sig.kind === 'image' ? imageSize(input.data, sig.mime) : null
  const row = {
    id,
    kind: input.kind,
    event_id: input.eventId ?? null,
    form_id: input.formId ?? null,
    field_key: input.fieldKey ?? null,
    mime: sig.mime,
    size: input.data.length,
    sha256: createHash('sha256').update(input.data).digest('hex'),
    name: cleanFileName(input.filename, sig.mime),
    width: size?.width ?? null,
    height: size?.height ?? null,
    created_by: input.createdBy ?? null
  }
  try {
    db.prepare(`INSERT INTO uploads (id, kind, event_id, form_id, field_key, mime, size, sha256, name, width, height, created_by)
      VALUES (@id, @kind, @event_id, @form_id, @field_key, @mime, @size, @sha256, @name, @width, @height, @created_by)`).run(row)
  } catch (e) {
    fs.rmSync(file, { force: true })
    throw e
  }
  return publicUpload({ ...row, submission_id: null, created_at: new Date().toISOString() })
}

export function getUpload(id: string): UploadRow | null {
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(id)) return null
  return (useDb().prepare('SELECT * FROM uploads WHERE id = ?').get(id) as UploadRow | undefined) ?? null
}

export function publicUpload(r: UploadRow) {
  return { id: r.id, kind: r.kind, name: r.name, mime: r.mime, size: r.size, width: r.width, height: r.height, createdAt: r.created_at }
}

/** 把檔案送出去：一律 nosniff，並用沙盒 CSP 隔離 PDF 之類可以帶腳本的格式 */
export function sendUpload(event: H3Event, r: UploadRow, cache: 'public' | 'private') {
  const file = filePath(r.id)
  if (!fs.existsSync(file)) throw createError({ statusCode: 404, message: '檔案不存在' })
  setResponseHeaders(event, {
    'Content-Type': r.mime,
    'Content-Length': String(r.size),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(r.name)}`,
    'Cache-Control': cache === 'public' ? 'public, max-age=31536000, immutable' : 'private, no-store',
    'Cross-Origin-Resource-Policy': 'same-origin'
  })
  return fs.createReadStream(file)
}

export function uploadsForForm(formId: number) {
  return (useDb().prepare("SELECT * FROM uploads WHERE form_id = ? AND kind = 'attachment' AND submission_id IS NOT NULL ORDER BY created_at")
    .all(formId) as UploadRow[]).map(r => ({ ...publicUpload(r), submissionId: r.submission_id!, field: r.field_key }))
}

/** 清掉沒認領的附件、以及資料庫裡已經沒有紀錄的檔案（投稿或活動被刪除時） */
export function sweepUploads() {
  const db = useDb()
  const cutoff = new Date(Date.now() - 24 * 3600_000).toISOString()
  const stale = db.prepare("SELECT id FROM uploads WHERE kind = 'attachment' AND submission_id IS NULL AND created_at < ?").all(cutoff) as { id: string }[]
  const del = db.prepare('DELETE FROM uploads WHERE id = ?')
  for (const s of stale) {
    fs.rmSync(filePath(s.id), { force: true })
    del.run(s.id)
  }
  const root = uploadDir()
  if (!fs.existsSync(root)) return { removed: stale.length, orphans: 0 }
  const known = new Set((db.prepare('SELECT id FROM uploads').all() as { id: string }[]).map(r => r.id))
  let orphans = 0
  for (const dir of fs.readdirSync(root)) {
    const full = path.join(root, dir)
    if (!fs.statSync(full).isDirectory()) continue
    for (const f of fs.readdirSync(full)) {
      if (known.has(f)) continue
      // 剛寫入、還沒進資料庫的檔案不要誤刪
      if (Date.now() - fs.statSync(path.join(full, f)).mtimeMs < 3600_000) continue
      fs.rmSync(path.join(full, f), { force: true })
      orphans++
    }
  }
  return { removed: stale.length, orphans }
}
