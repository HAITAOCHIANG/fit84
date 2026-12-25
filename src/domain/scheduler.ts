/** 确定性调度器：任何改期（按钮或聊天发起）都必须经过这里的约束校验。 */
import { ex } from '../data/exercises'
import { KIND_INFO, prescription } from '../data/plan'
import { addDays, diffDays, fullCn, mondayOf, weekday, type DateStr } from '../lib/date'
import { idleStatus, isMissed, isStrength, itemSeconds } from './session'
import type {
  BodyArea, Muscle, Phase, PrescriptionItem, ScheduledSession, ScheduleOption, SessionKind, SessionPatch, SkipReason,
} from './types'

export const HORIZON = 7
export const MAX_EXTENSION = 28
const MAX_CONSECUTIVE = 2
const MAX_WEEK_LOAD = 5

/** 主要与间接负荷肌群 */
const LOAD: Record<SessionKind, { primary: Muscle[]; secondary: Muscle[] }> = {
  chest_triceps: { primary: ['胸', '三头'], secondary: ['肩前'] },
  back_biceps: { primary: ['背', '二头'], secondary: ['肩后'] },
  chest_shoulder_back: { primary: ['胸', '背', '肩前', '肩侧'], secondary: ['三头', '二头', '肩后'] },
  legs_core: { primary: ['股四头', '腘绳臀'], secondary: ['核心'] },
  cardio_core: { primary: [], secondary: ['核心'] },
  recovery: { primary: [], secondary: [] },
  rest: { primary: [], secondary: [] },
}
/** 两次训练共同承受较高负荷的肌群（至少一方为主要负荷） */
export function overlap(a: SessionKind, b: SessionKind): Muscle[] {
  const A = LOAD[a], B = LOAD[b]
  const res = new Set<Muscle>()
  for (const m of A.primary) if (B.primary.includes(m) || B.secondary.includes(m)) res.add(m)
  for (const m of B.primary) if (A.secondary.includes(m)) res.add(m)
  return [...res]
}

export interface SchedCtx {
  sessions: ScheduledSession[]
  today: DateStr
  planEnd: DateStr
  /** 今天自评疲劳高、恢复差或生病 */
  tired?: boolean
  painAreas?: BodyArea[]
  /** 用户说没空的日子：不把任何训练挪过去 */
  busy?: DateStr[]
}
export interface Conflict { key: string; code: 'PAST' | 'FAR' | 'SAME_DAY' | 'OVERLAP' | 'CONSECUTIVE' | 'WEEK_LOAD' | 'STATE' | 'RECOVERY'; message: string }

interface Slot { s: ScheduledSession; date: DateStr }
const label = (s: ScheduledSession) => KIND_INFO[s.kind].short
const isHard = (s: ScheduledSession) => isStrength(s) || s.kind === 'cardio_core'

/** 会产生负荷的训练及其日期：已练的用实际日期，未练的用安排日期；漏练与放弃的不占位。 */
function occupancy(ctx: SchedCtx, moves: Map<string, DateStr>, dropped: Set<string>): Slot[] {
  const out: Slot[] = []
  for (const s of ctx.sessions) {
    if (s.isRest || dropped.has(s.id)) continue
    const mv = moves.get(s.id)
    if (mv) out.push({ s, date: mv })
    else if (s.status === 'completed' || s.status === 'partial') out.push({ s, date: s.completedDate ?? s.date })
    else if (s.status !== 'skipped' && s.date >= ctx.today) out.push({ s, date: s.date })
  }
  return out
}

