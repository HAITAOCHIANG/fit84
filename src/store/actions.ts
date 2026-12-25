import { ex } from '../data/exercises'
import { LONG_TERM_GOAL } from '../data/plan'
import { addDays, today, type DateStr } from '../lib/date'
import { mealId, planFor, toEaten } from '../domain/nutrition'
import { loggedSessionIds, rebuildForStart } from '../domain/plan'
import { applyPatches, undoPatches } from '../domain/scheduler'
import { idleStatus, noteId, outcomeOf, setLogId, sidesOf } from '../domain/session'
import type {
  AppData, BodyMeasurement, ChatMessage, EatenItem, ExerciseNote, Food, MealPlan, MealTemplate, NutritionGoal, PendingProposal,
  PlanItem, PlanRevision, Profile, ProposalPayload, ScheduleChange, ScheduledSession, ScheduleOption, SetLog, Settings, Side, SleepLog, Slot, WorkoutDraft,
} from '../domain/types'
import { KV, type Op } from './db'
import { commit, uid } from './store'

export const updateSettings = (p: Partial<Settings>) => commit((d) => [{ c: KV, put: { ...d.settings, ...p } }])
export const updateProfile = (p: Partial<Profile>) => commit((d) => [{ c: KV, put: { ...d.profile, ...p } }])
export const updateGoal = (g: NutritionGoal) => commit(() => [{ c: KV, put: g }])

/* ---------- 计划 ---------- */
function startOps(d: AppData, start: DateStr, reason: string, goal?: string): Op[] {
  const cur = Object.values(d.sessions)
  const r = rebuildForStart(cur, Object.values(d.setLogs), start)
  const version = Object.keys(d.revisions).length + 1
  const last = Object.values(d.revisions).sort((a, b) => a.version - b.version).at(-1)
  const rev: PlanRevision = {
    id: `rev-${version}`, at: Date.now(), version, startDate: start, reason,
    longTermGoal: goal ?? last?.longTermGoal ?? LONG_TERM_GOAL, ...(cur.length ? { previousSessions: cur } : {}),
  }
  return [
    ...r.removed.map((id): Op => ({ c: 'sessions', del: id })),
    ...r.next.map((s): Op => ({ c: 'sessions', put: s })),
    { c: KV, put: { ...d.settings, startDate: start } },
    { c: 'revisions', put: rev },
  ]
}
export function completeOnboarding(profile: Partial<Profile>, settings: Partial<Settings>, start: DateStr) {
  return commit((d) => {
    const nd = { ...d, settings: { ...d.settings, ...settings } }
    return [{ c: KV, put: { ...d.profile, ...profile, onboarded: true } }, ...startOps(nd, start, '首次建立计划')]
  })
}
export const changeStart = (start: DateStr) => commit((d) => startOps(d, start, `开始日期改为 ${start}`))
export const reviseGoal = (text: string, reason: string) => commit((d) => {
  const version = Object.keys(d.revisions).length + 1
  return [{ c: 'revisions', put: { id: `rev-${version}`, at: Date.now(), version, startDate: d.settings.startDate, longTermGoal: text, reason, previousSessions: Object.values(d.sessions) } }]
})
export const currentRevision = (d: AppData) => Object.values(d.revisions).sort((a, b) => b.version - a.version)[0]

/* ---------- 训练记录 ---------- */
export const recordDate = (s: ScheduledSession): DateStr => s.completedDate ?? s.date

/** 记录变化后重新推导状态；已结束的训练按实际内容重新判定，不凭空变成完成 */
function restatus(d: AppData, s: ScheduledSession, logs: SetLog[], notes?: ExerciseNote[]): ScheduledSession {
  if (!logs.length) return { ...s, status: idleStatus(s), finishedAt: undefined, completedDate: undefined }
  if (!s.finishedAt) return { ...s, status: 'partial', completedDate: undefined }
  const n = notes ?? Object.values(d.notes).filter((x) => x.sessionId === s.id)
  return { ...s, status: outcomeOf(s, logs, n) ?? 'partial', completedDate: s.date }
}
const logsOf = (d: AppData, id: string) => Object.values(d.setLogs).filter((l) => l.sessionId === id)

