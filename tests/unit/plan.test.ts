import { describe, expect, it } from 'vitest'
import { addDays, weekday } from '../../src/lib/date'
import { baselinePlan, rebuildForStart } from '../../src/domain/plan'
import { WEEK_PLAN } from '../../src/data/plan'
import { EXERCISES } from '../../src/data/exercises'
import { isStrength, outcomeOf } from '../../src/domain/session'
import { overall, weekStats, testDue } from '../../src/domain/stats'
import { logAll, seeded, sid, START, complete } from './helpers'

describe('84 天基准计划', () => {
  const p = baselinePlan(START)
  it('84 个日期唯一且连续，首日星期五，末日 2027-03-18', () => {
    expect(p).toHaveLength(84)
    expect(new Set(p.map((s) => s.date)).size).toBe(84)
    p.forEach((s, i) => expect(s.date).toBe(addDays(START, i)))
    expect(weekday(p[0].date)).toBe(5)
    expect(p[83].date).toBe('2027-03-18')
  })
  it('第 29、57 天切换阶段', () => {
    expect([p[27], p[28], p[55], p[56]].map((s) => s.phase)).toEqual([1, 2, 2, 3])
  })
  it('按真实星期安排，每周四次力量、两次有氧/恢复、一次休息', () => {
    for (let w = 0; w < 12; w++) {
      const wk = p.slice(w * 7, w * 7 + 7)
      expect(wk.filter(isStrength)).toHaveLength(4)
      expect(wk.filter((s) => s.isRest)).toHaveLength(1)
    }
    for (const s of p) expect(s.kind).toBe(WEEK_PLAN[weekday(s.date)].kind)
  })
  it('处方与训练表一致（抽查）', () => {
    const dose = (d: string, id: string) => { const i = p.find((s) => s.date === d)!.items.find((x) => x.exerciseId === id)!; return [i.sets, i.min, i.max] }
    expect(dose('2026-12-28', 'floor-press')).toEqual([3, 8, 12])
    expect(dose('2027-01-25', 'push-up')).toEqual([3, 6, 12])
    expect(dose('2027-02-19', 'plank')).toEqual([3, 60, 60])
    expect(dose('2027-02-23', 'reverse-fly')).toEqual([3, 12, 15])
  })
  it('训练表里的动作都有教学', () => {
    const ids = new Set(EXERCISES.map((e) => e.id))
    for (const d of Object.values(WEEK_PLAN)) for (const r of d.rows) expect(ids.has(r.id)).toBe(true)
  })
})

describe('修改开始日', () => {
  it('保留有记录的训练，不重复、不丢失', () => {
    const d = seeded()
    const s = d.sessions[sid('2026-12-28')]
    logAll(d, s, 'floor-press', { weight: 5, reps: 10 })
    complete(d, s.id)
    const early = d.sessions[sid('2026-12-25')]
    logAll(d, early, 'goblet-squat', { weight: 5, reps: 12 })
    complete(d, early.id)
    const r = rebuildForStart(Object.values(d.sessions), Object.values(d.setLogs), '2026-12-28')
    expect(new Set(r.next.map((x) => x.id)).size).toBe(r.next.length)
    expect(r.next.filter((x) => !x.outOfPlan)).toHaveLength(84)
    expect(r.outOfPlan.map((x) => x.id)).toEqual([early.id])
    expect(r.next.find((x) => x.id === s.id)!.status).toBe('completed')
    for (const l of Object.values(d.setLogs)) expect(r.next.some((x) => x.id === l.sessionId)).toBe(true)
  })
})

describe('完成与统计', () => {
  it('没有记录不能完成；第 1 周可少做一组；缩减只能算部分完成', () => {
    const d = seeded()
    const s = d.sessions[sid('2026-12-28')]
    expect(outcomeOf(s, [], [])).toBeNull()
    for (const i of s.items) logAll(d, s, i.exerciseId, { weight: 5, reps: 8 })
    const logs = Object.values(d.setLogs)
    expect(outcomeOf(s, logs, [])).toBe('completed')
    expect(outcomeOf(s, logs.filter((l) => l.setIndex < s.items.find((i) => i.exerciseId === l.exerciseId)!.sets - 1), [])).toBe('completed')
    const wk2 = { ...s, week: 2 }
    expect(outcomeOf(wk2, logs.filter((l) => l.setIndex < 1), [])).toBe('partial')
    expect(outcomeOf({ ...s, reduced: 'time' }, logs, [])).toBe('partial')
  })
  it('休息日不影响完成率；补练不缩小分母、只计一次', () => {
    const d = seeded()
    complete(d, sid('2026-12-25')); complete(d, sid('2026-12-26'))
    expect(overall(d, '2026-12-28')).toMatchObject({ due: 2, done: 2, rate: 1 })
    const s = d.sessions[sid('2026-12-28')]
    d.sessions[s.id] = { ...s, date: '2027-01-02', status: 'deferred' }
    expect(overall(d, '2026-12-29')).toMatchObject({ due: 3, done: 2 })
    complete(d, s.id, '2027-01-02')
    expect(weekStats(d, 1, '2027-01-03')).toMatchObject({ planned: 6, plannedDone: 3, actualDone: 2 })
    expect(weekStats(d, 2, '2027-01-03')).toMatchObject({ planned: 6, plannedDone: 0, actualDone: 1 })
  })
  it('体能小测只在第 1、4、8、12 周提示，且避开练胸日', () => {
    const d = seeded()
    expect(testDue(d, '2026-12-25')).toMatchObject({ week: 1, ok: true })
    expect(testDue(d, '2026-12-27')!.ok).toBe(false)
    expect(testDue(d, '2027-01-02')).toBeNull()
    expect(testDue(d, '2027-01-15')!.week).toBe(4)
    d.measurements['2026-12-26'] = { id: '2026-12-26', date: '2026-12-26', pushups: 12 }
    expect(testDue(d, '2026-12-26')!.missing).toEqual(['plank'])
  })
})
