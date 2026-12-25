import { ex } from '../data/exercises'
import type { DateStr } from '../lib/date'
import { sidesOf } from './session'
import type { AppData, PrescriptionItem, ScheduledSession, SetLog } from './types'

export interface ExerciseRun {
  session: ScheduledSession
  item: PrescriptionItem
  date: DateStr
  logs: SetLog[]
}
/** 某动作的历次真实记录，按日期升序 */
export function runsOf(data: Pick<AppData, 'sessions' | 'setLogs'>, exerciseId: string, before?: DateStr): ExerciseRun[] {
  const by = new Map<string, SetLog[]>()
  for (const l of Object.values(data.setLogs)) {
    if (l.exerciseId !== exerciseId || (before && l.date >= before)) continue
    const a = by.get(l.sessionId)
    if (a) a.push(l); else by.set(l.sessionId, [l])
  }
  const out: ExerciseRun[] = []
  for (const [id, logs] of by) {
    const session = data.sessions[id]
    const item = session?.items.find((i) => i.exerciseId === exerciseId)
    if (!session || !item) continue
    logs.sort((a, b) => a.setIndex - b.setIndex || a.side.localeCompare(b.side))
    out.push({ session, item, date: logs[0].date, logs })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export type Suggestion =
  | { kind: 'increase'; exerciseId: string; from: number; to: number; evidence: string }
  | { kind: 'confirm'; exerciseId: string; from: number; to?: number; evidence: string; need: 'max' | 'step' | 'both' }
  | { kind: 'capped'; exerciseId: string; from: number; evidence: string }

const round = (n: number) => Math.round(n * 100) / 100

/** 一次训练是否“全部组达上限、末组 RIR≥2、无疼痛”，返回所用重量 */
function qualified(data: Pick<AppData, 'notes'>, run: ExerciseRun): number | null {
  const { item, logs, session } = run
  const note = Object.values(data.notes).find((n) => n.sessionId === session.id && n.exerciseId === item.exerciseId)
  if (note?.pain || note?.skipped) return null
  const sides = sidesOf(item)
  const w = logs[0].weight
  if (w === undefined || w <= 0) return null
  for (let i = 0; i < item.sets; i++) {
    for (const sd of sides) {
      const l = logs.find((x) => x.setIndex === i && x.side === sd)
      if (!l || l.weight !== w || (l.reps ?? 0) < item.max) return null
      if (i === item.sets - 1 && (l.rir === undefined || l.rir < 2)) return null
    }
  }
  return w
}

export function suggestLoad(data: AppData, exerciseId: string): Suggestion | null {
  if (ex(exerciseId).kind !== 'load') return null
  const runs = runsOf(data, exerciseId).slice(-2)
  if (runs.length < 2) return null
  const [a, b] = runs.map((r) => qualified(data, r))
  if (a === null || b === null || a !== b) return null
  const target = data.targets[exerciseId]
  const lastLogAt = Math.max(...runs[1].logs.map((l) => l.at))
  // 已确认过加重，等下次用新重量练完再判断
  if (target && target.weight > b && target.confirmedAt >= lastLogAt) return null
  const { maxWeight, step } = data.settings
  const evidence = `${runs[0].date} 和 ${runs[1].date} 连续两次用 ${b}kg 做满全部组的次数上限，末组余力 ≥2，没有疼痛记录`
  if (step && maxWeight !== undefined) {
    const to = round(b + step)
    return to > maxWeight ? { kind: 'capped', exerciseId, from: b, evidence } : { kind: 'increase', exerciseId, from: b, to, evidence }
  }
  return {
    kind: 'confirm', exerciseId, from: b, evidence, ...(step ? { to: round(b + step) } : {}),
    need: step ? 'max' : maxWeight === undefined ? 'both' : 'step',
  }
}

/** 连续两次有组数低于下限：提示减重或替换 */
export function tooHeavy(data: AppData, exerciseId: string): boolean {
  if (ex(exerciseId).kind !== 'load') return false
  const runs = runsOf(data, exerciseId).slice(-2)
  return runs.length === 2 && runs.every((r) => r.logs.some((l) => l.reps !== undefined && l.reps < r.item.min && (l.weight ?? 0) > 0))
}

/** 输入框预填：已确认目标 > 上次实际 > 训练表参考。仅为预填，点完成才算记录。 */
export function prefill(data: AppData, item: PrescriptionItem, date: DateStr, setIndex: number, side: SetLog['side']): { weight?: number; value: number; last?: string } {
  const run = runsOf(data, item.exerciseId, date).at(-1)
  const prev = run?.logs.find((l) => l.setIndex === setIndex && l.side === side) ?? run?.logs.at(-1)
  const target = data.targets[item.exerciseId]
  const isLoad = ex(item.exerciseId).kind === 'load'
  const raised = target && (prev?.weight === undefined || target.weight !== prev.weight) && (!run || target.confirmedAt > Math.max(...run.logs.map((l) => l.at)))
  const weight = isLoad ? (raised ? target.weight : prev?.weight ?? target?.weight ?? item.startWeight) : undefined
  let value = item.min
  if (item.unit === '次' && prev?.reps && !raised) value = Math.min(item.max, Math.max(item.min, prev.reps))
  const last = run && describeSets(run.logs)
  return { weight, value, last }
}
export function describeSets(logs: SetLog[]): string {
  const f = (l: SetLog) => `${l.reps ?? (l.seconds !== undefined ? `${l.seconds}秒` : `${l.minutes}分钟`)}`
  const w = logs.map((l) => l.weight)
  const same = w.every((x) => x === w[0])
  const weight = same && w[0] !== undefined ? (w[0] === 0 ? '徒手 ' : `${w[0]}kg × `) : ''
  const sides = [...new Set(logs.map((l) => l.side))]
  const part = (sd: SetLog['side']) => logs.filter((l) => l.side === sd).map((l) => (same ? f(l) : `${l.weight ?? 0}kg×${f(l)}`)).join('/')
  return weight + (sides.length > 1 || sides[0] !== 'both' ? sides.map((s) => `${s === 'L' ? '左' : '右'} ${part(s)}`).join('，') : part('both'))
}
