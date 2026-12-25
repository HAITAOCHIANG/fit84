/** 工具的确定性实现：校验参数 → 查真实数据/调度器 → 返回说明和待确认的预览。 */
import { ex, hasExercise } from '../data/exercises'
import { SLOT_NAME } from '../data/meals'
import { fullCn, isDateStr, type DateStr } from '../lib/date'
import { foodOf, mealId, toEaten } from '../domain/nutrition'
import { planEnd } from '../domain/plan'
import { weeklyReview, type Review } from '../domain/review'
import { avoidPainOption, canAdjust, checkMove, deloadOption, noEquipmentOption, reduceForTime, skipOption, suggestMoves, type SchedCtx } from '../domain/scheduler'
import { sessionTitle } from '../domain/session'
import type { AppData, EatenItem, ProposalPayload, ScheduledSession, ScheduleOption, SkipReason, WorkoutDraftSet } from '../domain/types'
import { healthContext, recordDate } from '../store/actions'
import { uid } from '../store/store'
import { isToolName, toolSchemas, type ToolInput } from './schemas'

export interface Reply { text: string; payloads: ProposalPayload[]; chips?: string[] }
const say = (text: string, payloads: ProposalPayload[] = [], chips?: string[]): Reply => ({ text, payloads, chips })
const asSchedule = (o: ScheduleOption): ProposalPayload => ({ type: 'schedule', option: o })

export function schedCtx(d: AppData, today: DateStr, extra: Partial<SchedCtx> = {}): SchedCtx {
  return { sessions: Object.values(d.sessions), today, planEnd: planEnd(d.settings.startDate), ...healthContext(d, today), ...extra }
}
export const sessionsOn = (d: AppData, date: DateStr) =>
  Object.values(d.sessions).filter((s) => recordDate(s) === date).sort((a, b) => Number(a.isRest) - Number(b.isRest))

export function draftWorkout(d: AppData, today: DateStr, i: ToolInput<'draftWorkoutLog'>): Reply {
  if (!isDateStr(i.date) || !hasExercise(i.exerciseId)) return say('没有识别出有效的日期或动作，没有生成记录。')
  const e = ex(i.exerciseId)
  if (i.date > today) return say(`${fullCn(i.date)} 还没到，不能提前打卡。`)
  const s = sessionsOn(d, i.date).find((x) => x.status !== 'skipped' && x.items.some((it) => it.exerciseId === e.id))
  if (!s) {
    const here = sessionsOn(d, i.date)[0]
    return say(`${fullCn(i.date)} 的训练${here ? `是“${sessionTitle(here)}”，` : ''}没有安排${e.name}，所以我没有生成记录。如果是补练，请先把那次训练改期到这一天。`, [], ['我想补练'])
  }
  const sets: WorkoutDraftSet[] = i.sets.map((x) => ({
    side: x.side, ...(x.reps !== null ? { reps: x.reps } : {}), ...(x.seconds !== null ? { seconds: x.seconds } : {}), ...(x.minutes !== null ? { minutes: x.minutes } : {}),
    ...(e.kind === 'load' && x.weight !== null ? { weight: x.weight } : {}), ...(x.rir !== null ? { rir: x.rir } : {}),
  }))
  const old = Object.values(d.setLogs).filter((l) => l.sessionId === s.id && l.exerciseId === e.id).length
  const notes = [
    `识别到 ${fullCn(i.date)} ${e.name} ${sets.length} 组，请核对后确认。`,
    old ? `这个动作已有 ${old} 条记录，确认后会替换，不会重复计数。` : '',
    e.unilateral && sets.every((x) => x.side === 'both') && e.kind !== 'cardio' ? '没有说明左右侧，会按两侧相同记录；不一样请先修改。' : '',
  ]
  return say(notes.filter(Boolean).join('\n'), [{ type: 'workoutLog', draft: { sessionId: s.id, date: i.date, exerciseId: e.id, sets } }])
}

