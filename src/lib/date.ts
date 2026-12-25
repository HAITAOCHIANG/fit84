/** 所有日期均为本地日历日 YYYY-MM-DD；加减运算用 UTC 毫秒做纯日历计算，避免夏令时误差。 */
export type DateStr = string

const pad = (n: number) => String(n).padStart(2, '0')

export function toDateStr(d: Date): DateStr {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const today = (): DateStr => toDateStr(new Date())

function utc(s: DateStr): number {
  const [y, m, d] = s.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
export function isDateStr(s: unknown): s is DateStr {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const t = utc(s)
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s
}
export function addDays(s: DateStr, n: number): DateStr {
  return new Date(utc(s) + n * 86400000).toISOString().slice(0, 10)
}
/** b - a，单位天 */
export function diffDays(a: DateStr, b: DateStr): number {
  return Math.round((utc(b) - utc(a)) / 86400000)
}
/** 0=周日 … 6=周六 */
export function weekday(s: DateStr): number {
  return new Date(utc(s)).getUTCDay()
}
export const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六']
export const weekCn = (s: DateStr) => `周${WEEK_CN[weekday(s)]}`
export function mdCn(s: DateStr) {
  const [, m, d] = s.split('-').map(Number)
  return `${m}月${d}日`
}
export const fullCn = (s: DateStr) => `${mdCn(s)} ${weekCn(s)}`
/** 该日期所在自然周（周一起）的周一 */
export function mondayOf(s: DateStr): DateStr {
  return addDays(s, -((weekday(s) + 6) % 7))
}
export function range(from: DateStr, n: number): DateStr[] {
  return Array.from({ length: n }, (_, i) => addDays(from, i))
}
