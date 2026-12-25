import { describe, expect, it } from 'vitest'
import { addDays, diffDays, mondayOf } from '../../src/lib/date'
import { planEnd } from '../../src/domain/plan'
import { applyPatches, checkMove, holdPhaseOption, noEquipmentOption, avoidPainOption, deloadOption, overlap, reduceForTime, shiftWeeksOption, skipOption, suggestMoves, undoPatches, type SchedCtx } from '../../src/domain/scheduler'
import { estimateMinutes, isStrength } from '../../src/domain/session'
import type { AppData, ScheduleOption } from '../../src/domain/types'
import { complete, seeded, sid, START } from './helpers'

const ctx = (d: AppData, today: string, o: Partial<SchedCtx> = {}): SchedCtx => ({ sessions: Object.values(d.sessions), today, planEnd: planEnd(START), ...o })
const none = new Set<string>()
function apply(d: AppData, o: ScheduleOption): AppData {
  const n = applyPatches(d.sessions, o.patches, none)
  return { ...d, sessions: { ...d.sessions, ...Object.fromEntries(n.map((s) => [s.id, s])) } }
}
/** 独立于实现，重新检查安全约束 */
function assertSafe(d: AppData, today: string) {
  const act = Object.values(d.sessions).filter((s) => s.status !== 'skipped' && (s.status === 'completed' || s.date >= today))
  const st = act.filter(isStrength).sort((a, b) => a.date.localeCompare(b.date))
  for (let i = 1; i < st.length; i++) {
    const gap = diffDays(st[i - 1].date, st[i].date)
    expect(gap, `${st[i - 1].id}(${st[i - 1].date}) / ${st[i].id}(${st[i].date})`).toBeGreaterThanOrEqual(1)
    if (overlap(st[i - 1].kind, st[i].kind).length) expect(gap).toBeGreaterThanOrEqual(2)
    if (i > 1) expect(diffDays(st[i - 2].date, st[i].date)).toBeGreaterThanOrEqual(3)
  }
  const wk = new Map<string, number>()
  for (const s of act) if (isStrength(s) || s.kind === 'cardio_core') wk.set(mondayOf(s.date), (wk.get(mondayOf(s.date)) ?? 0) + 1)
  for (const n of wk.values()) expect(n).toBeLessThanOrEqual(5)
}
const done = (d: AppData, ...dates: string[]) => dates.forEach((x) => complete(d, sid(x)))