export function draftMeal(d: AppData, today: DateStr, i: ToolInput<'draftMealLog'>): Reply {
  if (!isDateStr(i.date) || i.date > today) return say('只能记录今天或以前吃过的东西。')
  const items: EatenItem[] = i.items.map((x) => {
    const f = x.foodId ? foodOf(d, x.foodId) : undefined
    if (f) return toEaten(d, { foodId: f.id, amount: x.amount }, uid('e'))
    const range = x.kcalLow !== null && x.kcalHigh !== null ? ([Math.min(x.kcalLow, x.kcalHigh), Math.max(x.kcalLow, x.kcalHigh)] as [number, number]) : undefined
    return {
      id: uid('e'), name: x.name, unit: '份', amount: 1, basis: 1, kcal: range ? Math.round((range[0] + range[1]) / 2) : x.kcalLow ?? x.kcalHigh,
      protein: x.protein, carb: x.carb, fat: x.fat, ...(range ? { kcalRange: range } : {}), source: range ? '聊天估算（取范围中间值）' : '未知，待补充',
    }
  })
  const unknown = items.filter((x) => x.amount === null).map((x) => x.name)
  const noKcal = items.filter((x) => x.amount !== null && x.kcal === null).map((x) => x.name)
  const cur = d.mealLogs[mealId(i.date, i.slot)]
  const dup = cur?.items.length && items.every((x) => cur.items.some((c) => c.name === x.name && c.amount === x.amount))
  return say([
    `识别到 ${fullCn(i.date)} ${SLOT_NAME[i.slot]} ${items.length} 项，确认后才计入。营养值是通用估算。`,
    unknown.length ? `份量未知：${unknown.join('、')}。可以在下面填写；不填就记为未知，不会当成 0。` : '',
    noKcal.length ? `营养未知：${noKcal.join('、')}，会显示为未知。` : '',
    dup ? '⚠️ 这一餐已有相同的记录，再确认会重复计入。' : cur?.items.length ? `这一餐已有 ${cur.items.length} 项，确认后会追加。` : '',
  ].filter(Boolean).join('\n'), [{ type: 'mealLog', draft: { date: i.date, slot: i.slot, items } }])
}

export function reschedule(d: AppData, today: DateStr, i: { sessionId: string; targetDate: DateStr | null; reason: string }, extra: Partial<SchedCtx> = {}): Reply {
  const s = d.sessions[i.sessionId]
  if (!s) return say('没有找到这次训练，没有改动计划。')
  const name = `${sessionTitle(s)}（原定 ${fullCn(s.originalDate)}）`
  if (!canAdjust(s)) return say(`${name}已经开始、完成或放弃，不能改期。`)
  const ctx = schedCtx(d, today, extra)
  const close = asSchedule(skipOption(s, reasonOf(i.reason)))
  if (i.targetDate) {
    const r = checkMove(ctx, s.id, i.targetDate, i.reason)
    if (r.option) return say(`${name}可以改到 ${fullCn(i.targetDate)}。下面是受影响的安排，确认后才会改。`, [asSchedule(r.option)])
    const why = r.conflicts.map((c) => `· ${c.message}`).join('\n')
    return say(`不建议把${name}放到 ${fullCn(i.targetDate)}：\n${why}\n\n${r.alternatives.length ? '可以改到这些日期：' : '未来 7 天没有安全的空位，可以放弃这一次。'}`, r.alternatives.length ? r.alternatives.map(asSchedule) : [close])
  }
  const r = suggestMoves(ctx, s.id, i.reason)
  if (r.options.length) return say(`${name}的可行安排如下，选一个确认；不确认就保持原计划。`, [...r.options.map(asSchedule), close])
  return say(`${r.conflict}`, [close])
}
function reasonOf(t: string): SkipReason {
  if (/生病|感冒|发烧/.test(t)) return '生病'
  if (/疼|痛/.test(t)) return '疼痛'
  if (/累|疲劳/.test(t)) return '疲劳'
  if (/器械|哑铃/.test(t)) return '器械不足'
  return /时间|漏|忙/.test(t) ? '时间不足' : '其他'
}

