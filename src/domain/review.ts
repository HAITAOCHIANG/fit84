import { EXERCISES } from '../data/exercises'
import { PHASE_NAME } from '../data/plan'
import { SLOTS } from '../data/meals'
import { addDays, diffDays, range, type DateStr } from '../lib/date'
import { dayItems, mealId, totals } from './nutrition'
import { PLAN_DAYS, phaseOf } from './plan'
import { runsOf } from './progression'
import { isMissed } from './session'
import { avg7, currentWeek, series, weekStats, type WeekStats } from './stats'
import type { AppData } from './types'

export interface Trend { exerciseId: string; name: string; weight: number; unit: string; from: number; to: number; dates: [DateStr, DateStr] }
export interface Review {
  stats: WeekStats
  trends: Trend[]
  weight: { now: { avg: number; n: number } | null; prev: { avg: number; n: number } | null }
  waist: { first: number; last: number; days: number } | null
  sleep: { hours: number | null; recovery: number | null; fatigue: number | null; hunger: number | null; n: number }
  diet: { days: number; meals: number; protein: number | null; proteinPartial: boolean }
  advice: { text: string; basis: string }[]
  unknowns: string[]
  nextFocus: string
  todo: string[]
}
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)

/** 同动作、同重量下，每组平均次数的变化（近 4 周首末两次） */
export function strengthTrends(data: AppData, until: DateStr): Trend[] {
  const out: Trend[] = []
  for (const e of EXERCISES.filter((x) => x.kind !== 'cardio')) {
    const runs = runsOf(data, e.id, addDays(until, 1)).filter((r) => r.date > addDays(until, -28))
    const last = runs.at(-1)
    if (!last) continue
    const w = last.logs[0].weight ?? 0
    const same = runs.filter((r) => r.logs.every((l) => (l.weight ?? 0) === w))
    if (same.length < 2) continue
    const val = (r: (typeof runs)[number]) => mean(r.logs.map((l) => l.reps ?? l.seconds ?? 0))!
    out.push({ exerciseId: e.id, name: e.name, weight: w, unit: last.item.unit, from: val(same[0]), to: val(same.at(-1)!), dates: [same[0].date, same.at(-1)!.date] })
  }
  return out
}

export function weeklyReview(data: AppData, today: DateStr, week = currentWeek(data.settings.startDate, today)): Review {
  const stats = weekStats(data, week, today)
  const end = stats.to < today ? stats.to : today
  const days = range(stats.from, 7)
  const trends = strengthTrends(data, end)
  const sl = days.map((d) => data.sleep[d]).filter(Boolean)
  const pick = (k: 'hours' | 'recovery' | 'fatigue' | 'hunger') => mean(sl.map((s) => s[k]).filter((x): x is number => x !== undefined))
  const sleep = { hours: pick('hours'), recovery: pick('recovery'), fatigue: pick('fatigue'), hunger: pick('hunger'), n: sl.length }
  const fed = days.filter((d) => dayItems(data, d).length)
  const pr = fed.map((d) => totals(dayItems(data, d)).protein)
  const diet = {
    days: fed.length, meals: days.reduce((a, d) => a + SLOTS.filter((s) => data.mealLogs[mealId(d, s)]?.items.length).length, 0),
    protein: mean(pr.map((p) => p.sum)), proteinPartial: pr.some((p) => p.unknown > 0),
  }
  const waistS = series(data, 'waist').filter((p) => p.date <= end)
  const waist = waistS.length >= 2 ? { first: waistS[0].v, last: waistS.at(-1)!.v, days: diffDays(waistS[0].date, waistS.at(-1)!.date) } : null
  const weight = { now: avg7(data, end), prev: avg7(data, addDays(end, -7)) }

  const advice: Review['advice'] = []
  const unknowns: string[] = []
  const up = trends.filter((t) => t.to > t.from).length
  const down = trends.filter((t) => t.to < t.from).length
  const observed = diffDays(data.settings.startDate, end) + 1
  const tired = sleep.n >= 3 && ((sleep.fatigue ?? 0) >= 3.5 || (sleep.recovery ?? 5) <= 2.5 || (sleep.hunger ?? 0) >= 4)
  if (tired) advice.push({ text: '先检查睡眠和进食：疲劳或饥饿偏高。优先睡够、适当多吃主食，不建议再减少热量。', basis: `本周 ${sleep.n} 天恢复记录` })
  if (down > up && trends.length >= 2) advice.push({ text: '力量有下降，检查恢复和进食是否足够，下周不要加重。', basis: `${down} 个动作在同重量下次数减少` })
  if (observed < 14) unknowns.push('记录不足两周，暂不建议调整训练量或饮食')
  else if (waist && waist.days >= 14) {
    const d = waist.last - waist.first
    if (d <= -1 && up >= down && up > 0) advice.push({ text: '腰围下降而且力量提高，维持现在的方案就好。', basis: `${waist.days} 天腰围 ${waist.first}→${waist.last}cm` })
    else if (Math.abs(d) < 1 && waist.days >= 21 && !tired) advice.push({ text: '腰围三周以上没有明显变化。如果你仍想减脂，可以讨论小幅调整，由你决定要不要改。', basis: `${waist.days} 天腰围 ${waist.first}→${waist.last}cm` })
  }
  if (!waist) unknowns.push('腰围记录少于两次，变化未知')
  if (!weight.now) unknowns.push('近 7 天没有体重记录')
  if (!trends.length) unknowns.push('同动作同重量的记录少于两次，力量趋势未知')
  if (!sleep.n) unknowns.push('本周没有睡眠和恢复记录')
  if (diet.days < 4) unknowns.push(`本周只有 ${diet.days} 天有饮食记录，平均值参考意义有限`)

  const nextIdx = Math.min(PLAN_DAYS, week * 7 + 1)
  const nw = Math.ceil(nextIdx / 7)
  const nextFocus = week >= 12 ? '12 周目标周期结束：回顾表现，再决定是否开始新一轮'
    : `第 ${nw} 周 · ${PHASE_NAME[phaseOf(nextIdx)]}。先完成 4 次力量课，动作标准优先于加重${nw === 4 || nw === 8 ? '；疲劳明显时可减量约 1/3' : ''}`
  const todo = Object.values(data.sessions).filter((s) => isMissed(s, today)).sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => s.id)
  return { stats, trends, weight, waist, sleep, diet, advice, unknowns, nextFocus, todo }
}