function guard(d: AppData, id: string): ScheduledSession {
  const s = d.sessions[id]
  if (!s) throw new Error('找不到这次训练')
  if (s.status === 'skipped') throw new Error('这次训练已放弃。要补录请先撤销放弃。')
  if (s.date > today()) throw new Error('还没到这一天，不能提前打卡。想今天练请用“改期”。')
  return s
}
export interface SetValues { weight?: number; reps?: number; seconds?: number; minutes?: number; rir?: number }
export function saveSet(sessionId: string, exerciseId: string, i: number, side: Side, v: SetValues) {
  return commit((d) => {
    const s = guard(d, sessionId)
    const id = setLogId(sessionId, exerciseId, i, side)
    const log: SetLog = { id, sessionId, exerciseId, setIndex: i, side, date: recordDate(s), ...v, at: d.setLogs[id]?.at ?? Date.now(), source: 'manual' }
    const logs = [...logsOf(d, sessionId).filter((l) => l.id !== id), log]
    const ops: Op[] = [{ c: 'setLogs', put: log }, { c: 'sessions', put: restatus(d, s, logs) }]
    const n = d.notes[noteId(sessionId, exerciseId)]
    if (n?.skipped) ops.push({ c: 'notes', put: { ...n, skipped: false, reason: undefined } })
    return ops
  })
}
export function removeSet(sessionId: string, exerciseId: string, i: number, side: Side) {
  return commit((d) => {
    const id = setLogId(sessionId, exerciseId, i, side)
    if (!d.setLogs[id]) return []
    const s = guard(d, sessionId)
    return [{ c: 'setLogs', del: id }, { c: 'sessions', put: restatus(d, s, logsOf(d, sessionId).filter((l) => l.id !== id)) }]
  })
}
export function saveNote(sessionId: string, exerciseId: string, p: Partial<ExerciseNote>) {
  return commit((d) => {
    const s = guard(d, sessionId)
    const id = noteId(sessionId, exerciseId)
    const n: ExerciseNote = { ...(d.notes[id] ?? { id, sessionId, exerciseId }), ...p }
    const ops: Op[] = [{ c: 'notes', put: n }]
    if (s.finishedAt) {
      const notes = [...Object.values(d.notes).filter((x) => x.sessionId === sessionId && x.id !== id), n]
      ops.push({ c: 'sessions', put: restatus(d, s, logsOf(d, sessionId), notes) })
    }
    return ops
  })
}
export function finishSession(id: string) {
  return commit((d) => {
    const s = guard(d, id)
    const logs = logsOf(d, id)
    if (!logs.length) throw new Error('还没有任何记录，不能标记完成')
    return [{ c: 'sessions', put: restatus(d, { ...s, finishedAt: Date.now() }, logs) }]
  })
}
export const reopenSession = (id: string) => commit((d) => {
  const s = guard(d, id)
  return [{ c: 'sessions', put: restatus(d, { ...s, finishedAt: undefined }, logsOf(d, id)) }]
})
export const confirmLoad = (exerciseId: string, weight: number) =>
  commit(() => [{ c: 'targets', put: { id: exerciseId, weight, confirmedAt: Date.now() } }])

/* ---------- 改期 ---------- */
function scheduleOps(d: AppData, o: ScheduleOption, source: ScheduleChange['source']): Op[] {
  const next = applyPatches(d.sessions, o.patches, loggedSessionIds(Object.values(d.setLogs)))
  const change: ScheduleChange = { id: uid('chg'), at: Date.now(), title: o.title, reason: o.reason, patches: o.patches, source }
  return [...next.map((s): Op => ({ c: 'sessions', put: s })), { c: 'changes', put: change }]
}
export const applyOption = (o: ScheduleOption) => commit((d) => scheduleOps(d, o, 'manual'))
export function canUndo(d: AppData, c: ScheduleChange): boolean {
  if (c.undoneAt) return false
  try { undoPatches(d.sessions, c.patches, loggedSessionIds(Object.values(d.setLogs))); return true } catch { return false }
}
export const undoChange = (id: string) => commit((d) => {
  const c = d.changes[id]
  if (!c || c.undoneAt) return []
  const prev = undoPatches(d.sessions, c.patches, loggedSessionIds(Object.values(d.setLogs)))
  return [...prev.map((s): Op => ({ c: 'sessions', put: s })), { c: 'changes', put: { ...c, undoneAt: Date.now() } }]
})

