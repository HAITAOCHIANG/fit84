import { FOODS } from '../data/foods'
import { mealTemplate, SLOTS } from '../data/meals'
import { weekday, type DateStr } from '../lib/date'
import type { Allergen, AppData, EatenItem, Food, MealPlan, MealTemplate, PlanItem, Slot } from './types'

export const NUTRIENTS = ['kcal', 'protein', 'carb', 'fat'] as const
export type Nutrient = (typeof NUTRIENTS)[number]
export interface Total { sum: number; unknown: number; count: number }
export type Totals = Record<Nutrient, Total>

const SEED = new Map(FOODS.map((f) => [f.id, f]))
export const foodOf = (data: Pick<AppData, 'foods'>, id: string): Food | undefined => data.foods[id] ?? SEED.get(id)
export function allFoods(data: Pick<AppData, 'foods'>): Food[] {
  const custom = Object.values(data.foods).filter((f) => !SEED.has(f.id))
  return [...custom, ...FOODS.map((f) => data.foods[f.id] ?? f)]
}

/** 每 100 单位数值 × 实际份量 ÷ 100；缺失即未知（null），绝不当作 0 */
export function valueOf(i: Pick<EatenItem, 'amount' | 'basis' | Nutrient>, n: Nutrient): number | null {
  const v = i[n]
  return v === null || i.amount === null ? null : (v * i.amount) / i.basis
}
export function totals(items: EatenItem[]): Totals {
  const t = Object.fromEntries(NUTRIENTS.map((n) => [n, { sum: 0, unknown: 0, count: items.length }])) as Totals
  for (const i of items) for (const n of NUTRIENTS) {
    const v = valueOf(i, n)
    if (v === null) t[n].unknown++
    else t[n].sum += v
  }
  return t
}
/** 全部未知时显示“未知”；部分未知时标出至少值 */
export function showTotal(t: Total, digits = 0): string {
  if (t.count && t.unknown === t.count) return '未知'
  return `${t.unknown ? '≥' : ''}${t.sum.toFixed(digits)}`
}

export function toEaten(data: Pick<AppData, 'foods'>, p: { foodId: string; amount: number | null }, id: string): EatenItem {
  const f = foodOf(data, p.foodId)
  if (!f) return { id, foodId: p.foodId, name: '已删除的食物', unit: 'g', amount: p.amount, basis: 100, kcal: null, protein: null, carb: null, fat: null, source: '未知' }
  return { id, foodId: f.id, name: f.name, unit: f.unit, amount: p.amount, basis: f.basis, kcal: f.kcal, protein: f.protein, carb: f.carb, fat: f.fat, source: f.source }
}

export const mealId = (date: DateStr, slot: Slot) => `${date}:${slot}`
export function planFor(data: Pick<AppData, 'mealPlans'>, date: DateStr, slot: Slot): MealPlan {
  const o = data.mealPlans[mealId(date, slot)]
  if (o) return o
  return { ...mealTemplate(weekday(date), slot), id: mealId(date, slot), date, slot }
}
export function planTotals(data: Pick<AppData, 'foods'>, items: PlanItem[]): Totals {
  return totals(items.map((p, i) => toEaten(data, p, String(i))))
}
export function allergensIn(data: Pick<AppData, 'foods'>, items: PlanItem[], mine: Allergen[]): Allergen[] {
  if (!mine.length) return []
  const s = new Set(items.flatMap((p) => foodOf(data, p.foodId)?.allergens ?? []))
  return mine.filter((a) => s.has(a))
}
export const dayItems = (data: Pick<AppData, 'mealLogs'>, date: DateStr): EatenItem[] =>
  SLOTS.flatMap((s) => data.mealLogs[mealId(date, s)]?.items ?? [])

export const ACTIVITY = [
  { v: 1.2, name: '久坐为主', desc: '大部分时间坐着，很少运动' },
  { v: 1.375, name: '轻度活动', desc: '每周运动 1–3 次' },
  { v: 1.55, name: '中度活动', desc: '每周运动 3–5 次' },
  { v: 1.725, name: '高度活动', desc: '每周运动 6–7 次，或体力工作' },
]
/** Mifflin-St Jeor × 活动系数，取整到 10 kcal */
export function maintenance(p: { sex: 'male' | 'female'; weight: number; height: number; age: number; activity: number }): number {
  const bmr = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'male' ? 5 : -161)
  return Math.round((bmr * p.activity) / 10) * 10
}

export interface ShopLine { food: Food; amount: number; note: string }
export function shoppingList(data: Pick<AppData, 'foods' | 'mealPlans'>, dates: DateStr[], people: number, includeSnack = true): ShopLine[] {
  const sum = new Map<string, number>()
  for (const d of dates) for (const s of SLOTS) {
    if (s === 'snack' && !includeSnack) continue
    for (const i of planFor(data, d, s).items) sum.set(i.foodId, (sum.get(i.foodId) ?? 0) + i.amount * people)
  }
  const out: ShopLine[] = []
  for (const [id, amount] of sum) {
    const food = foodOf(data, id)
    if (food) out.push({ food, amount, note: shopNote(food) })
  }
  return out.sort((a, b) => a.food.group.localeCompare(b.food.group, 'zh') || b.amount - a.amount)
}
function shopNote(f: Food): string {
  if (f.id === 'egg') return '约 50g/个（去壳）'
  if (f.state !== '熟') return ''
  if (f.group === '主食') return f.id.includes('potato') ? '熟重；生重略有不同' : '熟重；干货用量明显更少，看包装'
  if (f.group === '蔬菜') return '熟重；生重通常略多'
  return '熟重；生重通常更多，看包装'
}
export type { MealTemplate }
