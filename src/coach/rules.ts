/** 规则助手：离线可用，不是 AI。识别不了就直说，不编造回复。 */
import { ex } from '../data/exercises'
import { LONG_TERM_GOAL, PHASE_NAME } from '../data/plan'
import { SLOT_NAME } from '../data/meals'
import { addDays, fullCn, type DateStr } from '../lib/date'
import { dayItems, planFor, showTotal, totals } from '../domain/nutrition'
import { suggestLoad } from '../domain/progression'
import { weeklyReview } from '../domain/review'
import { canAdjust, overlap, skipOption } from '../domain/scheduler'
import { activeItems, doseText, estimateMinutes, isMissed, isStrength, sessionTitle } from '../domain/session'
import type { AppData, ProposalPayload, ScheduledSession, SessionKind, Slot } from '../domain/types'
import { findAreas, findDates, findExercises, findKinds, findSlot, normalize, parseFoods, parseSets, splitByExercise } from './parse'
import { draftMeal, draftWorkout, reduction, reschedule, reviewText, sessionsOn, type Reply } from './tools'

/** 等待补充的上一句话；下一句会与它合并后重新识别 */
export interface Pending { text: string }
export interface RuleReply extends Reply { pending?: Pending }

const R = (text: string, chips?: string[], payloads: ProposalPayload[] = [], pending?: Pending): RuleReply => ({ text, payloads, chips, pending })
const FALLBACK = '这句话我没看懂。我现在是规则助手，不是 AI，只能处理这些：\n· 汇报训练：“5kg卧推12/10/8”\n· 汇报饮食：“午餐吃了鸡胸150g、米饭200g”\n· 漏练或改期：“周一没练”“把今天改到周六”\n· 时间不够：“只有20分钟”\n· 动作怎么做：“划船怎么做”\n· 每周复盘'
export const STARTERS = ['今天练什么', '我漏练了', '只有20分钟', '本周复盘']

const SEVERE = /胸痛|胸口[^，。]{0,3}[疼痛]|胸闷|晕厥|晕倒|昏倒|昏过去|头晕|眼前发黑|呼吸困难|喘不[过上]气|心慌|心悸/
const isQuestion = (t: string) => /怎么|如何|为什么|是不是|能不能|可以吗|要不要|什么|吗|呢|[?？]/.test(t)