function conflictsOf(slots: Slot[]): Conflict[] {
  const out: Conflict[] = []
  const strength = slots.filter((x) => isStrength(x.s)).sort((a, b) => a.date.localeCompare(b.date))
  for (let i = 0; i < strength.length; i++) {
    for (let j = i + 1; j < strength.length; j++) {
      const a = strength[i], b = strength[j]
      const gap = diffDays(a.date, b.date)
      if (gap >= 2) break
      if (gap === 0) {
        out.push({ key: `same:${[a.s.id, b.s.id].sort().join()}`, code: 'SAME_DAY', message: `${fullCn(a.date)} 会同时有两次力量训练（${label(a.s)}、${label(b.s)}）` })
      } else {
        const m = overlap(a.s.kind, b.s.kind)
        if (m.length) out.push({ key: `ov:${a.s.id},${b.s.id}`, code: 'OVERLAP', message: `${fullCn(a.date)} ${label(a.s)} 与 ${fullCn(b.date)} ${label(b.s)} 都会练到${m.join('、')}，间隔不足 48 小时` })
      }
    }
  }
  for (const c of slots.filter((x) => x.s.kind === 'cardio_core')) {
    const hit = slots.find((x) => x.s.id !== c.s.id && x.date === c.date && isHard(x.s))
    if (hit) out.push({ key: `same:${[c.s.id, hit.s.id].sort().join()}`, code: 'SAME_DAY', message: `${fullCn(c.date)} 会同时有核心有氧和${label(hit.s)}` })
  }
  const days = [...new Set(strength.map((x) => x.date))].sort()
  let run = 1
  for (let i = 1; i < days.length; i++) {
    run = diffDays(days[i - 1], days[i]) === 1 ? run + 1 : 1
    if (run > MAX_CONSECUTIVE) out.push({ key: `run:${days[i]}`, code: 'CONSECUTIVE', message: `到 ${fullCn(days[i])} 会连续 ${run} 天力量训练` })
  }
  const weeks = new Map<DateStr, number>()
  for (const x of slots) if (isHard(x.s)) weeks.set(mondayOf(x.date), (weeks.get(mondayOf(x.date)) ?? 0) + 1)
  for (const [w, n] of weeks) if (n > MAX_WEEK_LOAD) out.push({ key: `week:${w}:${n}`, code: 'WEEK_LOAD', message: `${fullCn(w)} 起的一周会有 ${n} 次训练，挤掉必要的休息` })
  return out
}

const baseKeys = new WeakMap<SchedCtx, Set<string>>()
/** 只报告由这次改动新引入的冲突 */
function newConflicts(ctx: SchedCtx, moves: Map<string, DateStr>, dropped: Set<string>): Conflict[] {
  let before = baseKeys.get(ctx)
  if (!before) baseKeys.set(ctx, (before = new Set(conflictsOf(occupancy(ctx, new Map(), new Set())).map((c) => c.key))))
  return conflictsOf(occupancy(ctx, moves, dropped)).filter((c) => !before.has(c.key))
}

export const canAdjust = (s: ScheduledSession) => !s.isRest && !s.outOfPlan && (s.status === 'pending' || s.status === 'deferred')

function patch(s: ScheduledSession, after: Partial<ScheduledSession>): SessionPatch {
  const before: Record<string, unknown> = {}
  for (const k of Object.keys(after)) before[k] = s[k as keyof ScheduledSession]
  return { sessionId: s.id, version: s.version, before: before as Partial<ScheduledSession>, after }
}
const movePatch = (s: ScheduledSession, date: DateStr, reason: string) =>
  patch(s, { date, status: idleStatus({ ...s, date }), adjustReason: reason })

/** 伤痛部位是否与该训练主动作冲突 */
export function painHits(s: ScheduledSession, areas: BodyArea[] = []): BodyArea[] {
  if (!areas.length || !isStrength(s)) return []
  return areas.filter((a) => s.items.some((i) => i.priority === 'main' && ex(i.exerciseId).stress.includes(a)))
}
function earliest(ctx: SchedCtx, s: ScheduledSession): { date: DateStr; note?: string } {
  if (!isStrength(s)) return { date: ctx.today }
  const pain = painHits(s, ctx.painAreas)
  if (pain.length) return { date: addDays(ctx.today, 2), note: `近期记录过${pain.join('、')}部不适，至少再休息两天；到时仍疼就不要练` }
  if (ctx.tired) return { date: addDays(ctx.today, 1), note: '今天疲劳或恢复较差，最早从明天开始安排' }
  return { date: ctx.today }
}