/* ---------- 聊天提案：确认才写入，重复确认无效 ---------- */
export function workoutDraftOps(d: AppData, w: WorkoutDraft): Op[] {
  const s = guard(d, w.sessionId)
  if (recordDate(s) !== w.date) throw new Error('训练日期已变化，请重新汇报')
  const item = s.items.find((i) => i.exerciseId === w.exerciseId)
  if (!item) throw new Error('当天的训练里没有这个动作')
  const sides = sidesOf(item)
  const out: SetLog[] = []
  const idx: Record<string, number> = {}
  const load = ex(w.exerciseId).kind === 'load'
  for (const x of w.sets) {
    if (x.reps === undefined && x.seconds === undefined && x.minutes === undefined) throw new Error('有一组没有填次数或时间')
    if (load && x.weight === undefined) throw new Error('有一组没有填重量')
    const targets: Side[] = sides.length === 1 ? ['both'] : x.side === 'both' ? ['L', 'R'] : [x.side]
    for (const side of targets) {
      const i = (idx[side] = (idx[side] ?? -1) + 1)
      const { side: _s, ...v } = x
      out.push({ id: setLogId(s.id, w.exerciseId, i, side), sessionId: s.id, exerciseId: w.exerciseId, setIndex: i, side, date: w.date, ...v, at: Date.now(), source: 'chat' })
    }
  }
  const keep = new Set(out.map((l) => l.id))
  const all = logsOf(d, s.id)
  const old = all.filter((l) => l.exerciseId === w.exerciseId && !keep.has(l.id) && out.some((o) => o.side === l.side))
  const rest = all.filter((l) => !keep.has(l.id) && !old.includes(l))
  return [
    ...old.map((l): Op => ({ c: 'setLogs', del: l.id })),
    ...out.map((l): Op => ({ c: 'setLogs', put: l })),
    { c: 'sessions', put: restatus(d, s, [...rest, ...out]) },
  ]
}
function payloadOps(d: AppData, p: ProposalPayload): Op[] {
  switch (p.type) {
    case 'schedule': return scheduleOps(d, p.option, 'chat')
    case 'workoutLog': return workoutDraftOps(d, p.draft)
    case 'mealLog': return addItemsOps(d, p.draft.date, p.draft.slot, p.draft.items)
    case 'water': return [{ c: 'water', put: { id: uid('w'), date: p.date, ml: p.ml, at: Date.now() } }]
    case 'sleep': return [{ c: 'sleep', put: { ...(d.sleep[p.date] ?? { id: p.date, date: p.date }), hours: p.hours } }]
    case 'measurement': return [{ c: 'measurements', put: { ...(d.measurements[p.date] ?? { id: p.date, date: p.date }), ...p.values } }]
  }
}
export const confirmProposal = (id: string, edited?: ProposalPayload) => commit((d) => {
  const p = d.proposals[id]
  if (!p || p.status !== 'pending') return []
  const payload = edited ?? p.payload
  return [...payloadOps(d, payload), { c: 'proposals', put: { ...p, payload, status: 'confirmed', resolvedAt: Date.now() } }]
})
export const rejectProposal = (id: string) => commit((d) => {
  const p = d.proposals[id]
  return p?.status === 'pending' ? [{ c: 'proposals', put: { ...p, status: 'rejected', resolvedAt: Date.now() } }] : []
})
export function addChat(messages: ChatMessage[], proposals: PendingProposal[] = []) {
  return commit((d) => {
    // 同一时间只保留最新一批待确认的改期方案，旧方案失效，避免过期方案被误点
    const stale = proposals.some((p) => p.payload.type === 'schedule')
      ? Object.values(d.proposals).filter((p) => p.status === 'pending' && p.payload.type === 'schedule') : []
    return [
      ...stale.map((p): Op => ({ c: 'proposals', put: { ...p, status: 'expired' } })),
      ...proposals.map((p): Op => ({ c: 'proposals', put: p })),
      ...messages.map((m): Op => ({ c: 'chat', put: m })),
    ]
  })
}
/** 确认一个改期方案后，同批其他方案失效 */
export const expireOthers = (ids: string[]) => commit((d) => ids.map((i) => d.proposals[i]).filter((p) => p?.status === 'pending')
  .map((p): Op => ({ c: 'proposals', put: { ...p, status: 'expired' } })))