export function ruleReply(d: AppData, today: DateStr, input: string, pending?: Pending): RuleReply {
  let t = normalize(input.trim())
  if (!t) return R(FALLBACK, STARTERS)
  if (SEVERE.test(t)) return R('请立即停止运动，坐下或躺下休息。\n胸痛、晕厥、呼吸困难等情况需要及时就医；症状严重、持续或加重时，请马上拨打当地急救电话（英国 999，中国 120）。\n在医生确认之前先不要训练，也不用补练。')
  // 只有像是在回答上一个问题的短句才与上一句合并
  if (pending && t.length <= 30 && !findExercises(t).length && !/改期|复盘|没练|漏练|放弃|怎么/.test(t)) t = `${pending.text} ${t}`

  const todays = sessionsOn(d, today).find((s) => !s.isRest)
  const adjustable = todays && canAdjust(todays) ? todays : undefined

  // 目标修订
  if (/(改|换|调整|修改|变).{0,4}(长期)?(目标|计划表|整个计划|训练计划|方案)/.test(t)) return R(`长期目标目前是“${LONG_TERM_GOAL}”。聊天不会直接改它。\n要改的话请到“我的 → 计划修订”，那里会先展示影响、再让你确认，并保留旧版本。`)

  // 生病、疼痛
  if (/生病|感冒|发烧|发热|不舒服|拉肚子/.test(t)) {
    const base = '生病时优先休息，不用补偿，也不用少吃。发烧期间不要训练；好转后从减量开始。'
    if (!adjustable) return R(base)
    const r = reschedule(d, today, { sessionId: adjustable.id, targetDate: null, reason: '生病' }, { tired: true })
    return { ...r, text: `${base}\n\n${r.text}` }
  }
  const pain = /疼|痛/.test(t) && !/酸痛/.test(t)
  if (pain) {
    const a = findAreas(t)
    const base = '先停下引起疼痛的动作，不要硬撑。如果是尖锐疼痛、持续不缓解，或伴随肿胀、麻木，请去看医生。'
    if (!a.length) return R(`${base}\n具体是哪个部位疼？`, ['肩膀疼', '手腕疼', '腰疼', '膝盖疼'])
    if (!adjustable || !isStrength(adjustable)) return R(`${base}\n已经做的组数照实保留。可以在动作卡片里勾选“疼痛”，之后不会建议加重。`)
    const r = reduction(d, { sessionId: adjustable.id, mode: 'pain', minutes: null, painAreas: a })
    return { ...r, text: `${base}\n\n${r.text}`, chips: ['改期', '放弃这次'] }
  }

  // 今天的明确操作
  if (/^(放弃这次|放弃今天|今天不练了?)$/.test(t)) {
    if (!adjustable) return R('今天没有可以放弃的训练。')
    return R('确认后这次训练记为放弃，保留在历史里，不需要偿还。', undefined, [{ type: 'schedule', option: skipOption(adjustable, '其他') }])
  }

  const review = /复盘|周报|总结|(这周|本周).{0,6}(怎么样|如何|情况|完成)/.test(t)
  if (review) return R(reviewText(weeklyReview(d, today)))

  // 训练汇报
  const exs = findExercises(t)
  const report = exs.length > 0 && workoutReport(d, today, t)
  if (report) return report

  // 睡眠、饮水、身体数据
  const sl = t.match(/睡了?(?:大概|差不多|约)?\s*(\d+(?:\.\d+)?)\s*个?(半)?\s*(?:小时|h)/)
  if (sl) {
    const hours = Number(sl[1]) + (sl[2] ? 0.5 : 0)
    if (hours > 24) return R('睡眠时长不能超过 24 小时，请再说一次。')
    return R(`记录昨晚睡眠 ${hours} 小时？`, undefined, [{ type: 'sleep', date: today, hours }])
  }
  const wt = t.match(/喝了?.{0,4}?(\d+(?:\.\d+)?)\s*(ml|升|l)\s*(?:的)?(?:白开|温|凉|矿泉)?水|喝(?:了)?.{0,3}水\s*(\d+(?:\.\d+)?)\s*(ml|升|l)/)
  if (wt) {
    const ml = Math.round(Number(wt[1] ?? wt[3]) * ((wt[2] ?? wt[4]) === 'ml' ? 1 : 1000))
    return ml > 0 && ml <= 5000 ? R(`记录饮水 ${ml}ml？`, undefined, [{ type: 'water', date: today, ml }]) : R('这个饮水量看起来不对，请再说一次。')
  }
  if (/喝了?.{0,3}\d*\s*[杯瓶].{0,2}水/.test(t)) return R('大概多少毫升？杯子大小不一样，我不猜。', ['喝了250ml水', '喝了500ml水'])
  const body = t.match(/(体重|腰围|胸围|臂围)\D{0,4}(\d+(?:\.\d+)?)\s*(kg|斤|cm|厘米)?/)
  if (body) {
    const key = ({ 体重: 'weight', 腰围: 'waist', 胸围: 'chest', 臂围: 'arm' } as const)[body[1] as '体重']
    const v = body[3] === '斤' ? Number(body[2]) / 2 : Number(body[2])
    return R(`记录${body[1]} ${v}${key === 'weight' ? 'kg' : 'cm'}？单日变化不用在意，看 7 日均值。`, undefined, [{ type: 'measurement', date: today, values: { [key]: v } }])
  }

  // 聚餐、吃多了：不补偿
  if (/吃多了|吃撑|暴食|聚餐|放纵|要不要少吃|饿一?顿/.test(t) && !/\d+\s*(g|ml)/.test(t)) return R('一顿吃多了不需要补偿：不用加练，也不用下一顿少吃。照常按计划吃和练就好。\n想记录的话，说“晚餐吃了……”，或在饮食页手动添加。')

  const meal = mealReport(d, today, t)
  if (meal) return meal

  // 以后某天没空或不想练：处理那一天的训练，而不是今天的
  const BUSY = /没空|没时间|没法练|练不了|去不了|有事|太忙|很忙|不在家/
  const later = findDates(t, today, 'future').find((x) => x.date > today)
  const moving = /改期|改到|改成|挪|推迟|延后|换到|补/.test(t)
  if (later && !moving && (BUSY.test(t) || /不想练|不练/.test(t))) return futureOff(d, today, later.date, BUSY.test(t))

  // 器械、时间
  if (/(没|没有|不在|缺).{0,4}(哑铃|器械)|出差|旅行|酒店/.test(t)) {
    if (!adjustable) return R('今天没有需要哑铃的训练。没有器械的日子可以做俯卧撑、徒手深蹲、弓步蹲、平板支撑和快走。')
    return reduction(d, { sessionId: adjustable.id, mode: 'noEquipment', minutes: null, painAreas: [] })
  }
  const min = t.match(/(\d+)\s*(?:分钟|min)/)
  if (BUSY.test(t) || /时间不够|来不及|只有|只剩|时间紧/.test(t)) {
    if (!adjustable) return R(todays ? '今天的训练已经开始或结束，做到哪里就记到哪里。' : '今天没有安排训练，可以安心休息。')
    return { ...reduction(d, { sessionId: adjustable.id, mode: 'time', minutes: min ? Math.min(180, Math.max(5, Number(min[1]))) : null, painAreas: [] }), ...(min ? {} : { chips: ['只有15分钟', '只有20分钟', '改期'] }) }
  }

  // 不想练 A、想练 B
  const want = t.match(/想练([^，。,不]*)/g)?.filter((m) => !t.includes(`不${m}`)).join('') ?? ''
  if (/不想练|想练|不想动/.test(t) && !/补练/.test(t)) return switchTopic(d, today, adjustable, want, findKinds(t.match(/不想练([^，。,]*)/)?.[1] ?? ''))

  // 漏练与改期
  if (/改期|改到|改成|挪到|挪|推迟|延后|换到|补练|补课|补上|想补|能补|补|漏练|漏了|没练|没去练|缺课|顺延|错过/.test(t)) return rescheduleIntent(d, today, t, adjustable)

  if (/累|疲劳|没睡好|没精神|状态[不差]|酸痛/.test(t)) {
    if (!adjustable) return R('今天没有待做的训练，好好休息。肌肉酸痛通常两三天内缓解，可以轻松走一走。')
    if (!isStrength(adjustable)) return R('今天本来就是低强度日，可以缩短，也可以直接休息。', ['只有15分钟', '改期', '放弃这次'])
    return reduction(d, { sessionId: adjustable.id, mode: 'fatigue', minutes: null, painAreas: [] })
  }

  if (/加重|加重量|太轻/.test(t)) {
    const ids = exs.length ? exs.map((x) => x.id) : [...new Set(Object.values(d.setLogs).map((l) => l.exerciseId))]
    const ok = ids.map((id) => suggestLoad(d, id)).filter((x) => x !== null)
    return R(ok.length ? `${ok.map((s) => `${ex(s.exerciseId).name}：${s.evidence}。`).join('\n')}\n请在今日页对应动作的卡片里确认加重。` : '目前没有动作满足加重条件。\n条件是：同一重量连续两次训练，全部组都做到次数上限，最后一组余力 ≥2，而且没有疼痛。余力要填写，否则无法判断。')
  }

  const ask = findDates(t, today, 'future')[0]?.date ?? today
  if (/吃什么|食谱|菜单/.test(t)) {
    return R(`${fullCn(ask)} 的参考食谱：\n${(['breakfast', 'lunch', 'dinner', 'snack'] as Slot[]).map((s) => `${SLOT_NAME[s]}：${planFor(d, ask, s).name}`).join('\n')}\n都可以在饮食页替换。`)
  }
  if (/练什么|什么训练|安排|今天练|训练内容/.test(t)) return R(dayText(d, ask, today), ask === today && adjustable ? ['只有20分钟', '改期', '有点累'] : undefined)

  if (exs.length) return R(teach(exs[0].id))
  if (/蛋白|热量|卡路里|碳水|脂肪|营养/.test(t)) {
    const x = totals(dayItems(d, today))
    const g = d.goal
    return R(`今天已记录：热量 ${showTotal(x.kcal)} kcal，蛋白质 ${showTotal(x.protein)}g。\n参考范围：蛋白质 ${g.proteinMin}–${g.proteinMax}g/天，脂肪 ${g.fatMin}–${g.fatMax}g/天，其余由碳水补充。${g.kcal ? `你确认的热量参考是 ${g.kcal} kcal。` : '你还没有设热量目标，这没关系。'}`)
  }
  if (/喝水|饮水/.test(t)) return R(`参考 ${d.settings.waterMin / 1000}–${d.settings.waterMax / 1000}L/天，按口渴和出汗调整，不强制达标。`)
  if (/睡眠|睡多久/.test(t)) return R('建议每晚 7–9 小时。睡眠不足时，训练先减量，不要加重。')
  if (/腰围|减肥|减脂|瘦肚子|局部/.test(t)) return R('没有办法只减某个部位的脂肪，也不能保证腰围降多少。稳定完成力量训练、日常快走、蛋白质吃够、睡够，然后每周同条件量一次腰围，看 2–3 周的趋势。')
  if (/谢谢|多谢|好的|^ok|你好|^hi/.test(t)) return R('好。需要记录或改期随时说。', STARTERS)
  return R(FALLBACK, STARTERS)
}