interface Found { moves: Map<string, DateStr>; dropped: Set<string>; shorten: Set<string>; cost: number }

/** 处理被力量训练占用的有氧/恢复：先挪，再缩短，最后才标记放弃 */
function settleLight(ctx: SchedCtx, moves: Map<string, DateStr>, target: ScheduledSession): Found | null {
  const m = new Map(moves)
  const dropped = new Set<string>()
  const shorten = new Set<string>()
  let cost = 0
  const slots = occupancy(ctx, m, dropped)
  const strengthDays = new Set(slots.filter((x) => isStrength(x.s)).map((x) => x.date))
  for (const { s, date } of slots) {
    if (s.id === target.id || !canAdjust(s) || !strengthDays.has(date)) continue
    if (s.kind === 'recovery' && s.reduced !== 'time') { shorten.add(s.id); cost += 0.5 }
    if (s.kind === 'cardio_core') {
      const opts = [1, 2, 3, -1, 4].map((n) => addDays(s.date, n)).filter((d) => d >= ctx.today && !ctx.busy?.includes(d) && !strengthDays.has(d)
        && !ctx.sessions.some((o) => o.id !== s.id && !o.isRest && canAdjust(o) && !isStrength(o) && (m.get(o.id) ?? o.date) === d))
      const ok = opts.find((d) => { m.set(s.id, d); const c = newConflicts(ctx, m, dropped); m.delete(s.id); return !c.length })
      if (ok) { m.set(s.id, ok); cost += 0.5 } else { dropped.add(s.id); cost += 3 }
    }
  }
  if (newConflicts(ctx, m, dropped).length) {
    // 周总量超限时，允许用一次尚未做的核心有氧让位
    const over = newConflicts(ctx, m, dropped)
    if (!over.every((c) => c.code === 'WEEK_LOAD')) return null
    for (const c of over) {
      const wk = c.key.split(':')[1]
      const cardio = occupancy(ctx, m, dropped).find((x) => x.s.kind === 'cardio_core' && x.s.id !== target.id && canAdjust(x.s) && mondayOf(x.date) === wk)
      if (!cardio) return null
      dropped.add(cardio.s.id); m.delete(cardio.s.id); cost += 3
    }
    if (newConflicts(ctx, m, dropped).length) return null
  }
  return { moves: m, dropped, shorten, cost }
}

function search(full: SchedCtx, target: ScheduledSession, dates: DateStr[]): Found[] {
  const found: Found[] = []
  dates = dates.filter((d) => !full.busy?.includes(d))
  if (!dates.length) return found
  // 只看受影响的时间窗，保证手机上也能即时算完
  const lo = addDays(full.today, -10)
  const hi = addDays(dates.reduce((a, b) => (a > b ? a : b), full.today), 21)
  const ctx: SchedCtx = { ...full, sessions: full.sessions.filter((s) => { const d = s.completedDate ?? s.date; return s.id === target.id || (d >= lo && d <= hi) }) }
  const movable = isStrength(target)
    ? ctx.sessions.filter((s) => s.id !== target.id && canAdjust(s) && isStrength(s) && s.date >= ctx.today && s.date <= addDays(ctx.today, HORIZON + 2))
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5)
    : []
  const limit = addDays(ctx.planEnd, MAX_EXTENSION)
  const free = new Set([target.id, ...movable.map((s) => s.id)])
  const fixed = occupancy(ctx, new Map(), new Set()).filter((x) => isStrength(x.s) && !free.has(x.s.id))
  const clash = (a: Slot, b: Slot) => {
    const g = Math.abs(diffDays(a.date, b.date))
    return g === 0 || (g === 1 && overlap(a.s.kind, b.s.kind).length > 0)
  }
  for (const d of dates) {
    const placed: (Slot & { moved: boolean })[] = [{ s: target, date: d, moved: true }]
    if (isStrength(target) && fixed.some((x) => clash(x, placed[0]))) continue
    const base = new Map([[target.id, d]])
    let best: Found | null = null
    const step = (i: number, moves: Map<string, DateStr>, last: DateStr, cost: number) => {
      if (best && cost >= best.cost) return
      if (i === movable.length) {
        const r = settleLight(ctx, moves, target)
        if (r && (!best || r.cost + cost < best.cost)) best = { ...r, cost: r.cost + cost }
        return
      }
      const s = movable[i]
      for (let k = 0; k <= 3; k++) {
        const nd = addDays(s.date, k)
        if (nd === d || (last && nd <= last) || nd > limit || (k && ctx.busy?.includes(nd))) continue
        const slot = { s, date: nd, moved: k > 0 }
        if (placed.some((x) => (x.moved || slot.moved) && clash(x, slot)) || (slot.moved && fixed.some((x) => clash(x, slot)))) continue
        const nm = new Map(moves)
        if (k) nm.set(s.id, nd)
        placed.push(slot)
        step(i + 1, nm, nd, cost + (k ? k + 1.5 : 0))
        placed.pop()
      }
    }
    step(0, base, '', Math.abs(diffDays(ctx.today, d)) * 0.8)
    if (best) found.push(best)
  }
  return found.sort((a, b) => a.cost - b.cost)
}