export const clearChat = () => commit((d) => [
  ...Object.keys(d.chat).map((id): Op => ({ c: 'chat', del: id })),
  ...Object.keys(d.proposals).map((id): Op => ({ c: 'proposals', del: id })),
])

/* ---------- 饮食 ---------- */
function addItemsOps(d: AppData, date: DateStr, slot: Slot, items: EatenItem[], adopted = false): Op[] {
  if (date > today()) throw new Error('还没到这一天，不能提前记录吃了什么')
  const id = mealId(date, slot)
  const cur = d.mealLogs[id]
  if (adopted && cur?.adoptedPlan) return []
  return [{ c: 'mealLogs', put: { id, date, slot, at: Date.now(), items: [...(cur?.items ?? []), ...items], adoptedPlan: adopted || cur?.adoptedPlan } }]
}
export const addEaten = (date: DateStr, slot: Slot, items: EatenItem[]) => commit((d) => addItemsOps(d, date, slot, items))
export const adoptPlan = (date: DateStr, slot: Slot, items: PlanItem[]) =>
  commit((d) => addItemsOps(d, date, slot, items.map((p) => toEaten(d, p, uid('e'))), true))
export const setEatenItems = (date: DateStr, slot: Slot, f: (items: EatenItem[]) => EatenItem[]) => commit((d) => {
  const m = d.mealLogs[mealId(date, slot)]
  if (!m) return []
  const items = f(m.items)
  return [items.length ? { c: 'mealLogs', put: { ...m, items } } : { c: 'mealLogs', del: m.id }]
})
/** 最近一次同餐次的记录 */
export function previousMeal(d: AppData, date: DateStr, slot: Slot) {
  return Object.values(d.mealLogs).filter((m) => m.slot === slot && m.date < date && m.items.length).sort((a, b) => b.date.localeCompare(a.date))[0]
}
export const copyPrevious = (date: DateStr, slot: Slot) => commit((d) => {
  const p = previousMeal(d, date, slot)
  return p ? addItemsOps(d, date, slot, p.items.map((i) => ({ ...i, id: uid('e') }))) : []
})
export const saveMealPlan = (p: MealPlan) => commit(() => [{ c: 'mealPlans', put: p }])
export const resetMealPlan = (id: string) => commit((d) => (d.mealPlans[id] ? [{ c: 'mealPlans', del: id }] : []))
export const saveFavorite = (t: Omit<MealTemplate, 'id'>) => commit(() => [{ c: 'favorites', put: { ...t, id: uid('fav'), favorite: true } }])
export const deleteFavorite = (id: string) => commit(() => [{ c: 'favorites', del: id }])
export const saveFood = (f: Food) => commit(() => [{ c: 'foods', put: f }])
export const deleteFood = (id: string) => commit(() => [{ c: 'foods', del: id }])
export const planItemsOf = (d: AppData, date: DateStr, slot: Slot) => planFor(d, date, slot).items

/* ---------- 恢复与身体 ---------- */
export const addWater = (date: DateStr, ml: number) => commit(() => [{ c: 'water', put: { id: uid('w'), date, ml, at: Date.now() } }])
export const removeWater = (id: string) => commit(() => [{ c: 'water', del: id }])
export const saveSleep = (date: DateStr, p: Partial<SleepLog>) =>
  commit((d) => [{ c: 'sleep', put: { ...(d.sleep[date] ?? { id: date, date }), ...p } }])
export const saveMeasurement = (date: DateStr, p: Partial<BodyMeasurement>) => commit((d) => {
  const m = { ...(d.measurements[date] ?? { id: date, date }), ...p }
  const empty = Object.entries(m).every(([k, v]) => k === 'id' || k === 'date' || v === undefined)
  return [empty ? { c: 'measurements', del: date } : { c: 'measurements', put: m }]
})
/** 今日疲劳/近期疼痛，供调度器使用 */
export function healthContext(d: AppData, t: DateStr) {
  const s = d.sleep[t]
  const areas = new Set<import('../domain/types').BodyArea>()
  for (const n of Object.values(d.notes)) {
    const sess = d.sessions[n.sessionId]
    if (n.pain && sess && recordDate(sess) >= addDays(t, -2)) ex(n.exerciseId).stress.forEach((a) => areas.add(a))
  }
  return { tired: (s?.fatigue ?? 0) >= 4 || (s?.recovery ?? 5) <= 2, painAreas: [...areas] }
}
