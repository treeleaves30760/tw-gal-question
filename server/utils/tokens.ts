import { createHash, randomBytes } from 'node:crypto'
import { createError, getRequestHeader, type H3Event } from 'h3'

/**
 * API token：讓 AI（或任何程式）用 HTTP 操作平台。
 * - token 只在建立當下顯示一次，資料庫只存 SHA-256
 * - scope：read 只能讀；write 可以建立、修改活動與表單、改審稿狀態
 * - 可以限定只能碰某一個活動
 */

export interface TokenCtx {
  id: number
  name: string
  scope: 'read' | 'write'
  eventId: number | null
  adminId: number | null
  /** 寫入 updated_by 時用的名字 */
  actor: string
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex')

export function createToken(input: { name: string, scope: 'read' | 'write', eventId: number | null, adminId: number, expiresDays: number | null }) {
  const token = `gq_${randomBytes(24).toString('base64url')}`
  const expires = input.expiresDays ? new Date(Date.now() + input.expiresDays * 86400_000).toISOString() : null
  const info = useDb().prepare('INSERT INTO api_tokens (name, token_hash, hint, admin_id, event_id, scope, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(input.name, sha256(token), token.slice(-4), input.adminId, input.eventId, input.scope, expires)
  return { id: Number(info.lastInsertRowid), token }
}

export function listTokens() {
  return useDb().prepare(`
    SELECT t.id, t.name, t.hint, t.scope, t.event_id AS eventId, e.title AS eventTitle, t.created_at AS createdAt,
      t.last_used_at AS lastUsedAt, t.expires_at AS expiresAt, t.revoked_at AS revokedAt, a.display_name AS createdBy
    FROM api_tokens t LEFT JOIN events e ON e.id = t.event_id LEFT JOIN admins a ON a.id = t.admin_id
    ORDER BY t.revoked_at IS NOT NULL, t.id DESC
  `).all()
}

/** 檢查 Authorization: Bearer gq_…；scope 不夠就拒絕 */
export function requireToken(event: H3Event, scope: 'read' | 'write'): TokenCtx {
  if (event.context.token) return checkScope(event.context.token as TokenCtx, scope)
  const header = getRequestHeader(event, 'authorization') ?? ''
  const m = /^Bearer\s+(gq_[A-Za-z0-9_-]{20,64})$/.exec(header.trim())
  if (!m) throw createError({ statusCode: 401, message: '需要 API token：Authorization: Bearer gq_…（在後台「API token」頁建立）' })
  const row = useDb().prepare(`
    SELECT t.id, t.name, t.scope, t.event_id, t.admin_id, t.expires_at, t.revoked_at, t.last_used_at, a.username
    FROM api_tokens t LEFT JOIN admins a ON a.id = t.admin_id WHERE t.token_hash = ?
  `).get(sha256(m[1]!)) as {
    id: number, name: string, scope: 'read' | 'write', event_id: number | null, admin_id: number | null
    expires_at: string | null, revoked_at: string | null, last_used_at: string | null, username: string | null
  } | undefined
  if (!row || row.revoked_at) throw createError({ statusCode: 401, message: 'API token 不正確或已被撤銷' })
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) throw createError({ statusCode: 401, message: 'API token 已過期' })
  // 每個 token 每 10 分鐘最多 600 次
  enforceRateLimit(event, `api:${row.id}`, 600, 600_000)
  if (!row.last_used_at || Date.now() - new Date(row.last_used_at).getTime() > 60_000) {
    useDb().prepare("UPDATE api_tokens SET last_used_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(row.id)
  }
  const ctx: TokenCtx = {
    id: row.id, name: row.name, scope: row.scope, eventId: row.event_id, adminId: row.admin_id,
    actor: `${row.username ?? 'api'}（API：${row.name}）`.slice(0, 80)
  }
  event.context.token = ctx
  return checkScope(ctx, scope)
}

function checkScope(ctx: TokenCtx, scope: 'read' | 'write') {
  if (scope === 'write' && ctx.scope !== 'write') throw createError({ statusCode: 403, message: '這個 token 只能讀取；要修改請建立 write 權限的 token' })
  return ctx
}

export function assertEventAccess(ctx: TokenCtx, eventId: number) {
  if (ctx.eventId !== null && ctx.eventId !== eventId) throw createError({ statusCode: 403, message: '這個 token 只能操作指定的活動' })
}