function toOption(ctx: SchedCtx, target: ScheduledSession, f: Found, reason: string, note?: string): ScheduleOption {
  const byId = new Map(ctx.sessions.map((s) => [s.id, s]))
  const patches: SessionPatch[] = []
  const notes: string[] = []
  for (const [id, d] of f.moves) {
    const s = byId.get(id)!
    if (s.date !== d) patches.push(movePatch(s, d, id === target.id ? reason : `配合 ${label(target)} 改期`))
  }
  for (const id of f.shorten) {
    const s = byId.get(id)!
    patches.push(patch(s, { items: shortWalk(s.items), reduced: 'time', adjustReason: '与力量训练同天，改为短时步行' }))
    notes.push(`${fullCn(s.date)} 的恢复课改为 15 分钟轻松步行`)
  }
  for (const id of f.dropped) {
    const s = byId.get(id)!
    patches.push(patch(s, { status: 'skipped', skipReason: '时间不足', adjustReason: `为 ${label(target)} 让位` }))
    notes.push(`${fullCn(s.date)} 的核心有氧没有安全的空位，会标记为未完成，不计入完成率`)
  }
  const d = f.moves.get(target.id)!
  const near = occupancy(ctx, f.moves, f.dropped).filter((x) => x.s.id !== target.id && overlap(x.s.kind, target.kind).length)
  const prev = near.filter((x) => x.date < d).sort((a, b) => b.date.localeCompare(a.date))[0]
  const next = near.filter((x) => x.date > d).sort((a, b) => a.date.localeCompare(b.date))[0]
  if (prev && diffDays(prev.date, d) <= 7) notes.push(`距上次练到相同肌群（${label(prev.s)}）${diffDays(prev.date, d)} 天`)
  if (next && diffDays(d, next.date) <= 7) notes.push(`距下次练到相同肌群（${label(next.s)}）${diffDays(d, next.date)} 天`)
  if (d > ctx.planEnd) notes.push('这天在原定 84 天之后，会显示为计划延长')
  if (note) notes.unshift(note)
  return { key: `move:${target.id}:${d}`, title: `${label(target)}改到 ${fullCn(d)}`, reason, patches, notes }
}
const shortWalk = (items: PrescriptionItem[]): PrescriptionItem[] =>
  items.map((i) => (i.exerciseId === 'walk' ? { ...i, min: 15, max: 15 } : { ...i, omitted: true }))