function workoutReport(d: AppData, today: DateStr, t: string): RuleReply | null {
  const parts = splitByExercise(t).map((p) => parseSets(p.text, p.id))
  const some = parts.some((p) => p.sets.length)
  const done = /做了|练了|完成|做完|练完|打卡|记录|刚/.test(t)
  if (!some && !(done && !isQuestion(t))) return null
  if (some && isQuestion(t) && !parts.some((p) => p.sets.length > 1) && !done) return null
  if (/没练|没做|漏|补练|改期|改到|只有|只剩/.test(t)) return null
  const bad = parts.find((p) => p.missing.length)
  if (bad) {
    const e = ex(bad.exerciseId)
    const q = bad.missing.includes('reps')
      ? e.kind === 'cardio' ? `${e.name}做了多少分钟？` : `${e.name}每组实际做了多少${e.kind === 'time' ? '秒' : '次'}？例如“${e.kind === 'time' ? '30/25' : '12/10/8'}”。我不会用计划的数字代替。`
      : `${e.name}用的是单只多重？例如“5kg”；没拿哑铃就说“徒手”。`
    return R(q, undefined, [], { text: t })
  }
  const f = findDates(t, today, 'past')
  const date = f[0]?.date ?? today
  const rs = parts.map((p) => draftWorkout(d, today, { date, exerciseId: p.exerciseId, sets: p.sets }))
  return { text: rs.map((r) => r.text).join('\n\n'), payloads: rs.flatMap((r) => r.payloads), chips: rs.find((r) => r.chips)?.chips }
}