export function reduction(d: AppData, i: ToolInput<'proposeSessionReduction'>): Reply {
  const s: ScheduledSession | undefined = d.sessions[i.sessionId]
  if (!s || s.isRest) return say('今天没有可以缩减的训练。')
  if (!canAdjust(s)) return say('这次训练已经开始或结束。做到哪里就记到哪里，直接结束即可，会如实记为部分完成。')
  if (i.mode === 'time') {
    if (i.minutes === null) return say('你今天大概有多少分钟？', [], ['只有15分钟', '只有20分钟', '只有30分钟'])
    return say(`${i.minutes} 分钟优先保住主动作：`, [asSchedule(reduceForTime(s, i.minutes))])
  }
  if (i.mode === 'fatigue') return say('疲劳明显时，先减量约 1/3，重量不变；仍然很累就改期休息。', [asSchedule(deloadOption(s))], ['改期', '放弃这次'])
  if (i.mode === 'noEquipment') {
    const o = noEquipmentOption(s)
    return o.patches.length ? say('没有哑铃也可以练徒手版：', [asSchedule(o)]) : say(`${o.title}。${o.notes.join('；')}。`, [], ['改期'])
  }
  const o = i.painAreas.length ? avoidPainOption(s, i.painAreas) : null
  return o ? say('可以只做不涉及疼痛部位的动作：', [asSchedule(o)]) : say('今天的主要动作都会用到这个部位，建议不练，先休息。', [], ['改期', '放弃这次'])
}

export function reviewText(r: Review): string {
  const s = r.stats
  const n1 = (x: number | null, u = '') => (x === null ? '未知' : `${Math.round(x * 10) / 10}${u}`)
  return [
    `第 ${s.week} 周（${fullCn(s.from)} – ${fullCn(s.to)}）`,
    `训练：原计划 ${s.planned} 次，已完成 ${s.plannedDone} 次；本周实际完成 ${s.actualDone} 次。延期 ${s.deferred}，部分完成 ${s.partial}，漏练 ${s.missed}，放弃 ${s.skipped}。`,
    r.trends.length ? `力量（同动作同重量）：${r.trends.slice(0, 5).map((t) => `${t.name}${t.weight ? ` ${t.weight}kg` : ''} 每组平均 ${n1(t.from)}→${n1(t.to)}${t.unit}`).join('；')}` : '',
    `体重 7 日均值：${r.weight.now ? `${r.weight.now.avg.toFixed(1)}kg（${r.weight.now.n} 次测量）` : '未知'}`,
    `睡眠：${n1(r.sleep.hours, ' 小时')}，恢复 ${n1(r.sleep.recovery, '/5')}（${r.sleep.n} 天记录）`,
    `饮食：${r.diet.days} 天有记录，日均蛋白质 ${r.diet.protein === null ? '未知' : `${r.diet.proteinPartial ? '≥' : ''}${Math.round(r.diet.protein)}g`}`,
    r.advice.length ? `建议：\n${r.advice.map((a) => `· ${a.text}（依据：${a.basis}）`).join('\n')}` : '建议：保持现在的安排。',
    r.unknowns.length ? `还不知道：${r.unknowns.join('；')}` : '',
    `下周主线：${r.nextFocus}`,
    r.todo.length ? `待处理：${r.todo.length} 次漏练` : '',
  ].filter(Boolean).join('\n')
}

/** 远端模型的工具调用统一入口：名称或参数不合法就拒绝 */
export function runTool(d: AppData, today: DateStr, name: string, input: unknown): Reply {
  if (!isToolName(name)) return say('AI 请求了不支持的操作，已忽略。')
  const p = toolSchemas[name].safeParse(input)
  if (!p.success) return say('AI 给出的内容格式不完整，已忽略，没有写入任何数据。')
  switch (name) {
    case 'draftWorkoutLog': return draftWorkout(d, today, p.data as ToolInput<'draftWorkoutLog'>)
    case 'draftMealLog': return draftMeal(d, today, p.data as ToolInput<'draftMealLog'>)
    case 'proposeReschedule': return reschedule(d, today, p.data as ToolInput<'proposeReschedule'>)
    case 'proposeSessionReduction': return reduction(d, p.data as ToolInput<'proposeSessionReduction'>)
    case 'getWeeklyReview': return say(reviewText(weeklyReview(d, today, (p.data as ToolInput<'getWeeklyReview'>).week ?? undefined)))
  }
}