/** 为一次训练生成未来 7 天内的可行安排（最多 3 个） */
export function suggestMoves(ctx: SchedCtx, id: string, reason = '补练'): { options: ScheduleOption[]; conflict?: string } {
  const t = ctx.sessions.find((s) => s.id === id)
  if (!t || !canAdjust(t)) return { options: [], conflict: '这次训练已经开始、完成或放弃，不能改期。' }
  const e = earliest(ctx, t)
  const dates = Array.from({ length: HORIZON + 1 }, (_, i) => addDays(ctx.today, i)).filter((d) => d >= e.date && d !== t.date)
  const found = candidatesFor(ctx, t, dates)
  const options = found.slice(0, 3).map((f) => toOption(ctx, t, f, reason, e.note))
  if (options.length) return { options }
  return { options, conflict: `未来 7 天内，${label(t)}放在任何一天都会造成肌群恢复不足、连续高负荷或挤掉休息。建议缩减训练，或放弃这一次。宁可少练一次，也不要堆积。` }
}
function candidatesFor(ctx: SchedCtx, t: ScheduledSession, dates: DateStr[]): Found[] {
  if (isStrength(t)) return search(ctx, t, dates)
  return search(ctx, t, dates.filter((d) => !ctx.sessions.some((s) => s.id !== t.id && !s.isRest && s.status !== 'skipped' && (s.completedDate ?? s.date) === d && (t.kind === 'cardio_core' || !isStrength(s)))))
}

/** 用户指定日期：校验；不安全则拒绝并给出替代日期 */
export function checkMove(ctx: SchedCtx, id: string, date: DateStr, reason = '用户指定日期'): { option?: ScheduleOption; conflicts: Conflict[]; alternatives: ScheduleOption[] } {
  const t = ctx.sessions.find((s) => s.id === id)
  const fail = (code: Conflict['code'], message: string, alt = true) =>
    ({ conflicts: [{ key: code, code, message }], alternatives: alt && t && canAdjust(t) ? suggestMoves(ctx, id, reason).options : [] })
  if (!t || !canAdjust(t)) return fail('STATE', '这次训练已经开始、完成或放弃，不能改期。', false)
  if (date < ctx.today) return fail('PAST', '不能把训练安排到过去。之前练过的请直接在日历里补录。')
  if (date > addDays(ctx.planEnd, MAX_EXTENSION)) return fail('FAR', `计划最多延长 ${MAX_EXTENSION} 天，这个日期太远了。`)
  const e = earliest(ctx, t)
  if (date < e.date) return fail('RECOVERY', e.note!)
  const [f] = candidatesFor(ctx, t, [date])
  if (f) return { option: toOption(ctx, t, f, reason, e.note), conflicts: [], alternatives: [] }
  const conflicts = newConflicts(ctx, new Map([[id, date]]), new Set())
  if (!conflicts.length) conflicts.push({ key: 'x', code: 'SAME_DAY', message: `${fullCn(date)} 没有安全的空位` })
  return { conflicts, alternatives: suggestMoves(ctx, id, reason).options.filter((o) => !o.key.endsWith(date)) }
}

export function skipOption(s: ScheduledSession, reason: SkipReason): ScheduleOption {
  return {
    key: `skip:${s.id}`, title: `放弃 ${label(s)}（${fullCn(s.originalDate)}）`, reason,
    patches: [patch(s, { status: 'skipped', skipReason: reason, adjustReason: `放弃：${reason}` })],
    notes: ['会保留在历史中，计入原计划的未完成次数', '不用在别的日子加倍偿还'],
  }
}