function mealReport(d: AppData, today: DateStr, t: string): RuleReply | null {
  const slot = findSlot(t)
  const ate = /吃了|吃的|喝了|吃完/.test(t)
  if (!ate && !(slot && !isQuestion(t))) return null
  const date = findDates(t, today, 'past')[0]?.date ?? today
  if (slot && /按(照)?(计划|食谱)/.test(t)) {
    const p = planFor(d, date, slot)
    return draftMeal(d, today, { date, slot, items: p.items.map((i) => ({ foodId: i.foodId, name: i.foodId, amount: i.amount, kcalLow: null, kcalHigh: null, protein: null, carb: null, fat: null })) })
  }
  const foods = parseFoods(d, t)
  if (!foods.length) return ate || slot ? R('吃了哪些食物？请带上份量，例如“鸡胸150g、米饭200g”。', undefined, [], { text: t }) : null
  if (!slot) return R('这是哪一餐？', ['早餐', '午餐', '晚餐', '加餐'], [], { text: t })
  return draftMeal(d, today, { date, slot, items: foods.map((f) => ({ ...f, kcalLow: null, kcalHigh: null, protein: null, carb: null, fat: null })) })
}

function rescheduleIntent(d: AppData, today: DateStr, t: string, adjustable?: ScheduledSession): RuleReply {
  const all = Object.values(d.sessions)
  const missed = all.filter((s) => isMissed(s, today)).sort((a, b) => a.date.localeCompare(b.date))
  // “把 X 改到 Y”：Y 是目标；其余日期指要改的那次
  const m = t.match(/(?:改到|改成|挪到|换到|推迟到|延后到|补到)(.*)$/)
  const lead = m ? t.slice(0, m.index) : t
  let target = m ? findDates(m[1], today, 'future')[0]?.date ?? null : null
  if (!target && /补/.test(lead)) {
    // “明天补胸”“周五补周一的胸”
    const f = lead.match(/^(.*?)补/)
    const c = f && findDates(f[1], today, 'future').at(-1)
    if (c && !/没|漏|错过/.test(f![1])) target = c.date
  }
  const kinds = findKinds(lead)
  const refs = findDates(target && !m ? lead.replace(/^.*?补/, '') : lead, today, 'past').map((x) => x.date)
  const wantsMissed = /补|漏|没练|没去|缺课|错过/.test(t)
  const pool = wantsMissed ? missed : all.filter((s) => canAdjust(s))
  let c = pool
  if (refs.length) c = all.filter((s) => !s.isRest && refs.includes(s.date)).concat(all.filter((s) => !s.isRest && refs.includes(s.originalDate) && !refs.includes(s.date)))
  if (kinds.length) c = c.filter((s) => kinds.includes(s.kind))
  if (!refs.length && !kinds.length) c = wantsMissed ? missed : adjustable ? [adjustable] : missed
  if (!wantsMissed && !refs.length && kinds.length) c = c.filter((s) => s.date >= addDays(today, -7)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 1)
  if (!c.length) {
    if (wantsMissed) return R(refs.length ? `${refs.map(fullCn).join('、')} 没有需要补的训练。` : '目前没有漏练的训练。', ['今天练什么'])
    return R('你想改哪一次训练？可以说“把今天的训练改到周六”。', undefined, [], { text: t })
  }
  if (c.length > 1) {
    const strength = c.filter(isStrength)
    const list = (strength.length ? strength : c).slice(-4)
    return R(`有 ${c.length} 次训练还没做，请一次处理一个。建议先补力量课；太久以前的可以放弃，不用全部还清。`, list.map((s) => `补${fullCn(s.date)}的${sessionTitle(s).replace(/ /g, '')}`))
  }
  if (!canAdjust(c[0])) return R(`${fullCn(c[0].date)} 的${sessionTitle(c[0])}已经${c[0].status === 'completed' ? '完成' : c[0].status === 'skipped' ? '放弃' : '开始'}，不能改期。`)
  return reschedule(d, today, { sessionId: c[0].id, targetDate: target, reason: wantsMissed ? '漏练补课' : '时间冲突' })
}

