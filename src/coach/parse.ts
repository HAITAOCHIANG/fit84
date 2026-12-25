import { EXERCISES, ex } from '../data/exercises'
import { addDays, weekday, type DateStr } from '../lib/date'
import { allFoods } from '../domain/nutrition'
import type { AppData, BodyArea, Food, SessionKind, Side, Slot } from '../domain/types'

const CN: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
function cnNum(s: string): number {
  if (!s.includes('十')) return [...s].reduce((a, c) => a * 10 + CN[c], 0)
  const [a, b] = s.split('十')
  return (a ? CN[a] : 1) * 10 + (b ? CN[b] : 0)
}
/** 全角转半角、单位统一、把“量词前的中文数字”转成阿拉伯数字 */
export function normalize(t: string): string {
  return t.replace(/[０-９．／％]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).toLowerCase()
    .replace(/公斤|千克|kgs?|ＫＧ/g, 'kg').replace(/毫升/g, 'ml').replace(/克(?!力)/g, 'g')
    .replace(/[零一二两三四五六七八九十]+(?=\s*(?:组|次|个|秒|分钟|小时|kg|斤|g|ml|碗|片|杯|根|份|罐|勺|块|张|包))/g, (m) => String(cnNum(m)))
    .replace(/半(?=\s*(?:碗|杯|根|份|罐|个(?!小时)))/g, '0.5').replace(/×|\*/g, 'x')
}

