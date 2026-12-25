import { z } from 'zod'
import { hasExercise, ex } from '../data/exercises'
import { KIND_INFO } from '../data/plan'
import { SLOT_NAME } from '../data/meals'
import { valueOf } from '../domain/nutrition'
import type { AppData } from '../domain/types'
import { isDateStr } from '../lib/date'
import { COLLECTIONS, defaultGoal, defaultProfile, defaultSettings } from './db'

export const SCHEMA_VERSION = 3
const APP = 'fit84'

const date = z.string().refine(isDateStr, '日期格式应为 YYYY-MM-DD')
const num = z.number().finite()
const opt = num.optional()
const nn = num.min(0).nullable()
const exId = z.string().refine(hasExercise, '未知动作')
const slot = z.enum(['breakfast', 'lunch', 'dinner', 'snack'])
const status = z.enum(['pending', 'partial', 'completed', 'deferred', 'skipped'])
const item = z.looseObject({
  exerciseId: exId, sets: num.int().min(1).max(20), unit: z.enum(['次', '秒', '分钟']), min: num, max: num,
  priority: z.enum(['main', 'accessory']), omitted: z.boolean().optional(),
})
const session = z.looseObject({
  id: z.string(), originalDate: date, date, dayIndex: num, week: num, phase: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  kind: z.enum(Object.keys(KIND_INFO) as [string, ...string[]]), isRest: z.boolean(), items: z.array(item), version: num, status,
  completedDate: date.optional(),
})
const planItem = z.looseObject({ foodId: z.string(), amount: num.min(0) })
const eaten = z.looseObject({
  id: z.string(), name: z.string(), unit: z.enum(['g', 'ml', '份']), amount: num.min(0).nullable(), basis: num.positive(),
  kcal: nn, protein: nn, carb: nn, fat: nn, source: z.string(),
})
const patch = z.looseObject({ sessionId: z.string(), version: num, before: z.looseObject({}), after: z.looseObject({}) })
const option = z.looseObject({ key: z.string(), title: z.string(), reason: z.string(), patches: z.array(patch), notes: z.array(z.string()) })
const rec = <T extends z.ZodType>(t: T) => z.record(z.string(), t).superRefine((o, c) => {
  for (const [k, v] of Object.entries(o)) if ((v as { id?: string }).id !== k) c.addIssue({ code: 'custom', message: `记录 ${k} 的编号不一致` })
})
const dataSchema = z.object({
  profile: z.looseObject({ id: z.literal('me'), onboarded: z.boolean(), age: num, height: num, weight: num, injuries: z.array(z.string()), allergies: z.array(z.string()) }),
  settings: z.looseObject({ id: z.literal('settings'), startDate: date, restCompound: num, restIsolation: num, maxWeight: opt, step: opt }),
  goal: z.looseObject({ id: z.literal('goal'), proteinMin: num, proteinMax: num, fatMin: num, fatMax: num, kcal: opt }),
  sessions: rec(session),
  setLogs: rec(z.looseObject({ id: z.string(), sessionId: z.string(), exerciseId: exId, setIndex: num.int().min(0), side: z.enum(['both', 'L', 'R']), date, weight: opt, reps: opt, seconds: opt, minutes: opt, rir: opt, at: num })),
  notes: rec(z.looseObject({ id: z.string(), sessionId: z.string(), exerciseId: exId })),
  targets: rec(z.looseObject({ id: exId, weight: num, confirmedAt: num })),
  measurements: rec(z.looseObject({ id: z.string(), date, weight: opt, waist: opt, chest: opt, arm: opt, pushups: opt, plank: opt, benchWeight: opt })),
  foods: rec(z.looseObject({ id: z.string(), name: z.string(), unit: z.enum(['g', 'ml']), basis: num.positive(), kcal: nn, protein: nn, carb: nn, fat: nn, state: z.string(), group: z.string(), source: z.string() })),
  mealPlans: rec(z.looseObject({ id: z.string(), date, slot, name: z.string(), items: z.array(planItem) })),
  favorites: rec(z.looseObject({ id: z.string(), name: z.string(), items: z.array(planItem) })),
  mealLogs: rec(z.looseObject({ id: z.string(), date, slot, items: z.array(eaten) })),
  water: rec(z.looseObject({ id: z.string(), date, ml: num.positive() })),
  sleep: rec(z.looseObject({ id: z.string(), date, hours: opt, recovery: opt, fatigue: opt, hunger: opt })),
  changes: rec(z.looseObject({ id: z.string(), at: num, title: z.string(), patches: z.array(patch) })),
  proposals: rec(z.looseObject({
    id: z.string(), at: num, status: z.enum(['pending', 'confirmed', 'rejected', 'expired']),
    payload: z.discriminatedUnion('type', [
      z.looseObject({ type: z.literal('schedule'), option }),
      z.looseObject({ type: z.literal('workoutLog'), draft: z.looseObject({ sessionId: z.string(), date, exerciseId: exId, sets: z.array(z.looseObject({ side: z.enum(['both', 'L', 'R']) })) }) }),
      z.looseObject({ type: z.literal('mealLog'), draft: z.looseObject({ date, slot, items: z.array(eaten) }) }),
      z.looseObject({ type: z.literal('water'), date, ml: num }),
      z.looseObject({ type: z.literal('sleep'), date, hours: num }),
      z.looseObject({ type: z.literal('measurement'), date, values: z.looseObject({}) }),
    ]),
  })),
  chat: rec(z.looseObject({ id: z.string(), at: num, role: z.enum(['user', 'assistant']), text: z.string() })),
  revisions: rec(z.looseObject({ id: z.string(), at: num, version: num, startDate: date, longTermGoal: z.string() })),
})