/** 以后某天练不了：给那次训练找别的日子，并且不往那天挪别的训练 */
function futureOff(d: AppData, today: DateStr, date: DateStr, busy: boolean): RuleReply {
  const list = sessionsOn(d, date).filter((s) => !s.isRest)
  const s = list.find((x) => canAdjust(x) && isStrength(x)) ?? list.find(canAdjust)
  if (!s) return R(`${fullCn(date)} 没有需要调整的训练，安心${busy ? '忙你的' : '休息'}就好。`)
  return reschedule(d, today, { sessionId: s.id, targetDate: null, reason: busy ? '时间冲突' : '那天不想练' }, { busy: [date] })
}

function switchTopic(d: AppData, today: DateStr, cur: ScheduledSession | undefined, want: string, avoid: SessionKind[]): RuleReply {
  if (!cur && !want) {
    // 今天没有可调整的训练：说的是接下来的那一次
    const s = avoid.length ? Object.values(d.sessions).filter((x) => canAdjust(x) && x.date > today && avoid.includes(x.kind)).sort((a, b) => a.date.localeCompare(b.date))[0] : undefined
    if (!s) return R('今天没有待做的训练，可以休息。已经开始的训练做到哪里就记到哪里，直接结束即可。')
    const r = reschedule(d, today, { sessionId: s.id, targetDate: null, reason: '不想练这个部位' }, { busy: [s.date] })
    return { ...r, text: `偶尔换一下可以，但不要长期跳过某个部位。\n${r.text}` }
  }
  const line = `长期主线是${LONG_TERM_GOAL}。`
  const kinds = findKinds(want)
  const next = kinds.length ? Object.values(d.sessions).filter((s) => canAdjust(s) && s.date >= addDays(today, -7) && s.date !== today && kinds.includes(s.kind)).sort((a, b) => a.date.localeCompare(b.date))[0] : undefined
  if (cur && kinds.includes(cur.kind)) return R(`${line}\n今天的“${sessionTitle(cur)}”就包含你想练的部位，按计划练就好。`, ['只有20分钟'])
  const out: ProposalPayload[] = []
  const lines = [line]
  if (cur) lines.push(`今天原定“${sessionTitle(cur)}”。偶尔换一下可以，但不要长期跳过某个部位。`)
  if (next) {
    const r = reschedule(d, today, { sessionId: next.id, targetDate: today, reason: '想先练其他部位' })
    if (r.payloads.length && r.text.includes('可以改到')) { lines.push(`可以把“${sessionTitle(next)}”提前到今天，今天的内容顺延：`); out.push(...r.payloads) }
    else {
      const hot = cur ? overlap(cur.kind, next.kind) : []
      lines.push(`把“${sessionTitle(next)}”提前到今天不安全${hot.length ? `（和相邻训练都会练到${hot.join('、')}）` : '，会和前后训练恢复不足'}。`)
    }
  }
  if (cur) {
    const r = reduction(d, { sessionId: cur.id, mode: 'time', minutes: 20, painAreas: [] })
    lines.push('也可以把今天缩短到 20 分钟：')
    out.push(...r.payloads)
  }
  if (!cur && !next) lines.push('接下来一段时间没有找到对应的训练。')
  if (out.length) lines.push('都不选，就保持原计划。')
  return R(lines.join('\n'), cur ? ['改期', '放弃这次'] : undefined, out)
}

function dayText(d: AppData, date: DateStr, today: DateStr): string {
  const list = sessionsOn(d, date)
  const name = date === today ? '今天' : fullCn(date)
  if (!list.length) return `${name}没有安排训练。`
  return list.map((s) => s.isRest ? `${name}是休息日，可以散步 20 分钟，不做也没关系。`
    : `${name}：${sessionTitle(s)}（${PHASE_NAME[s.phase]}，约 ${estimateMinutes(s)} 分钟）\n${activeItems(s).map((i) => `· ${ex(i.exerciseId).name} ${doseText(i)}`).join('\n')}`).join('\n\n')
}
function teach(id: string): string {
  const e = ex(id)
  return `${e.name}\n起始：${e.start}\n${e.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n呼吸：${e.breath}\n常见错误：${e.mistakes.join('、')}\n替代：${e.alternatives.join('、')}`
}
