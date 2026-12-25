import { addDays, diffDays, weekday, type DateStr } from '../lib/date'
import { prescription, WEEK_PLAN } from '../data/plan'
import type { Phase, ScheduledSession, SetLog } from './types'

export const PLAN_DAYS = 84
export const DEFAULT_START = '2026-12-25'
export const planEnd = (start: DateStr) => addDays(start, PLAN_DAYS - 1)
export const dayIndexOf = (start: DateStr, d: DateStr) => diffDays(start, d) + 1
export const weekOf = (dayIndex: number) => Math.ceil(dayIndex / 7)
export const phaseOf = (dayIndex: number): Phase =>
  Math.min(3, Math.max(1, Math.ceil(dayIndex / 28))) as Phase

export const sessionIdFor = (originalDate: DateStr) => `s-${originalDate}`

export function baselineSession(start: DateStr, dayIndex: number): ScheduledSession {
  const date = addDays(start, dayIndex - 1)
  const wd = weekday(date)
  const phase = phaseOf(dayIndex)
  const { kind } = WEEK_PLAN[wd]
  return {
    id: sessionIdFor(date), originalDate: date, date, dayIndex, week: weekOf(dayIndex), phase, kind,
    isRest: kind === 'rest', items: prescription(wd, phase), version: 1, status: 'pending',
  }
}
export function baselinePlan(start: DateStr): ScheduledSession[] {
  return Array.from({ length: PLAN_DAYS }, (_, i) => baselineSession(start, i + 1))
}

/** 有真实记录、已结束或已放弃的训练属于历史，修订计划时不得改写 */
export function isHistory(s: ScheduledSession, logged: Set<string>): boolean {
  return logged.has(s.id) || s.status === 'completed' || s.status === 'partial' || s.status === 'skipped' || !!s.finishedAt
}
export const loggedSessionIds = (logs: Iterable<SetLog>) => new Set([...logs].map((l) => l.sessionId))

export interface StartChange {
  next: ScheduledSession[]
  removed: string[]
  kept: ScheduledSession[]
  outOfPlan: ScheduledSession[]
  resetAdjustments: number
}
/**
 * 修改开始日：未执行的训练按新日期重建；有历史的训练原样保留（sessionId 由原日期派生，不会重复）。
 */
export function rebuildForStart(current: ScheduledSession[], logs: Iterable<SetLog>, start: DateStr): StartChange {
  const logged = loggedSessionIds(logs)
  const next = new Map(baselinePlan(start).map((s) => [s.id, s]))
  const kept: ScheduledSession[] = []
  const outOfPlan: ScheduledSession[] = []
  let resetAdjustments = 0
  for (const s of current) {
    if (!isHistory(s, logged)) {
      if (s.version > 1) resetAdjustments++
      continue
    }
    const slot = next.get(s.id)
    if (slot) {
      const k = { ...s, dayIndex: slot.dayIndex, week: slot.week, outOfPlan: undefined }
      next.set(s.id, k)
      kept.push(k)
    } else {
      const k = { ...s, outOfPlan: true }
      next.set(s.id, k)
      outOfPlan.push(k)
    }
  }
  const removed = current.filter((s) => !next.has(s.id)).map((s) => s.id)
  return { next: [...next.values()], removed, kept, outOfPlan, resetAdjustments }
}