/** 版本 1：只有训练；版本 2：增加饮食与恢复；版本 3：增加改期、聊天与计划修订 */
type Raw = Record<string, unknown>
const obj = (x: unknown): Raw => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Raw) : {})
const MIGRATIONS: Record<number, (d: Raw) => Raw> = {
  1: (d) => ({ ...d, foods: {}, mealPlans: {}, favorites: {}, mealLogs: {}, water: {}, sleep: {}, goal: defaultGoal() }),
  2: (d) => ({
    ...d, changes: {}, proposals: {}, chat: {}, revisions: {},
    sessions: Object.fromEntries(Object.entries(obj(d.sessions)).map(([k, v]) => {
      const s = obj(v)
      return [k, { ...s, version: s.version ?? 1, date: s.date ?? s.originalDate }]
    })),
  }),
}

export function exportJson(d: AppData): string {
  const { proxyToken: _t, ...settings } = d.settings
  return JSON.stringify({ app: APP, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data: { ...d, settings } }, null, 1)
}
export interface ParsedBackup { data: AppData; from: number; exportedAt?: string }
export function parseBackup(text: string): ParsedBackup {
  let raw: Raw
  try { raw = JSON.parse(text) } catch { throw new Error('文件不是有效的 JSON，没有改动任何数据') }
  if (raw?.app !== APP || typeof raw.schemaVersion !== 'number' || !raw.data || typeof raw.data !== 'object') throw new Error('这不是本 App 导出的备份文件')
  const from = raw.schemaVersion
  if (from > SCHEMA_VERSION) throw new Error('备份来自更新版本的 App，请先更新再导入')
  if (!Number.isInteger(from) || from < 1) throw new Error('无法识别的备份版本')
  let d = raw.data as Raw
  for (let v = from; v < SCHEMA_VERSION; v++) d = MIGRATIONS[v](d)
  d = { ...d, profile: { ...defaultProfile(), ...obj(d.profile) }, settings: { ...defaultSettings(), ...obj(d.settings) }, goal: { ...defaultGoal(), ...obj(d.goal) } }
  const r = dataSchema.safeParse(d)
  if (!r.success) {
    const i = r.error.issues[0]
    throw new Error(`备份内容有误（${i.path.join('.') || '根节点'}：${i.message}），没有改动任何数据`)
  }
  const data = r.data as unknown as AppData
  const orphan = Object.values(data.setLogs).find((l) => !data.sessions[l.sessionId])
  if (orphan) throw new Error(`备份内容有误：记录 ${orphan.id} 找不到对应的训练，没有改动任何数据`)
  return { data, from, exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : undefined }
}
export const backupCounts = (d: AppData) => ({
  sets: Object.keys(d.setLogs).length, meals: Object.keys(d.mealLogs).length, body: Object.keys(d.measurements).length,
  recovery: Object.keys(d.sleep).length + Object.keys(d.water).length,
})

/* ---------- CSV ---------- */
function cell(v: unknown): string {
  if (v === undefined || v === null) return ''
  let s = String(v)
  if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const csv = (rows: unknown[][]) => '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')
const byDate = <T extends { date: string }>(o: Record<string, T>) => Object.values(o).sort((a, b) => a.date.localeCompare(b.date))
const r1 = (n: number | null) => (n === null ? '未知' : Math.round(n * 10) / 10)

export function trainingCsv(d: AppData): string {
  const rows = byDate(d.setLogs).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at).map((l) => {
    const s = d.sessions[l.sessionId]
    const n = d.notes[`${l.sessionId}:${l.exerciseId}`]
    return [l.date, s?.originalDate, s && KIND_INFO[s.kind].name, s?.status, ex(l.exerciseId).name, l.setIndex + 1, { both: '', L: '左', R: '右' }[l.side], l.weight, l.reps, l.seconds, l.minutes, l.rir, n?.pain ? '是' : '', n?.note]
  })
  return csv([['日期', '原计划日期', '训练', '状态', '动作', '组', '侧', '单只重量kg', '次数', '秒', '分钟', '余力RIR', '疼痛', '备注'], ...rows])
}
export function dietCsv(d: AppData): string {
  const rows = byDate(d.mealLogs).flatMap((m) => m.items.map((i) => [m.date, SLOT_NAME[m.slot], i.name, i.amount ?? '未知', i.unit, r1(valueOf(i, 'kcal')), r1(valueOf(i, 'protein')), r1(valueOf(i, 'carb')), r1(valueOf(i, 'fat')), i.source]))
  return csv([['日期', '餐次', '食物', '份量', '单位', '热量kcal', '蛋白质g', '碳水g', '脂肪g', '来源'], ...rows])
}
export function recoveryCsv(d: AppData): string {
  const water = new Map<string, number>()
  for (const w of Object.values(d.water)) water.set(w.date, (water.get(w.date) ?? 0) + w.ml)
  const dates = [...new Set([...water.keys(), ...Object.keys(d.sleep)])].sort()
  return csv([['日期', '饮水ml', '睡眠小时', '恢复1-5', '疲劳1-5', '饥饿1-5', '备注'], ...dates.map((x) => { const s = d.sleep[x]; return [x, water.get(x), s?.hours, s?.recovery, s?.fatigue, s?.hunger, s?.note] })])
}
export function bodyCsv(d: AppData): string {
  return csv([['日期', '体重kg', '腰围cm', '胸围cm', '臂围cm', '俯卧撑个', '平板支撑秒', '卧推kg/手'], ...byDate(d.measurements).map((m) => [m.date, m.weight, m.waist, m.chest, m.arm, m.pushups, m.plank, m.benchWeight])])
}
export { COLLECTIONS }