const WD = '日一二三四五六'
export interface FoundDate { date: DateStr; text: string }
/** past：取最近的过去（含今天）；future：取最近的将来（含今天） */
export function findDates(t: string, today: DateStr, dir: 'past' | 'future'): FoundDate[] {
  const out: (FoundDate & { i: number })[] = []
  const add = (m: RegExpMatchArray, date: DateStr) => out.push({ date, text: m[0], i: m.index! })
  const rel: Record<string, number> = { 今天: 0, 今晚: 0, 今早: 0, 昨天: -1, 昨晚: -1, 前天: -2, 明天: 1, 明晚: 1, 后天: 2 }
  for (const m of t.matchAll(/今天|今晚|今早|昨天|昨晚|前天|明天|明晚|后天/g)) add(m, addDays(today, rel[m[0]]))
  for (const m of t.matchAll(/(上|下)?(?:周|星期|礼拜)([日天一二三四五六])/g)) {
    const w = m[2] === '天' ? 0 : WD.indexOf(m[2])
    let diff = w - weekday(today)
    if (m[1] === '下') diff = ((w + 6) % 7) + 7 - ((weekday(today) + 6) % 7)
    else if (m[1] === '上') diff = ((w + 6) % 7) - 7 - ((weekday(today) + 6) % 7)
    else if (dir === 'past' && diff > 0) diff -= 7
    else if (dir === 'future' && diff < 0) diff += 7
    add(m, addDays(today, diff))
  }
  for (const m of t.matchAll(/(\d{1,2})月(\d{1,2})[日号]?/g)) {
    const y = Number(today.slice(0, 4))
    const mk = (yy: number) => `${yy}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
    const c = [y - 1, y, y + 1].map(mk).sort((a, b) => Math.abs(Date.parse(a) - Date.parse(today)) - Math.abs(Date.parse(b) - Date.parse(today)))
    if (!Number.isNaN(Date.parse(c[0]))) add(m, c[0])
  }
  return out.sort((a, b) => a.i - b.i)
}

const NAMES = EXERCISES.filter((e) => e.id !== 'easy-walk').flatMap((e) => [e.name, ...e.aliases].map((n) => ({ id: e.id, n: n.toLowerCase() }))).sort((a, b) => b.n.length - a.n.length)
export function findExercises(t: string): { id: string; text: string; i: number }[] {
  const out: { id: string; text: string; i: number }[] = []
  let rest = t
  for (const { id, n } of NAMES) {
    let i: number
    while ((i = rest.indexOf(n)) >= 0) {
      out.push({ id, text: n, i })
      rest = rest.slice(0, i) + '\u0000'.repeat(n.length) + rest.slice(i + n.length)
    }
  }
  return out.sort((a, b) => a.i - b.i)
}

export interface ParsedSet { reps: number | null; seconds: number | null; minutes: number | null; weight: number | null; rir: number | null; side: Side }
export interface ParsedReport { exerciseId: string; sets: ParsedSet[]; missing: ('weight' | 'reps')[] }
const LIST = String.raw`\d{1,3}(?:\s*[/、,，\s]\s*\d{1,3})+(?!\s*(?:kg|\.\d))`

/** 从一句话里提取某动作的实际组数。只取用户明说的数字，缺的标为 missing。 */
export function parseSets(raw: string, exerciseId: string): ParsedReport {
  const e = ex(exerciseId)
  const timed = e.kind === 'time'
  let t = ` ${raw} `
  const blank = (): ParsedSet => ({ reps: null, seconds: null, minutes: null, weight: null, rir: null, side: 'both' })
  if (e.kind === 'cardio') {
    const m = t.match(/(\d+)\s*(?:分钟|min)/) ?? null
    const h = t.match(/(\d+(?:\.\d+)?)\s*个?小时/)
    const minutes = m ? Number(m[1]) : h ? Math.round(Number(h[1]) * 60) : null
    return { exerciseId, sets: minutes === null ? [] : [{ ...blank(), minutes }], missing: minutes === null ? ['reps'] : [] }
  }
  let rir: number | null = null
  t = t.replace(/(?:rir|余力|还能再?做|还剩)\s*[:：=是]?\s*(\d{1,2})\s*(?:次|个)?/i, (_, n) => { rir = Number(n); return ' ' })
  const mk = (v: number, side: Side = 'both', weight: number | null = null): ParsedSet => ({ ...blank(), ...(timed ? { seconds: v } : { reps: v }), side, weight })
  let sets: ParsedSet[] = []
  // 每组重量不同：5kg 12次，7.5kg 10次
  const pairs = [...t.matchAll(/(\d+(?:\.\d+)?)\s*kg\s*x?\s*(\d{1,3})(?:\s*(?:次|个)|(?=\s*[，,;；、/ ]))/g)]
  if (pairs.length >= 2 && !timed) sets = pairs.map((m) => mk(Number(m[2]), 'both', Number(m[1])))
  let weight: number | null = null
  const wm = t.match(/(\d+(?:\.\d+)?)\s*kg/)
  if (wm) weight = Number(wm[1])
  else if (/徒手|自重|空手/.test(t) && e.kind === 'load') weight = 0
  if (!sets.length) {
    const u = t.replace(/\d+(?:\.\d+)?\s*kg/g, ' ')
    const minutes = timed ? u.match(/(\d+)\s*分钟/) : null
    const nums = (s: string) => s.match(/\d+/g)!.map(Number)
    const L = u.match(new RegExp(`左[侧边手腿]?[^\\d右]{0,4}(${LIST}|\\d{1,3})`))
    const R = u.match(new RegExp(`右[侧边手腿]?[^\\d左]{0,4}(${LIST}|\\d{1,3})`))
    const ns = u.match(/(\d{1,2})\s*组/)
    if (e.unilateral && L && R) sets = [...nums(L[1]).map((v) => mk(v, 'L')), ...nums(R[1]).map((v) => mk(v, 'R'))]
    else {
      const list = u.replace(/\d{1,2}\s*组/, ' ').match(new RegExp(LIST))
      const x = u.match(/(\d{1,2})\s*x\s*(\d{1,3})/)
      const per = u.replace(/\d{1,2}\s*组/, ' ').match(timed ? /(\d{1,3})\s*秒?/ : /(\d{1,3})\s*(?:次|个|下)?/)
      if (list) sets = nums(list[0]).map((v) => mk(v))
      else if (x) sets = Array.from({ length: Number(x[1]) }, () => mk(Number(x[2])))
      else if (minutes) sets = Array.from({ length: ns ? Number(ns[1]) : 1 }, () => mk(Number(minutes[1]) * 60))
      else if (per) sets = Array.from({ length: ns ? Number(ns[1]) : 1 }, () => mk(Number(per[1])))
    }
  }
  sets = sets.slice(0, 20)
  if (e.kind === 'load') sets.forEach((s) => { s.weight ??= weight })
  if (rir !== null && sets.length) for (const s of sets.filter((s, i) => i === sets.length - 1 || (s.side === 'L' && sets[i + 1]?.side === 'R'))) s.rir = rir
  const missing: ParsedReport['missing'] = []
  if (!sets.length) missing.push('reps')
  if (e.kind === 'load' && (sets.length ? sets.some((s) => s.weight === null) : weight === null)) missing.push('weight')
  return { exerciseId, sets, missing }
}

/** 一句话含多个动作时，按标点归属到各自动作 */
export function splitByExercise(t: string): { id: string; text: string }[] {
  const all = findExercises(t)
  if (new Set(all.map((x) => x.id)).size <= 1) return all.length ? [{ id: all[0].id, text: strip(t) }] : []
  const out: { id: string; text: string }[] = []
  for (const part of t.split(/[，,；;。\n]|然后|接着/)) {
    const f = findExercises(part)
    if (!f.length) { if (out.length) out.at(-1)!.text += ` ${part}`; continue }
    f.forEach((x, k) => {
      const seg = part.slice(k ? x.i : 0, f[k + 1]?.i)
      const prev = out.find((o) => o.id === x.id)
      if (prev) prev.text += ` ${seg}`; else out.push({ id: x.id, text: seg })
    })
  }
  return out.map((o) => ({ ...o, text: strip(o.text) }))
  function strip(s: string) {
    let r = s
    for (const f of findExercises(s)) r = r.replace(f.text, ' ')
    return r.replace(/\d{1,2}月\d{1,2}[日号]?|\d{4}-\d{2}-\d{2}/g, ' ')
  }
}

export function findSlot(t: string): Slot | null {
  if (/早餐|早饭|早上吃|今早/.test(t)) return 'breakfast'
  if (/午餐|午饭|中饭|中午/.test(t)) return 'lunch'
  if (/晚餐|晚饭|晚上吃|今晚吃/.test(t)) return 'dinner'
  if (/加餐|零食|夜宵|宵夜|下午茶/.test(t)) return 'snack'
  return null
}
export interface ParsedFood { foodId: string | null; name: string; amount: number | null }
const UNIT = '(g|ml|个|碗|片|杯|根|份|罐|勺|块|张|包|小把|格|茶匙|品脱)'
function amountOf(f: Food, n: number, u: string): number | null {
  if (u === 'g' || u === 'ml') return n
  const s = f.serving
  if (!s) return null
  const m = s.label.match(/^(\d+|半)?(.+)$/)!
  const base = m[1] === '半' ? 0.5 : Number(m[1] ?? 1)
  return m[2].endsWith(u) || u === '份' ? Math.round((n * s.amount) / base) : null
}
export function parseFoods(d: Pick<AppData, 'foods'>, raw: string): ParsedFood[] {
  const names = allFoods(d).flatMap((f) => [f.name, ...(f.aliases ?? [])].map((n) => ({ f, n: n.toLowerCase() }))).sort((a, b) => b.n.length - a.n.length)
  const out: ParsedFood[] = []
  const body = raw.replace(/(?:昨天|今天|前天|昨晚|今晚|今早|早上|中午|晚上|早餐|早饭|午餐|午饭|中饭|晚餐|晚饭|加餐|零食|夜宵|宵夜|下午茶|我|刚刚?|吃了|吃的是?|喝了|又|还有|外加|了点?)/g, (m) => (/吃|喝|还有|外加/.test(m) ? '、' : ''))
  for (const part of body.split(/[、，,；;。\n+＋]|和(?!牛)|加(?!餐)|配/)) {
    const p = part.trim()
    if (!p) continue
    let rest = p
    let hit = false
    for (const { f, n } of names) {
      const i = rest.indexOf(n)
      if (i < 0) continue
      const after = rest.slice(i + n.length), before = rest.slice(0, i)
      const a = after.match(new RegExp(`^\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}`))
      const b = before.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${UNIT}\\s*的?\\s*$`))
      const m = b ?? a
      out.push({ foodId: f.id, name: f.name, amount: m ? amountOf(f, Number(m[1]), m[2]) : null })
      hit = true
      const from = b ? i - b[0].length : i
      const to = i + n.length + (!b && a ? a[0].length : 0)
      rest = rest.slice(0, from) + '|' + rest.slice(to)
    }
    if (!hit) {
      const name = p.replace(new RegExp(`\\d+(?:\\.\\d+)?\\s*${UNIT}`, 'g'), '').replace(/^的|[。！!？?～~\s]/g, '')
      if (/[\u4e00-\u9fa5a-z]{2,}/.test(name) && name.length <= 16) out.push({ foodId: null, name, amount: null })
    }
  }
  return out
}

export function findAreas(t: string): BodyArea[] {
  const map: [RegExp, BodyArea][] = [[/肩/, '肩'], [/肘/, '肘'], [/手腕|腕/, '腕'], [/腰|下背|后背|背/, '腰'], [/膝/, '膝'], [/脖|颈/, '颈']]
  return map.filter(([r]) => r.test(t)).map(([, a]) => a)
}
/** 训练类型关键词；“胸”等单字优先匹配专门的日子 */
export function findKinds(t: string): SessionKind[] {
  if (/胸肩背/.test(t)) return ['chest_shoulder_back']
  const out: SessionKind[] = []
  if (/胸|三头/.test(t)) out.push('chest_triceps', 'chest_shoulder_back')
  if (/肩/.test(t)) out.push('chest_shoulder_back')
  if (/背|二头|手臂|胳膊/.test(t)) out.push('back_biceps')
  if (/手臂|胳膊/.test(t)) out.push('chest_triceps')
  if (/腿|臀|下肢/.test(t)) out.push('legs_core')
  if (/有氧|核心|腹/.test(t)) out.push('cardio_core')
  if (/恢复|拉伸/.test(t)) out.push('recovery')
  return [...new Set(out)]
}
