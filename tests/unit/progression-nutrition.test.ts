import { describe, expect, it } from 'vitest'
import { suggestLoad, prefill, tooHeavy } from '../../src/domain/progression'
import { maintenance, mealId, planFor, planTotals, shoppingList, showTotal, toEaten, totals, valueOf, allergensIn } from '../../src/domain/nutrition'
import { FOODS } from '../../src/data/foods'
import { ALL_TEMPLATES, SLOTS } from '../../src/data/meals'
import { series, avg7 } from '../../src/domain/stats'
import { weeklyReview } from '../../src/domain/review'
import { noteId } from '../../src/domain/session'
import { range } from '../../src/lib/date'
import { complete, logAll, seeded, sid, START } from './helpers'

const A = sid('2026-12-28'), B = sid('2026-12-31')
function two(o: { rir?: number; reps?: number; w2?: number } = {}) {
  const d = seeded()
  logAll(d, d.sessions[A], 'floor-press', { weight: 5, reps: 12, rir: 2 })
  logAll(d, d.sessions[B], 'floor-press', { weight: o.w2 ?? 5, reps: o.reps ?? 12, rir: 'rir' in o ? o.rir : 2 })
  d.settings = { ...d.settings, maxWeight: 10, step: 1 }
  return d
}
describe('加重建议', () => {
  it('连续两次达上限、末组 RIR≥2、无疼痛才建议', () => {
    expect(suggestLoad(two(), 'floor-press')).toMatchObject({ kind: 'increase', from: 5, to: 6 })
    expect(suggestLoad(two({ rir: 1 }), 'floor-press')).toBeNull()
    expect(suggestLoad(two({ rir: undefined }), 'floor-press')).toBeNull()
    expect(suggestLoad(two({ reps: 11 }), 'floor-press')).toBeNull()
    expect(suggestLoad(two({ w2: 4 }), 'floor-press')).toBeNull()
    const p = two(); p.notes[noteId(B, 'floor-press')] = { id: noteId(B, 'floor-press'), sessionId: B, exerciseId: 'floor-press', pain: true }
    expect(suggestLoad(p, 'floor-press')).toBeNull()
    const one = seeded(); logAll(one, one.sessions[A], 'floor-press', { weight: 5, reps: 12, rir: 3 })
    expect(suggestLoad(one, 'floor-press')).toBeNull()
  })
  it('不超过上限；上限或步长未知时只提示确认', () => {
    const d = two(); d.settings.maxWeight = 5
    expect(suggestLoad(d, 'floor-press')!.kind).toBe('capped')
    const u = two(); u.settings.maxWeight = undefined
    expect(suggestLoad(u, 'floor-press')).toMatchObject({ kind: 'confirm', need: 'max', to: 6 })
    u.settings.step = undefined
    expect(suggestLoad(u, 'floor-press')).toMatchObject({ kind: 'confirm', need: 'both' })
  })
  it('确认后才改变预填，次数回到下限，不重复提示', () => {
    const d = two()
    const item = d.sessions[A].items[0]
    expect(prefill(d, item, '2027-01-04', 0, 'both')).toMatchObject({ weight: 5, value: 12 })
    d.targets['floor-press'] = { id: 'floor-press', weight: 6, confirmedAt: 99 }
    expect(prefill(d, item, '2027-01-04', 0, 'both')).toMatchObject({ weight: 6, value: 8 })
    expect(suggestLoad(d, 'floor-press')).toBeNull()
  })
  it('自重动作不给加重；连续两次低于下限提示过重', () => {
    const d = seeded()
    for (const s of [A, B]) logAll(d, d.sessions[s], 'push-up', { reps: 8, rir: 3 })
    expect(suggestLoad(d, 'push-up')).toBeNull()
    for (const s of [A, B]) logAll(d, d.sessions[s], 'floor-press', { weight: 5, reps: 6 })
    expect(tooHeavy(d, 'floor-press')).toBe(true)
  })
})