describe('漏练改期', () => {
  it('基准计划本身满足约束', () => assertSafe(seeded(), START))

  it('周一漏练：给出安全方案，保留原任务，确认后才变，可撤销', () => {
    const d = seeded(); done(d, '2026-12-25', '2026-12-26')
    const { options } = suggestMoves(ctx(d, '2026-12-29'), sid('2026-12-28'))
    expect(options.length).toBeGreaterThan(0)
    for (const o of options) {
      const n = apply(d, o)
      assertSafe(n, '2026-12-29')
      const s = n.sessions[sid('2026-12-28')]
      expect(s.originalDate).toBe('2026-12-28')
      expect(s.status).toBe('deferred')
      expect(diffDays('2026-12-29', s.date)).toBeLessThanOrEqual(7)
      expect(Object.keys(n.sessions)).toHaveLength(84)
      const back = undoPatches(n.sessions, o.patches, none)
      for (const b of back) expect(b).toMatchObject({ date: d.sessions[b.id].date, status: d.sessions[b.id].status })
    }
    expect(d.sessions[sid('2026-12-28')].status).toBe('pending')
  })

  it('示例排法（周二胸、周三背、周五胸肩背、周六腿）能通过校验', () => {
    const d = seeded(); done(d, '2026-12-25', '2026-12-26')
    const r = checkMove(ctx(d, '2026-12-29'), sid('2026-12-28'), '2026-12-29')
    expect(r.option).toBeDefined()
    assertSafe(apply(d, r.option!), '2026-12-29')
  })

  it('周四胸肩背已完成：拒绝周五补胸，说明肌群重叠并给替代日期', () => {
    const d = seeded(); done(d, '2026-12-25', '2026-12-26', '2026-12-29', '2026-12-30', '2026-12-31')
    const r = checkMove(ctx(d, '2027-01-01'), sid('2026-12-28'), '2027-01-01')
    expect(r.option).toBeUndefined()
    expect(r.conflicts.some((c) => c.code === 'OVERLAP' && c.message.includes('胸'))).toBe(true)
    for (const a of r.alternatives) assertSafe(apply(d, a), '2027-01-01')
  })

  it('连续漏练三天：逐个补，任何一天都不叠加两次力量课', () => {
    let d = seeded(); done(d, '2026-12-25', '2026-12-26')
    const today = '2026-12-31'
    for (const m of ['2026-12-28', '2026-12-29', '2026-12-30']) {
      const r = suggestMoves(ctx(d, today), sid(m))
      if (r.options.length) d = apply(d, r.options[0])
      else { expect(r.conflict).toBeTruthy(); d = apply(d, skipOption(d.sessions[sid(m)], '时间不足')) }
      assertSafe(d, today)
    }
    expect(Object.values(d.sessions).filter((s) => ['2026-12-28', '2026-12-29', '2026-12-30'].includes(s.originalDate))).toHaveLength(3)
  })

  it('第 84 天之后仍可结转，并限制最多延长 28 天', () => {
    const d = seeded()
    for (const s of Object.values(d.sessions)) if (!s.isRest && s.originalDate < '2027-03-18') complete(d, s.id)
    const r = suggestMoves(ctx(d, '2027-03-20'), sid('2027-03-18'))
    expect(r.options.length).toBeGreaterThan(0)
    assertSafe(apply(d, r.options[0]), '2027-03-20')
    expect(checkMove(ctx(d, '2027-03-20'), sid('2027-03-18'), addDays('2027-03-18', 29)).conflicts[0].code).toBe('FAR')
  })

  it('长时间中断可整体顺延整周，星期对应不变', () => {
    const d = seeded(); done(d, '2026-12-25', '2026-12-26')
    const o = shiftWeeksOption(ctx(d, '2027-01-06'))!
    const n = apply(d, o)
    assertSafe(n, '2027-01-06')
    for (const s of Object.values(n.sessions)) expect(diffDays(s.originalDate, s.date) % 7).toBe(0)
  })

  it('疲劳时不安排今天；疼痛时至少再休两天；过去日期被拒绝', () => {
    const d = seeded(); done(d, '2026-12-25', '2026-12-26')
    const id = sid('2026-12-28')
    for (const o of suggestMoves(ctx(d, '2026-12-29', { tired: true }), id).options) expect(apply(d, o).sessions[id].date > '2026-12-29').toBe(true)
    for (const o of suggestMoves(ctx(d, '2026-12-29', { painAreas: ['肩'] }), id).options) expect(apply(d, o).sessions[id].date >= '2026-12-31').toBe(true)
    expect(checkMove(ctx(d, '2026-12-29', { tired: true }), id, '2026-12-29').conflicts[0].code).toBe('RECOVERY')
    expect(checkMove(ctx(d, '2026-12-29'), id, '2026-12-27').conflicts[0].code).toBe('PAST')
  })

  it('已完成或版本已变的训练不能被方案覆盖', () => {
    const d = seeded()
    const o = suggestMoves(ctx(d, '2026-12-29'), sid('2026-12-28')).options[0]
    const n = apply(d, o)
    expect(() => applyPatches(n.sessions, o.patches, none)).toThrow()
    expect(() => applyPatches(d.sessions, o.patches, new Set([sid('2026-12-28')]))).toThrow()
    complete(d, sid('2026-12-28'))
    expect(suggestMoves(ctx(d, '2026-12-29'), sid('2026-12-28')).options).toHaveLength(0)
  })

  it('整个计划期内任意一天漏练，所有方案都安全', () => {
    for (let i = 0; i < 28; i++) {
      const d = seeded()
      const day = addDays(START, i)
      const t = addDays(day, 1)
      for (const s of Object.values(d.sessions)) if (!s.isRest && s.date < day) complete(d, s.id)
      if (d.sessions[sid(day)].isRest) continue
      for (const o of suggestMoves(ctx(d, t), sid(day)).options) assertSafe(apply(d, o), t)
    }
  })
})

describe('缩减与替代', () => {
  const mon = () => seeded().sessions[sid('2026-12-28')]
  it('20 分钟：保留主动作，时长不超，标记为缩减', () => {
    const p = reduceForTime(mon(), 20).patches[0].after
    const s = { ...mon(), ...p }
    expect(s.items.find((i) => i.exerciseId === 'floor-press')!.omitted).toBeFalsy()
    expect(s.items.find((i) => i.exerciseId === 'push-up')!.omitted).toBeFalsy()
    expect(s.reduced).toBe('time')
    expect(estimateMinutes(s)).toBeLessThanOrEqual(22)
  })
  it('减量约 1/3', () => expect((deloadOption(mon()).patches[0].after.items!).map((i) => i.sets)).toEqual([2, 1, 1, 1, 1]))
  it('无器械：卧推改俯卧撑，不留需要哑铃的动作', () => {
    const items = noEquipmentOption(mon()).patches[0].after.items!.filter((i) => !i.omitted)
    expect(items.map((i) => i.exerciseId)).toEqual(['push-up', 'plank'])
    expect(noEquipmentOption(seeded().sessions[sid('2026-12-29')]).patches).toHaveLength(0)
  })
  it('疼痛：避开受力动作，全部受影响则返回空', () => {
    expect(avoidPainOption(mon(), ['腰'])!.patches[0].after.items!.filter((i) => i.omitted).map((i) => i.exerciseId)).toEqual(['overhead-ext', 'plank'])
    expect(avoidPainOption(mon(), ['肩'])).toBeNull()
  })
  it('暂缓进阶只影响未来 7 天', () => {
    const d = seeded()
    const o = holdPhaseOption(ctx(d, '2027-01-22'))!
    const n = apply(d, o)
    expect(n.sessions[sid('2027-01-22')].items[0].max).toBe(12)
    expect(n.sessions[sid('2027-01-29')].items[0].max).toBe(15)
  })
})
