import { describe, expect, it } from 'vitest'
import { ruleReply } from '../../src/coach/rules'
import { runTool } from '../../src/coach/tools'
import type { AppData, WorkoutDraft } from '../../src/domain/types'
import { complete, seeded, sid } from './helpers'

const MON = '2026-12-28', TUE = '2026-12-29'
const w = (d: AppData, t: string, today = MON) => {
  const r = ruleReply(d, today, t)
  const p = r.payloads[0]
  return { r, draft: p?.type === 'workoutLog' ? p.draft : undefined }
}
const reps = (x?: WorkoutDraft) => x?.sets.map((s) => s.reps ?? s.seconds ?? s.minutes)
const base = () => { const d = seeded(); complete(d, sid('2026-12-25')); complete(d, sid('2026-12-26')); return d }

describe('训练汇报', () => {
  it('5kg卧推12/10/8 → 三组预览', () => {
    for (const t of ['5kg卧推12/10/8', '卧推5公斤，12、10、8', '今天地板卧推 5kg 做了 12 10 8']) {
      const { draft } = w(base(), t)
      expect(draft?.exerciseId, t).toBe('floor-press')
      expect(reps(draft), t).toEqual([12, 10, 8])
      expect(draft!.sets.every((s) => s.weight === 5), t).toBe(true)
    }
  })
  it('组×次、中文数字、RIR、多动作、日期', () => {
    expect(reps(w(base(), '卧推5kg三组12次').draft)).toEqual([12, 12, 12])
    expect(reps(w(base(), '俯卧撑 2x8').draft)).toEqual([8, 8])
    expect(reps(w(base(), '平板支撑两组25秒').draft)).toEqual([25, 25])
    const r = w(base(), '卧推5kg 12/12/12 余力2').draft!
    expect(r.sets.map((s) => s.rir)).toEqual([undefined, undefined, 2])
    const m = ruleReply(base(), MON, '卧推5kg 12/10/8，俯卧撑8/6')
    expect(m.payloads).toHaveLength(2)
    expect(w(base(), '昨天卧推5kg 12/10/8', TUE).draft!.date).toBe(MON)
    expect(w(base(), '周一卧推5kg 12/10/8', TUE).draft!.date).toBe(MON)
  })
  it('左右侧分别记录', () => {
    const s = w(base(), '划船5kg 左12/11/10 右10/10/9', TUE).draft!.sets
    expect(s.filter((x) => x.side === 'L').map((x) => x.reps)).toEqual([12, 11, 10])
    expect(s.filter((x) => x.side === 'R').map((x) => x.reps)).toEqual([10, 10, 9])
  })
  it('缺重量或次数先询问，补充后再出预览；不拿计划次数代替', () => {
    const d = base()
    const a = ruleReply(d, MON, '卧推12/10/8')
    expect(a.payloads).toHaveLength(0); expect(a.text).toContain('多重')
    const b = ruleReply(d, MON, '5kg', a.pending)
    expect(b.payloads[0]).toMatchObject({ type: 'workoutLog' })
    const c = ruleReply(d, MON, '卧推做完了')
    expect(c.payloads).toHaveLength(0); expect(c.text).toContain('不会用计划的数字')
  })
  it('当天没有该动作或日期在未来时不生成记录', () => {
    expect(ruleReply(base(), MON, '弯举5kg 12/10/8').payloads).toHaveLength(0)
    expect(ruleReply(base(), MON, '明天卧推5kg 12/10/8').payloads).toHaveLength(0)
  })
})
describe('饮食与其他汇报', () => {
  it('识别食物、份量与未知', () => {
    const p = ruleReply(base(), MON, '午餐吃了鸡胸150g、米饭一碗、西兰花和麻辣烫').payloads[0]
    if (p.type !== 'mealLog') throw new Error()
    expect(p.draft.slot).toBe('lunch')
    expect(p.draft.items.map((i) => [i.name, i.amount])).toEqual([['鸡胸肉', 150], ['米饭', 200], ['西兰花', null], ['麻辣烫', 1]])
    expect(p.draft.items[3].kcal).toBeNull()
  })
  it('没说哪一餐先问；鸡蛋按个换算', () => {
    const a = ruleReply(base(), MON, '吃了两个鸡蛋')
    expect(a.payloads).toHaveLength(0)
    const p = ruleReply(base(), MON, '早餐', a.pending).payloads[0]
    expect(p.type === 'mealLog' && p.draft.items[0].amount).toBe(100)
  })
  it('饮水、睡眠、体重；不猜杯子大小', () => {
    expect(ruleReply(base(), MON, '喝了500毫升水').payloads[0]).toMatchObject({ type: 'water', ml: 500 })
    expect(ruleReply(base(), MON, '喝了两杯水').payloads).toHaveLength(0)
    expect(ruleReply(base(), MON, '昨晚睡了7个半小时').payloads[0]).toMatchObject({ type: 'sleep', hours: 7.5 })
    expect(ruleReply(base(), MON, '体重149斤').payloads[0]).toMatchObject({ type: 'measurement', values: { weight: 74.5 } })
  })
  it('聚餐吃多了不建议补偿', () => {
    const t = ruleReply(base(), MON, '昨晚聚餐吃多了，要加练吗').text
    expect(t).toContain('不需要补偿')
  })
})
describe('改期与安全', () => {
  it('周一漏练给出方案且不改数据', () => {
    const d = base(); const before = structuredClone(d)
    const r = ruleReply(d, TUE, '周一没练')
    expect(r.payloads.length).toBeGreaterThan(1)
    expect(r.payloads.every((p) => p.type === 'schedule')).toBe(true)
    expect(d).toEqual(before)
  })
  it('胸肩背次日补胸被拒绝并给替代', () => {
    const d = base(); for (const x of ['2026-12-29', '2026-12-30', '2026-12-31']) complete(d, sid(x))
    const r = ruleReply(d, '2027-01-01', '今天补周一的胸')
    expect(r.text).toContain('不建议'); expect(r.text).toContain('48 小时')
    for (const p of r.payloads) if (p.type === 'schedule') expect(p.option.key.endsWith('2027-01-01')).toBe(false)
  })
  it('把今天改到某天；多次漏练要求逐个处理', () => {
    expect(ruleReply(base(), MON, '把今天的训练改到周日').text).toMatch(/2027|1月3日/)
    const r = ruleReply(base(), '2026-12-31', '我漏练了')
    expect(r.payloads).toHaveLength(0); expect(r.chips!.length).toBeGreaterThan(1)
    expect(ruleReply(base(), '2026-12-31', r.chips![0]).payloads.length).toBeGreaterThan(0)
  })
  it('不想练胸想练手臂：说明主线，给选项', () => {
    const r = ruleReply(base(), '2026-12-31', '今天不想练胸，想练手臂')
    expect(r.text).toContain('主线'); expect(r.payloads.length).toBeGreaterThan(0)
  })
  it('时间、器械、疲劳、疼痛、严重症状', () => {
    expect(ruleReply(base(), MON, '只有20分钟').payloads).toHaveLength(1)
    expect(ruleReply(base(), MON, '今天没有哑铃').payloads).toHaveLength(1)
    expect(ruleReply(base(), MON, '今天好累').payloads).toHaveLength(1)
    expect(ruleReply(base(), MON, '腰疼').payloads).toHaveLength(1)
    expect(ruleReply(base(), MON, '有点疼').text).toContain('哪个部位')
    const s = ruleReply(base(), MON, '刚才胸口有点痛，头晕')
    expect(s.text).toContain('就医'); expect(s.payloads).toHaveLength(0)
  })
  it('问答与兜底不编造', () => {
    expect(ruleReply(base(), MON, '划船怎么做').text).toContain('手肘向腰部')
    expect(ruleReply(base(), MON, '今天练什么').text).toContain('地板卧推')
    expect(ruleReply(base(), MON, '帮我写首诗').text).toContain('没看懂')
    expect(ruleReply(base(), MON, '帮我改训练计划').text).toContain('计划修订')
  })
})
describe('远端工具调用校验', () => {
  it('非法名称或参数被拒绝', () => {
    const d = base()
    expect(runTool(d, MON, 'deleteAll', {}).payloads).toHaveLength(0)
    expect(runTool(d, MON, 'draftWorkoutLog', { date: MON, exerciseId: 'floor-press', sets: [{ reps: 9999 }] }).payloads).toHaveLength(0)
    expect(runTool(d, MON, 'proposeReschedule', { sessionId: sid(MON), targetDate: '2026-12-26', reason: 'x' }).text).toContain('过去')
    expect(runTool(d, MON, 'draftWorkoutLog', { date: MON, exerciseId: 'floor-press', sets: [{ reps: 12, seconds: null, minutes: null, weight: 5, rir: null, side: 'both' }] }).payloads).toHaveLength(1)
  })
})
describe('以后某天练不了', () => {
  const moved = (r: ReturnType<typeof ruleReply>) => r.payloads.flatMap((p) => (p.type === 'schedule' ? p.option.patches.map((x) => ({ id: x.sessionId, ...x.after })) : []))
  it('“明天没空，不想练背”处理的是明天的训练，且不往明天挪任何训练', () => {
    for (const started of [false, true]) {
      const d = base()
      if (started) d.sessions[sid(MON)] = { ...d.sessions[sid(MON)], status: 'partial', completedDate: MON }
      for (const t of ['明天没空，不想练背', '明天有事练不了', '周二没时间']) {
        const r = ruleReply(d, MON, t)
        const m = moved(r)
        expect(r.payloads.length, t).toBeGreaterThan(1)
        expect(m.some((x) => x.id === sid(TUE) && x.date), t).toBe(true)
        expect(m.every((x) => x.date !== TUE), t).toBe(true)
        if (started) expect(m.some((x) => x.id === sid(MON)), t).toBe(false)
      }
    }
  })
  it('今天已开始时说“不想练背”，给出下一次背的选项；没有选项时不说“都不选”', () => {
    const d = base()
    d.sessions[sid(MON)] = { ...d.sessions[sid(MON)], status: 'partial', completedDate: MON }
    expect(moved(ruleReply(d, MON, '不想练背')).some((x) => x.id === sid(TUE))).toBe(true)
    for (const t of ['不想练', '不想动', '想练腿']) { const r = ruleReply(d, MON, t); if (!r.payloads.length) expect(r.text, t).not.toContain('都不选') }
  })
  it('休息日没空时不生成改期', () => { expect(ruleReply(base(), MON, '周日没空').payloads).toHaveLength(0) })
  it('今天没空仍按今天处理', () => { expect(ruleReply(base(), MON, '今天没空').text).toContain('多少分钟') })
})
