import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { createError, deleteCookie, getCookie, setCookie, type H3Event } from 'h3'

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>

export const SESSION_COOKIE = 'gq_session'
const N = 1 << 15
const R = 8
const P = 1
const KEYLEN = 32
// N=2^15、r=8 需要 32 MiB；Node 預設 maxmem 剛好 32 MiB 會失敗，給一點餘裕
const MAXMEM = 64 * 1024 * 1024

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM })
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, saltB64, hashB64] = stored.split('$')
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false
  const expected = Buffer.from(hashB64, 'base64')
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM
  })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

// 帳號不存在時也要花一樣的時間算一次雜湊，否則回應時間會洩漏「哪些帳號存在」
let dummyHash: Promise<string> | null = null
export function dummyVerify(password: string) {
  dummyHash ??= hashPassword('not-a-real-password')
  return dummyHash.then(h => verifyPassword(password, h)).then(() => false)
}

export function validatePasswordStrength(password: unknown): string | null {
  if (typeof password !== 'string') return '請輸入密碼'
  if ([...password].length < 10) return '密碼至少 10 個字元'
  if ([...password].length > 200) return '密碼太長'
  return null
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export interface AdminSession {
  id: number
  username: string
  displayName: string
}

function sessionDays(event: H3Event) {
  const days = Number(useRuntimeConfig(event).sessionDays)
  return Number.isFinite(days) && days > 0 ? days : 14
}

function secureCookie(event: H3Event) {
  return String(useRuntimeConfig(event).public.appUrl || '').startsWith('https://')
}

export function startSession(event: H3Event, adminId: number) {
  const token = randomBytes(32).toString('base64url')
  const days = sessionDays(event)
  const expires = new Date(Date.now() + days * 86400_000)
  const db = useDb()
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString())
  db.prepare('INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), adminId, expires.toISOString())
  db.prepare("UPDATE admins SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(adminId)
  setCookie(event, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie(event),
    path: '/',
    expires
  })
}

export function endSession(event: H3Event) {
  const token = getCookie(event, SESSION_COOKIE)
  if (token) useDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
  deleteCookie(event, SESSION_COOKIE, { path: '/' })
}

export function currentAdmin(event: H3Event): AdminSession | null {
  if (event.context.admin !== undefined) return event.context.admin as AdminSession | null
  const token = getCookie(event, SESSION_COOKIE)
  let admin: AdminSession | null = null
  if (token && token.length < 200) {
    const row = useDb().prepare(`
      SELECT a.id, a.username, a.display_name FROM sessions s JOIN admins a ON a.id = s.admin_id
      WHERE s.token_hash = ? AND s.expires_at > ?
    `).get(sha256(token), new Date().toISOString()) as { id: number, username: string, display_name: string } | undefined
    if (row) admin = { id: row.id, username: row.username, displayName: row.display_name }
  }
  event.context.admin = admin
  return admin
}

/** 後台 API 的共同入口：要登入、狀態變更要同源 */
export function requireAdmin(event: H3Event): AdminSession {
  enforceSameOrigin(event)
  const admin = currentAdmin(event)
  if (!admin) throw createError({ statusCode: 401, message: '請先登入' })
  return admin
}

/**
 * 第一次啟動時，若還沒有任何管理員，就用環境變數建立第一個帳號。
 * 之後的帳號一律在後台「管理員」頁新增；改這兩個環境變數不會覆寫既有帳號。
 */
export async function bootstrapAdmin() {
  const config = useRuntimeConfig()
  const username = String(config.adminUsername || '').trim()
  const password = String(config.adminPassword || '')
  const db = useDb()
  const n = (db.prepare('SELECT COUNT(*) AS n FROM admins').get() as { n: number }).n
  if (n > 0 || !username || !password) {
    if (n === 0) console.warn('[gal-question] 尚未設定任何管理員：請設定 NUXT_ADMIN_USERNAME 與 NUXT_ADMIN_PASSWORD 後重新啟動')
    return
  }
  const weak = validatePasswordStrength(password)
  if (weak) {
    console.warn(`[gal-question] NUXT_ADMIN_PASSWORD 不符合要求（${weak}），沒有建立管理員`)
    return
  }
  db.prepare('INSERT INTO admins (username, display_name, pw_hash) VALUES (?, ?, ?)')
    .run(username, username, await hashPassword(password))
  console.info(`[gal-question] 已建立第一個管理員：${username}`)
}
