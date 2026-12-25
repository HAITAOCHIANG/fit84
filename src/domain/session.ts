import { ex } from '../data/exercises'
import { KIND_INFO } from '../data/plan'
import type { DateStr } from '../lib/date'
import type { ExerciseNote, PrescriptionItem, ScheduledSession, SessionStatus, SetLog, Side } from './types'

export const setLogId = (sessionId: string, exerciseId: string, i: number, side: Side) =>
  `${sessionId}:${exerciseId}:${i}:${side}`
export const noteId = (sessionId: string, exerciseId: string) => `${sessionId}:${exerciseId}`

export const sidesOf = (item: PrescriptionItem): Side[] =>
  ex(item.exerciseId).unilateral && item.unit !== '分钟' ? ['L', 'R'] : ['both']

export const isStrength = (s: ScheduledSession) => KIND_INFO[s.kind].strength
export const activeItems = (s: ScheduledSession) => s.items.filter((i) => !i.omitted)

export function doseText(i: PrescriptionItem): string {
  const v = i.min === i.max ? `${i.min}` : `${i.min}–${i.max}`
  if (i.unit === '分钟') return `${v} 分钟`
  const side = ex(i.exerciseId).unilateral ? '/侧' : ''
  return `${i.sets} 组 × ${v} ${i.unit}${side}`
}

/** 某动作完整完成（单侧动作左右都记录）的组数 */
export function doneSets(item: PrescriptionItem, logs: SetLog[]): number {
  const sides = sidesOf(item)
  let n = 0
  for (let i = 0; i < item.sets; i++) {
    if (sides.every((sd) => logs.some((l) => l.exerciseId === item.exerciseId && l.setIndex === i && l.side === sd))) n++
  }
  return n
}
/** 第 1 周允许每个动作少做一组 */
export const minSets = (s: ScheduledSession, i: PrescriptionItem) =>
  s.week === 1 && isStrength(s) && i.sets > 1 ? i.sets - 1 : i.sets

export interface Progress { done: number; total: number; ratio: number }
export function sessionProgress(s: ScheduledSession, logs: SetLog[]): Progress {
  let done = 0
  let total = 0
  for (const it of activeItems(s)) {
    total += it.sets
    done += doneSets(it, logs)
  }
  return { done, total, ratio: total ? done / total : 0 }
}

/** 结束训练时的如实状态。没有任何一组记录时不能结束。 */
export function outcomeOf(s: ScheduledSession, logs: SetLog[], notes: ExerciseNote[]): 'completed' | 'partial' | null {
  if (!logs.length) return null
  if (s.reduced === 'time' || s.reduced === 'health') return 'partial'
  const skipped = new Set(notes.filter((n) => n.skipped).map((n) => n.exerciseId))
  const ok = activeItems(s).every((it) => !skipped.has(it.exerciseId) && doneSets(it, logs) >= minSets(s, it))
  return ok ? 'completed' : 'partial'
}
export const idleStatus = (s: ScheduledSession): SessionStatus => (s.date === s.originalDate ? 'pending' : 'deferred')

/** 已过安排日期仍无记录的训练 */
export const isMissed = (s: ScheduledSession, today: DateStr) =>
  !s.isRest && !s.outOfPlan && (s.status === 'pending' || s.status === 'deferred') && s.date < today

export type DayView = 'future' | 'todo' | 'missed' | 'partial' | 'completed' | 'rest' | 'skipped' | 'empty'
export function dayView(list: ScheduledSession[], today: DateStr): DayView {
  const work = list.filter((s) => !s.isRest)
  if (!work.length) return list.length ? (list[0].status === 'completed' ? 'completed' : 'rest') : 'empty'
  if (work.some((s) => s.status === 'partial')) return 'partial'
  if (work.every((s) => s.status === 'completed')) return 'completed'
  if (work.some((s) => s.status === 'completed')) return 'partial'
  if (work.every((s) => s.status === 'skipped')) return 'skipped'
  if (work.some((s) => isMissed(s, today))) return 'missed'
  return work[0].date > today ? 'future' : 'todo'
}

/** 估算时长（分钟），含热身 */
export function itemSeconds(i: PrescriptionItem): number {
  if (i.unit === '分钟') return i.max * 60
  const e = ex(i.exerciseId)
  const sides = sidesOf(i).length
  const work = i.unit === '秒' ? i.max : i.max * 3.5
  const rest = i.unit === '秒' ? 45 : e.compound ? 100 : e.kind === 'load' ? 75 : 45
  return i.sets * (work * sides + rest)
}
export function estimateMinutes(s: ScheduledSession): number {
  const sec = activeItems(s).reduce((a, i) => a + itemSeconds(i), 0)
  return Math.round(sec / 60) + (isStrength(s) || s.kind === 'cardio_core' ? 5 : 0)
}
export function sessionTitle(s: ScheduledSession) { return KIND_INFO[s.kind].name }
export function canFinishHint(s: ScheduledSession): string {
  if (s.reduced === 'time') return '这是缩短版，会如实记为部分完成。'
  if (s.reduced === 'health') return '这次省略或替换了部分动作，会如实记为部分完成。'
  return '还有动作没做满，会如实记为部分完成。'
}