/** 只有 N 分钟：优先保留主动作 */
export function reduceForTime(s: ScheduledSession, minutes: number): ScheduleOption {
  const budget = Math.max(5, minutes - (minutes >= 20 ? 4 : 2)) * 60
  const order = [...s.items].filter((i) => !i.omitted).sort((a, b) => Number(b.priority === 'main') - Number(a.priority === 'main'))
  const sets = new Map<string, number>()
  let used = 0
  const one = (i: PrescriptionItem) => itemSeconds({ ...i, sets: 1 })
  if (order[0]?.unit === '分钟') {
    const i = order[0]
    const m = Math.min(i.max, Math.max(5, minutes - (s.kind === 'cardio_core' ? 5 : 0)))
    const items = s.items.map((x) => x === i ? { ...x, min: m, max: m } : { ...x, omitted: true })
    return finishReduction(s, items, minutes)
  }
  // 先保证每个主动作 1 组，再逐轮加组；最后才轮到辅助动作
  for (const pr of ['main', 'accessory'] as const) {
    const group = order.filter((i) => i.priority === pr)
    let added = true
    while (added) {
      added = false
      for (const i of group) {
        const n = sets.get(i.exerciseId) ?? 0
        if (n < i.sets && used + one(i) <= budget) { sets.set(i.exerciseId, n + 1); used += one(i); added = true }
      }
    }
  }
  if (!sets.size && order[0]) sets.set(order[0].exerciseId, 1)
  const items = s.items.map((i) => {
    const n = sets.get(i.exerciseId)
    return i.omitted || !n ? { ...i, omitted: true } : { ...i, sets: n }
  })
  return finishReduction(s, items, minutes)
}
function finishReduction(s: ScheduledSession, items: PrescriptionItem[], minutes: number): ScheduleOption {
  const cut = items.filter((i, k) => i.omitted && !s.items[k].omitted).map((i) => ex(i.exerciseId).name)
  return {
    key: `reduce:${s.id}:${minutes}`, title: `${label(s)}缩减到约 ${minutes} 分钟`, reason: '时间不足',
    patches: [patch(s, { items, reduced: 'time', adjustReason: `只有约 ${minutes} 分钟` })],
    notes: [cut.length ? `今天省略：${cut.join('、')}` : '保留全部动作，减少组数', '会如实记为部分完成，没做的组数不会挪到明天'],
  }
}
/** 减量：约减少 1/3 组数 */
export function deloadOption(s: ScheduledSession): ScheduleOption {
  const items = s.items.map((i) => (i.sets >= 2 ? { ...i, sets: Math.max(1, Math.round((i.sets * 2) / 3)) } : i))
  return {
    key: `deload:${s.id}`, title: `${label(s)}减量约 1/3`, reason: '疲劳明显，主动减量',
    patches: [patch(s, { items, reduced: 'deload', adjustReason: '减量周：组数约减 1/3' })],
    notes: ['重量和动作不变，只减组数', '减量后的内容做完算完成'],
  }
}
/** 避开疼痛部位 */
export function avoidPainOption(s: ScheduledSession, areas: BodyArea[]): ScheduleOption | null {
  const items = s.items.map((i) => (ex(i.exerciseId).stress.some((a) => areas.includes(a)) ? { ...i, omitted: true } : i))
  if (items.every((i) => i.omitted)) return null
  const cut = items.filter((i) => i.omitted).map((i) => ex(i.exerciseId).name)
  return {
    key: `pain:${s.id}`, title: `${label(s)}避开${areas.join('、')}部动作`, reason: '疼痛',
    patches: [patch(s, { items, reduced: 'health', adjustReason: `${areas.join('、')}部不适` })],
    notes: [`省略：${cut.join('、')}`, '剩下的动作如果也疼，立即停止'],
  }
}
/** 无器械：可徒手的动作改徒手，卧推类改俯卧撑，其余省略 */
export function noEquipmentOption(s: ScheduledSession): ScheduleOption {
  const BODY = new Set(['goblet-squat', 'rdl', 'reverse-lunge'])
  let items: PrescriptionItem[] = s.items.map((i) => {
    if (ex(i.exerciseId).kind !== 'load') return i
    if (BODY.has(i.exerciseId)) return { ...i, startWeight: 0, weightHint: '徒手' }
    return { ...i, omitted: true }
  })
  if (s.items.some((i) => i.exerciseId === 'floor-press') && !items.some((i) => i.exerciseId === 'push-up')) {
    items = [...items, ...prescription(1, s.phase).filter((i) => i.exerciseId === 'push-up')]
  }
  const cut = items.filter((i) => i.omitted).map((i) => ex(i.exerciseId).name)
  const kept = items.filter((i) => !i.omitted)
  return {
    key: `noeq:${s.id}`, title: kept.length ? `${label(s)}改为徒手版` : `${label(s)}今天没有合适的徒手替代`, reason: '器械不足',
    patches: kept.length ? [patch(s, { items, reduced: 'health', adjustReason: '没有哑铃，改徒手' })] : [],
    notes: [kept.length ? `保留：${kept.map((i) => ex(i.exerciseId).name).join('、')}` : '背部和手臂动作需要哑铃，建议改期', ...(cut.length ? [`省略：${cut.join('、')}`] : [])],
  }
}
/** 进入新阶段但上阶段完成不足时，未来 7 天沿用上阶段组数 */
export function holdPhaseOption(ctx: SchedCtx): ScheduleOption | null {
  const end = addDays(ctx.today, 6)
  const list = ctx.sessions.filter((s) => canAdjust(s) && s.date >= ctx.today && s.date <= end && s.phase > 1 && !s.reduced)
  if (!list.length) return null
  return {
    key: `hold:${ctx.today}`, title: '未来 7 天沿用上一阶段的组数', reason: '上一阶段完成或恢复不足',
    patches: list.map((s) => patch(s, { items: prescription(weekday(s.originalDate), (s.phase - 1) as Phase), reduced: 'hold', adjustReason: '暂缓进阶一周' })),
    notes: ['7 天后自动回到新阶段', '阶段进阶看完成质量，不看日期'],
  }
}
/** 长时间中断：把首个漏练之后的未练内容整体顺延整周，保持星期对应 */
export function shiftWeeksOption(ctx: SchedCtx): ScheduleOption | null {
  const missed = ctx.sessions.filter((s) => isMissed(s, ctx.today)).sort((a, b) => a.date.localeCompare(b.date))
  if (!missed.length) return null
  const from = missed[0].date
  const weeks = Math.ceil(diffDays(from, ctx.today) / 7)
  const list = ctx.sessions.filter((s) => !s.outOfPlan && (s.status === 'pending' || s.status === 'deferred') && s.date >= from)
  const last = list.reduce((m, s) => (s.date > m ? s.date : m), from)
  const end = addDays(last, weeks * 7)
  if (weeks < 1 || end > addDays(ctx.planEnd, MAX_EXTENSION)) return null
  const moves = new Map(list.map((s) => [s.id, addDays(s.date, weeks * 7)]))
  if (newConflicts(ctx, moves, new Set()).length) return null
  return {
    key: `shift:${from}:${weeks}`, title: `从 ${fullCn(from)} 起整体顺延 ${weeks} 周`, reason: '中断后整体顺延',
    patches: list.map((s) => movePatch(s, moves.get(s.id)!, `整体顺延 ${weeks} 周`)),
    notes: [`共移动 ${list.filter((s) => !s.isRest).length} 次训练，结束日变为 ${fullCn(end)}`, '每天练什么仍对应原来的星期', '不会把漏掉的训练叠到同一天'],
  }
}

/** 应用改期：全部版本一致才返回新记录，否则整体拒绝（原子） */
export function applyPatches(sessions: Record<string, ScheduledSession>, patches: SessionPatch[], logged: Set<string>): ScheduledSession[] {
  return patches.map((p) => {
    const s = sessions[p.sessionId]
    if (!s) throw new Error('训练不存在，请重新生成方案')
    if (s.version !== p.version || logged.has(s.id) || s.finishedAt) throw new Error('计划在这期间有变化，请重新生成方案')
    return { ...s, ...p.after, version: s.version + 1 }
  })
}
export function undoPatches(sessions: Record<string, ScheduledSession>, patches: SessionPatch[], logged: Set<string>): ScheduledSession[] {
  return patches.map((p) => {
    const s = sessions[p.sessionId]
    if (!s || s.version !== p.version + 1 || logged.has(s.id) || s.finishedAt) throw new Error('相关训练已执行或又有新调整，不能撤销')
    // JSON 备份会丢掉 undefined，按 after 的键逐一还原
    const before = Object.fromEntries(Object.keys(p.after).map((k) => [k, p.before[k as keyof ScheduledSession]]))
    return { ...s, ...before, version: s.version + 1 }
  })
}
