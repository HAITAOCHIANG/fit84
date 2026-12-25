import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as A from '../../src/store/actions'
import { clearAll, commit, getData, init, replace } from '../../src/store/store'
import { loadAll } from '../../src/store/db'
import { bodyCsv, dietCsv, exportJson, parseBackup, recoveryCsv, trainingCsv } from '../../src/store/backup'
import { dayItems, totals } from '../../src/domain/nutrition'
import { suggestMoves } from '../../src/domain/scheduler'
import { schedCtx } from '../../src/coach/tools'
import { START, sid } from './helpers'

const MON = '2026-12-28'
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 10) })
  await clearAll()
  await A.completeOnboarding({}, { maxWeight: 10, step: 1 }, START)
})
const json = (x: unknown) => JSON.parse(JSON.stringify(x))

describe('持久化', () => {
  it('每组立即落库，重新加载后还在；可撤销', async () => {
    await A.saveSet(sid(MON), 'floor-press', 0, 'both', { weight: 5, reps: 12, rir: 2 })
    const fresh = await loadAll()
    expect(Object.values(fresh.setLogs)).toHaveLength(1)
    expect(fresh.sessions[sid(MON)].status).toBe('partial')
    await init()
    await A.removeSet(sid(MON), 'floor-press', 0, 'both')
    expect((await loadAll()).sessions[sid(MON)].status).toBe('pending')
  })
  it('并发快速点击不丢记录', async () => {
    await Promise.all([0, 1, 2].map((i) => A.saveSet(sid(MON), 'floor-press', i, 'both', { weight: 5, reps: 10 })))
    expect(Object.keys((await loadAll()).setLogs)).toHaveLength(3)
  })
  it('补录只影响那一天；未来不能打卡；空训练不能完成', async () => {
    const before = json(getData().sessions[sid(MON)])
    await A.saveSet(sid('2026-12-25'), 'goblet-squat', 0, 'both', { weight: 5, reps: 12 })
    expect(json(getData().sessions[sid(MON)])).toEqual(before)
    expect(Object.values(getData().setLogs)[0].date).toBe('2026-12-25')
    await expect(A.saveSet(sid('2026-12-29'), 'curl', 0, 'both', { weight: 5, reps: 1 })).rejects.toThrow()
    await expect(A.finishSession(sid(MON))).rejects.toThrow()
  })
  it('写入失败时整体回滚，内存不变', async () => {
    const before = getData()
    await expect(commit(() => [{ c: 'water', put: { id: 'a', date: MON, ml: 1, at: 1 } }, { c: 'sleep', put: { id: 'b', date: MON, note: (() => 0) as unknown as string } }])).rejects.toThrow()
    expect(getData()).toBe(before)
    expect(Object.keys((await loadAll()).water)).toHaveLength(0)
  })
  it('修改开始日不丢记录，保留修订历史', async () => {
    await A.saveSet(sid(MON), 'floor-press', 0, 'both', { weight: 5, reps: 12 })
    await A.changeStart('2027-01-04')
    const d = await loadAll()
    expect(d.sessions[sid(MON)]).toMatchObject({ outOfPlan: true, status: 'partial' })
    expect(Object.keys(d.setLogs)).toHaveLength(1)
    expect(Object.keys(d.revisions)).toHaveLength(2)
    expect(d.revisions['rev-2'].previousSessions).toHaveLength(84)
  })
})
describe('改期与提案', () => {
  it('确认才生效、可撤销、执行后不可撤销，补练只计一次', async () => {
    vi.setSystemTime(new Date(2026, 11, 29, 10))
    const o = suggestMoves(schedCtx(getData(), '2026-12-29'), sid(MON)).options[0]
    expect(getData().sessions[sid(MON)].date).toBe(MON)
    await A.applyOption(o)
    const moved = getData().sessions[sid(MON)]
    expect(moved.status).toBe('deferred')
    const c = Object.values(getData().changes)[0]
    expect(A.canUndo(getData(), c)).toBe(true)
    await A.undoChange(c.id)
    expect(getData().sessions[sid(MON)]).toMatchObject({ date: MON, status: 'pending' })
    await A.applyOption(suggestMoves(schedCtx(getData(), '2026-12-29'), sid(MON)).options[0])
    const m2 = getData().sessions[sid(MON)]
    vi.setSystemTime(new Date(`${m2.date}T10:00:00`))
    await A.saveSet(m2.id, 'floor-press', 0, 'both', { weight: 5, reps: 12 })
    const c2 = Object.values(getData().changes).find((x) => !x.undoneAt)!
    expect(A.canUndo(getData(), c2)).toBe(false)
    await A.finishSession(m2.id)
    expect(Object.values(getData().sessions).filter((s) => s.originalDate === MON)).toHaveLength(1)
    expect(getData().sessions[m2.id].completedDate).toBe(m2.date)
  })
  it('训练提案重复确认、重复提交都不重复计数', async () => {
    const draft = { sessionId: sid(MON), date: MON, exerciseId: 'floor-press', sets: [12, 10, 8].map((reps) => ({ reps, weight: 5, side: 'both' as const })) }
    const p = (id: string) => ({ id, at: 1, status: 'pending' as const, payload: { type: 'workoutLog' as const, draft } })
    await A.addChat([], [p('p1'), p('p2'), p('p3')])
    expect(Object.keys(getData().setLogs)).toHaveLength(0)
    await Promise.all([A.confirmProposal('p1'), A.confirmProposal('p1')])
    await A.confirmProposal('p2')
    expect(Object.values(getData().setLogs).map((l) => l.reps).sort()).toEqual([10, 12, 8])
    await A.rejectProposal('p3'); await A.confirmProposal('p3')
    expect(getData().proposals.p3.status).toBe('rejected')
  })
  it('饮水提案重复点击只记一次', async () => {
    await A.addChat([], [{ id: 'w', at: 1, status: 'pending', payload: { type: 'water', date: MON, ml: 500 } }])
    await Promise.all([A.confirmProposal('w'), A.confirmProposal('w')])
    expect(Object.keys(getData().water)).toHaveLength(1)
  })
})
describe('饮食', () => {
  it('未确认不计入；重复采用只计一次；改食物库不改写历史', async () => {
    expect(dayItems(getData(), MON)).toHaveLength(0)
    const items = A.planItemsOf(getData(), MON, 'lunch')
    await A.adoptPlan(MON, 'lunch', items); await A.adoptPlan(MON, 'lunch', items)
    expect(dayItems(getData(), MON)).toHaveLength(3)
    const k = totals(dayItems(getData(), MON)).kcal.sum
    expect(k).toBeCloseTo(240 + 260 + 68)
    await A.saveFood({ id: 'rice', name: '米饭', unit: 'g', basis: 100, state: '熟', kcal: 999, protein: 1, carb: 1, fat: 1, source: '包装', estimated: false, group: '主食' })
    expect(totals(dayItems(getData(), MON)).kcal.sum).toBeCloseTo(k)
  })
})
describe('备份', () => {
  async function fill() {
    await A.saveSet(sid(MON), 'floor-press', 0, 'both', { weight: 5, reps: 12, rir: 2 })
    await A.saveNote(sid(MON), 'floor-press', { note: '=1+1,"引号"' })
    await A.adoptPlan(MON, 'lunch', A.planItemsOf(getData(), MON, 'lunch'))
    await A.addWater(MON, 500); await A.saveSleep(MON, { hours: 7.5, recovery: 4 })
    await A.saveMeasurement(MON, { weight: 75 })
    await A.updateSettings({ proxyUrl: 'https://x.example', proxyToken: 'secret-token' })
    await A.addChat([{ id: 'm', at: 1, role: 'user', text: 'hi' }], [{ id: 'w', at: 1, status: 'pending', payload: { type: 'water', date: MON, ml: 1 } }])
    const s = suggestMoves(schedCtx(getData(), MON), sid('2026-12-30')).options[0]
    if (s) await A.applyOption(s)
  }
  it('导出再导入完全一致，且不含访问口令', async () => {
    await fill()
    const text = exportJson(getData())
    expect(text).not.toContain('secret-token')
    const want = json(getData()); delete want.settings.proxyToken
    await clearAll()
    expect(getData().profile.onboarded).toBe(false)
    await replace(parseBackup(text).data)
    expect(json(await loadAll())).toEqual(want)
  })
  it('错误文件被拒绝', async () => {
    await fill()
    const good = JSON.parse(exportJson(getData()))
    const bad = (f: (x: typeof good) => void) => { const c = structuredClone(good); f(c); return JSON.stringify(c) }
    expect(() => parseBackup('not json')).toThrow()
    expect(() => parseBackup('null')).toThrow()
    expect(() => parseBackup('{}')).toThrow()
    expect(() => parseBackup(bad((c) => { c.schemaVersion = 99 }))).toThrow('更新')
    expect(() => parseBackup(bad((c) => { c.data.sessions[sid(MON)].date = '2026-02-31' }))).toThrow()
    expect(() => parseBackup(bad((c) => { delete c.data.sessions[sid(MON)] }))).toThrow('找不到')
    expect(() => parseBackup(bad((c) => { Object.values(c.data.setLogs as Record<string, { reps: unknown }>)[0].reps = 'x' }))).toThrow()
    expect(() => parseBackup(bad((c) => { delete c.data.water }))).toThrow()
  })
  it('旧版备份逐级迁移，训练记录不丢', async () => {
    await A.saveSet(sid(MON), 'floor-press', 0, 'both', { weight: 5, reps: 12 })
    const d = json(getData())
    const v1 = { app: 'fit84', schemaVersion: 1, data: { profile: d.profile, settings: d.settings, sessions: d.sessions, setLogs: d.setLogs, notes: {}, targets: {}, measurements: {} } }
    const r = parseBackup(JSON.stringify(v1))
    expect(Object.keys(r.data.setLogs)).toHaveLength(1)
    expect(r.data.mealLogs).toEqual({}); expect(r.data.changes).toEqual({}); expect(r.data.goal.proteinMin).toBe(120)
  })
  it('CSV 覆盖训练、饮食、恢复、身体，并防止公式注入', async () => {
    await fill()
    expect(trainingCsv(getData())).toContain(`"'=1+1,""引号"""`)
    expect(dietCsv(getData())).toContain('鸡胸肉')
    expect(recoveryCsv(getData())).toContain('2026-12-28,500,7.5,4')
    expect(bodyCsv(getData())).toContain('2026-12-28,75')
  })
})
