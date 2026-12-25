import { baselinePlan } from '../../src/domain/plan'
import { emptyData } from '../../src/store/db'
import { ex } from '../../src/data/exercises'
import { setLogId, sidesOf } from '../../src/domain/session'
import type { AppData, ScheduledSession, SetLog } from '../../src/domain/types'

export const START = '2026-12-25'
export function seeded(): AppData {
  const d = emptyData()
  d.sessions = Object.fromEntries(baselinePlan(START).map((s) => [s.id, s]))
  return d
}
export const sid = (date: string) => `s-${date}`
export function complete(d: AppData, id: string, date?: string) {
  const s = d.sessions[id]
  d.sessions[id] = { ...s, date: date ?? s.date, status: 'completed', completedDate: date ?? s.date, finishedAt: 1 }
}
export function logAll(d: AppData, s: ScheduledSession, exerciseId: string, o: { weight?: number; reps: number; rir?: number; at?: number }) {
  const item = s.items.find((i) => i.exerciseId === exerciseId)!
  for (let i = 0; i < item.sets; i++) for (const side of sidesOf(item)) {
    const l: SetLog = { id: setLogId(s.id, exerciseId, i, side), sessionId: s.id, exerciseId, setIndex: i, side, date: s.date, weight: ex(exerciseId).kind === 'load' ? o.weight : undefined, reps: o.reps, rir: o.rir, at: o.at ?? 1, source: 'manual' }
    d.setLogs[l.id] = l
  }
}
