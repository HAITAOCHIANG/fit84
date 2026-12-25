import { addDays, diffDays, type DateStr } from '../lib/date'
import { PLAN_DAYS } from './plan'
import { isMissed, isStrength } from './session'
import type { AppData, BodyMeasurement, ScheduledSession } from './types'

export interface WeekStats {
  week: number
  from: DateStr
  to: DateStr
  planned: number
  /** 原计划在本周、已完成（无论实际哪天做） */
  plannedDone: number
  partial: number
  deferred: number
  skipped: number
  missed: number
  open: number
  /** 实际发生在本周的完成次数（含补练，每次只计一次） */
  actualDone: number
  strengthDone: number
}
export function weekStats(data: Pick<AppData, 'sessions' | 'settings'>, week: number, today: DateStr): WeekStats {
  const from = addDays(data.settings.startDate, (week - 1) * 7)
  const to = addDays(from, 6)
  const all = Object.values(data.sessions).filter((s) => !s.isRest)
  const mine = all.filter((s) => !s.outOfPlan && s.originalDate >= from && s.originalDate <= to)
  const actual = all.filter((s) => s.status === 'completed' && s.completedDate && s.completedDate >= from && s.completedDate <= to)
  const n = (f: (s: ScheduledSession) => boolean) => mine.filter(f).length
  return {
    week, from, to, planned: mine.length,
    plannedDone: n((s) => s.status === 'completed'), partial: n((s) => s.status === 'partial'),
    deferred: n((s) => s.status === 'deferred' && !isMissed(s, today)), skipped: n((s) => s.status === 'skipped'),
    missed: n((s) => isMissed(s, today)), open: n((s) => s.status === 'pending' && !isMissed(s, today)),
    actualDone: actual.length, strengthDone: actual.filter(isStrength).length,
  }
}
/** 总完成率：分母是到昨天为止原计划的全部训练（今天已完成的也计入），改期不会缩小分母 */
export function overall(data: Pick<AppData, 'sessions'>, today: DateStr) {
  const due = Object.values(data.sessions).filter((s) => !s.isRest && !s.outOfPlan && (s.originalDate < today || s.status === 'completed'))
  const done = due.filter((s) => s.status === 'completed').length
  return { due: due.length, done, partial: due.filter((s) => s.status === 'partial').length, rate: due.length ? done / due.length : null }
}
export const currentWeek = (start: DateStr, today: DateStr) =>
  Math.min(PLAN_DAYS / 7, Math.max(1, Math.floor(diffDays(start, today) / 7) + 1))

export type MetricKey = Exclude<keyof BodyMeasurement, 'id' | 'date'>
export const METRICS: { key: MetricKey; name: string; unit: string; hint: string; min: number; max: number }[] = [
  { key: 'weight', name: '体重', unit: 'kg', hint: '早上如厕后、吃饭前', min: 30, max: 250 },
  { key: 'waist', name: '腰围', unit: 'cm', hint: '呼气后，平肚脐', min: 40, max: 200 },
  { key: 'chest', name: '胸围', unit: 'cm', hint: '平乳头，自然呼吸', min: 50, max: 200 },
  { key: 'arm', name: '臂围', unit: 'cm', hint: '上臂最粗处，放松', min: 15, max: 70 },
  { key: 'pushups', name: '俯卧撑测试', unit: '个', hint: '标准姿势一次能做的最多次数', min: 0, max: 300 },
  { key: 'plank', name: '平板支撑测试', unit: '秒', hint: '姿势不变形的最长时间', min: 0, max: 3600 },
  { key: 'benchWeight', name: '卧推重量', unit: 'kg/手', hint: '地板卧推目前的单手重量', min: 0, max: 200 },
]
/** 只返回真实测量过的点；没测的日期不补零、不插值 */
export function series(data: Pick<AppData, 'measurements'>, key: MetricKey): { date: DateStr; v: number }[] {
  return Object.values(data.measurements).filter((m) => m[key] !== undefined)
    .map((m) => ({ date: m.date, v: m[key] as number })).sort((a, b) => a.date.localeCompare(b.date))
}
export function avg7(data: Pick<AppData, 'measurements'>, end: DateStr): { avg: number; n: number } | null {
  const from = addDays(end, -6)
  const v = series(data, 'weight').filter((p) => p.date >= from && p.date <= end).map((p) => p.v)
  return v.length ? { avg: v.reduce((a, b) => a + b, 0) / v.length, n: v.length } : null
}

/** 每 4 周体能小测：第 1、4、8、12 周 */
export const TEST_WEEKS = [1, 4, 8, 12]
export function testDue(data: Pick<AppData, 'measurements' | 'settings' | 'sessions'>, today: DateStr): { week: number; missing: ('pushups' | 'plank')[]; ok: boolean } | null {
  const idx = diffDays(data.settings.startDate, today)
  if (idx < 0 || idx >= PLAN_DAYS) return null
  const week = Math.floor(idx / 7) + 1
  if (!TEST_WEEKS.includes(week)) return null
  const from = addDays(data.settings.startDate, (week - 1) * 7)
  const got = (k: 'pushups' | 'plank') => series(data, k).some((p) => p.date >= from && p.date <= addDays(from, 6))
  const missing = (['pushups', 'plank'] as const).filter((k) => !got(k))
  if (!missing.length) return null
  // 当天或次日要练胸时不建议测俯卧撑极限
  const chest = (d: DateStr) => Object.values(data.sessions).some((s) => s.date === d && s.status !== 'skipped' && (s.kind === 'chest_triceps' || s.kind === 'chest_shoulder_back'))
  return { week, missing, ok: !chest(today) && !chest(addDays(today, 1)) }
}

/** 进入新阶段第一周时，检查上一阶段的完成和恢复情况 */
export function phaseReadiness(data: Pick<AppData, 'sessions' | 'settings' | 'sleep'>, today: DateStr): { rate: number; recovery: number | null; ready: boolean; phase: number } | null {
  const idx = diffDays(data.settings.startDate, today)
  const phase = Math.floor(idx / 28) + 1
  if (idx < 0 || phase < 2 || phase > 3 || idx % 28 > 6) return null
  const from = addDays(data.settings.startDate, (phase - 2) * 28)
  const to = addDays(from, 27)
  const list = Object.values(data.sessions).filter((s) => isStrength(s) && !s.outOfPlan && s.originalDate >= from && s.originalDate <= to)
  const rate = list.length ? list.filter((s) => s.status === 'completed').length / list.length : 0
  const rec = Object.values(data.sleep).filter((s) => s.recovery !== undefined && s.date > addDays(today, -8) && s.date <= today).map((s) => s.recovery!)
  const recovery = rec.length >= 3 ? rec.reduce((a, b) => a + b, 0) / rec.length : null
  return { rate, recovery, ready: rate >= 0.6 && (recovery === null || recovery >= 2.5), phase }
}