describe('饮食', () => {
  it('84 天每天四餐都有食谱，食物都存在', () => {
    const d = seeded()
    for (const x of range(START, 84)) for (const s of SLOTS) {
      const p = planFor(d, x, s)
      expect(p.items.length).toBeGreaterThan(0)
      for (const i of p.items) expect(FOODS.some((f) => f.id === i.foodId)).toBe(true)
    }
    expect(ALL_TEMPLATES).toHaveLength(28)
  })
  it('每天的模板蛋白质都不低于 120g', () => {
    const d = seeded()
    for (const x of range(START, 7)) {
      const p = SLOTS.reduce((a, s) => a + planTotals(d, planFor(d, x, s).items).protein.sum, 0)
      expect(p, x).toBeGreaterThanOrEqual(120)
    }
  })
  it('份量改变后按每 100 单位重算', () => {
    const d = seeded()
    const e = toEaten(d, { foodId: 'chicken-breast', amount: 150 }, 'x')
    expect(valueOf(e, 'protein')).toBeCloseTo(46.5)
    expect(valueOf({ ...e, amount: 200 }, 'protein')).toBeCloseTo(62)
  })
  it('未知值显示未知，不当作 0', () => {
    const d = seeded()
    const a = toEaten(d, { foodId: 'rice', amount: null }, 'a')
    expect(showTotal(totals([a]).kcal)).toBe('未知')
    const t = totals([a, toEaten(d, { foodId: 'rice', amount: 100 }, 'b')])
    expect(showTotal(t.kcal)).toBe('≥130')
    expect(t.kcal.unknown).toBe(1)
  })
  it('食物热量与三大营养素大致自洽（录入检查）', () => {
    for (const f of FOODS) {
      if (f.kcal === null || f.id === 'beer' || f.group === '蔬菜') continue
      const c = f.protein! * 4 + f.carb! * 4 + f.fat! * 9
      expect(Math.abs(c - f.kcal), `${f.name} ${c} vs ${f.kcal}`).toBeLessThan(Math.max(15, f.kcal * 0.15))
    }
  })
  it('估算公式、过敏提示、购物清单按人数汇总', () => {
    expect(maintenance({ sex: 'male', weight: 75, height: 180, age: 21, activity: 1.55 })).toBe(2750)
    const d = seeded()
    expect(allergensIn(d, planFor(d, '2026-12-28', 'dinner').items, ['鱼', '坚果'])).toEqual(['鱼'])
    const wk = range('2026-12-28', 7)
    const one = shoppingList(d, wk, 1), dbl = shoppingList(d, wk, 2)
    expect(one.find((l) => l.food.id === 'chicken-breast')!.amount).toBe(150 * 5)
    expect(dbl.find((l) => l.food.id === 'egg')!.amount).toBe(2 * one.find((l) => l.food.id === 'egg')!.amount)
    d.mealPlans[mealId('2026-12-28', 'lunch')] = { ...planFor(d, '2026-12-28', 'lunch'), items: [{ foodId: 'tofu', amount: 100 }] }
    expect(shoppingList(d, wk, 1).find((l) => l.food.id === 'chicken-breast')!.amount).toBe(600)
  })
})

describe('身体数据与复盘', () => {
  it('缺失不补零；7 日均值标样本数', () => {
    const d = seeded()
    d.measurements = { '2026-12-25': { id: '2026-12-25', date: '2026-12-25', weight: 75 }, '2026-12-30': { id: '2026-12-30', date: '2026-12-30', waist: 84 }, '2026-12-31': { id: '2026-12-31', date: '2026-12-31', weight: 74 } }
    expect(series(d, 'weight').map((p) => p.v)).toEqual([75, 74])
    expect(avg7(d, '2026-12-31')).toEqual({ avg: 74.5, n: 2 })
    expect(avg7(d, '2027-01-20')).toBeNull()
  })
  it('不足两周不建议调整；三周腰围不变才讨论，且不改目标', () => {
    const d = seeded()
    d.measurements = { '2026-12-25': { id: '2026-12-25', date: '2026-12-25', waist: 84, weight: 75 }, '2027-01-01': { id: '2027-01-01', date: '2027-01-01', waist: 84, weight: 78 } }
    const r1 = weeklyReview(d, '2027-01-01')
    expect(r1.advice).toHaveLength(0)
    expect(r1.unknowns.join()).toContain('不足两周')
    d.measurements['2027-01-16'] = { id: '2027-01-16', date: '2027-01-16', waist: 84.2 }
    const goal = structuredClone(d.goal)
    expect(weeklyReview(d, '2027-01-16').advice.some((a) => a.text.includes('讨论'))).toBe(true)
    expect(d.goal).toEqual(goal)
  })
  it('持续疲劳时先查恢复；漏练列入待处理', () => {
    const d = seeded()
    for (const x of range('2027-01-01', 4)) d.sleep[x] = { id: x, date: x, hours: 5, fatigue: 5, recovery: 2 }
    complete(d, sid('2026-12-25'))
    const r = weeklyReview(d, '2027-01-05')
    expect(r.advice[0].text).toContain('不建议再减少热量')
    expect(r.todo.length).toBeGreaterThan(3)
  })
})
