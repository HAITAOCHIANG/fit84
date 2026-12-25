import type { Phase, PrescriptionItem, SessionKind } from '../domain/types'

type Dose = [sets: number, min: number, max: number]
interface Row {
  id: string
  unit?: '次' | '秒' | '分钟'
  p: [Dose, Dose, Dose]
  hint?: string
  w?: number
  main?: boolean
}
const r = (id: string, a: Dose, b: Dose, c: Dose, o: Omit<Row, 'id' | 'p'> = {}): Row => ({ id, p: [a, b, c], ...o })

/** 每周循环训练表，键为星期（0=周日） */
export const WEEK_PLAN: Record<number, { kind: SessionKind; rows: Row[] }> = {
  1: { kind: 'chest_triceps', rows: [
    r('floor-press', [3, 8, 12], [4, 8, 12], [4, 8, 12], { hint: '5kg/手', w: 5, main: true }),
    r('push-up', [2, 4, 8], [3, 6, 12], [3, 8, 15], { main: true }),
    r('squeeze-press', [2, 10, 12], [3, 10, 12], [3, 10, 15], { hint: '5kg/手', w: 5 }),
    r('overhead-ext', [2, 10, 10], [3, 10, 12], [3, 10, 15], { hint: '单只5kg或更轻', w: 5 }),
    r('plank', [2, 25, 25], [2, 40, 40], [3, 50, 50], { unit: '秒' }),
  ] },
  2: { kind: 'back_biceps', rows: [
    r('one-arm-row', [3, 10, 12], [4, 10, 12], [4, 10, 12], { hint: '5kg', w: 5, main: true }),
    r('reverse-fly', [2, 12, 12], [2, 15, 15], [3, 12, 15], { hint: '1–2.5kg/手', w: 1 }),
    r('curl', [3, 8, 12], [3, 10, 12], [3, 10, 12], { hint: '2.5–5kg/手', w: 2.5, main: true }),
    r('hammer-curl', [2, 10, 10], [3, 10, 12], [3, 10, 15], { hint: '2.5–5kg/手', w: 2.5 }),
  ] },
  3: { kind: 'cardio_core', rows: [
    r('walk', [1, 25, 25], [1, 30, 30], [1, 40, 40], { unit: '分钟', main: true }),
    r('crunch', [2, 12, 12], [3, 15, 15], [3, 18, 18]),
    r('reverse-crunch', [2, 10, 10], [3, 12, 12], [3, 15, 15]),
    r('dead-bug', [2, 8, 8], [2, 10, 10], [3, 12, 12]),
    r('side-plank', [2, 15, 15], [2, 25, 25], [3, 30, 30], { unit: '秒' }),
  ] },
  4: { kind: 'chest_shoulder_back', rows: [
    r('floor-press', [3, 8, 12], [3, 8, 12], [4, 8, 12], { hint: '5kg/手', w: 5, main: true }),
    r('one-arm-row', [3, 10, 12], [3, 10, 12], [4, 10, 12], { hint: '5kg', w: 5, main: true }),
    r('shoulder-press', [2, 8, 10], [3, 8, 12], [3, 8, 12], { hint: '2.5–5kg/手', w: 2.5, main: true }),
    r('lateral-raise', [2, 12, 12], [3, 12, 12], [3, 15, 15], { hint: '1–2.5kg/手', w: 1 }),
    r('push-up', [2, 4, 8], [2, 6, 12], [2, 8, 15]),
  ] },
  5: { kind: 'legs_core', rows: [
    r('goblet-squat', [3, 12, 12], [3, 15, 15], [4, 12, 12], { hint: '单只5kg', w: 5, main: true }),
    r('rdl', [3, 12, 12], [3, 12, 12], [4, 12, 12], { hint: '5kg/手', w: 5, main: true }),
    r('reverse-lunge', [2, 8, 8], [3, 10, 10], [3, 12, 12], { hint: '徒手或2.5kg/手', w: 0 }),
    r('plank', [2, 30, 30], [3, 40, 40], [3, 60, 60], { unit: '秒' }),
    r('dead-bug', [2, 8, 8], [2, 10, 10], [3, 12, 12]),
  ] },
  6: { kind: 'recovery', rows: [
    r('walk', [1, 30, 30], [1, 40, 40], [1, 45, 45], { unit: '分钟', main: true }),
    r('stretch', [1, 8, 8], [1, 8, 8], [1, 10, 10], { unit: '分钟' }),
  ] },
  0: { kind: 'rest', rows: [
    r('easy-walk', [1, 20, 20], [1, 20, 20], [1, 20, 20], { unit: '分钟' }),
  ] },
}

export function prescription(wd: number, phase: Phase): PrescriptionItem[] {
  return WEEK_PLAN[wd].rows.map((row) => {
    const [sets, min, max] = row.p[phase - 1]
    return {
      exerciseId: row.id, sets, min, max, unit: row.unit ?? '次',
      priority: row.main ? 'main' : 'accessory',
      ...(row.hint ? { weightHint: row.hint } : {}),
      ...(row.w !== undefined ? { startWeight: row.w } : {}),
    }
  })
}

export const KIND_INFO: Record<SessionKind, { name: string; short: string; strength: boolean }> = {
  chest_triceps: { name: '胸 + 三头', short: '胸三头', strength: true },
  back_biceps: { name: '背 + 二头', short: '背二头', strength: true },
  cardio_core: { name: '核心 + 有氧', short: '核心有氧', strength: false },
  chest_shoulder_back: { name: '胸 + 肩 + 背', short: '胸肩背', strength: true },
  legs_core: { name: '腿 + 核心', short: '腿核心', strength: true },
  recovery: { name: '恢复：快走 + 拉伸', short: '恢复', strength: false },
  rest: { name: '休息日', short: '休息', strength: false },
}
export const PHASE_NAME: Record<Phase, string> = { 1: '阶段一 · 打基础', 2: '阶段二 · 加容量', 3: '阶段三 · 巩固提升' }

export const WARMUP = [
  { id: 'w1', name: '踏步', sec: 60 }, { id: 'w2', name: '手臂绕环', sec: 60 },
  { id: 'w3', name: '肩绕环', sec: 30 }, { id: 'w4', name: '转体', sec: 30 },
  { id: 'w5', name: '徒手深蹲', sec: 60 }, { id: 'w6', name: '墙壁俯卧撑', sec: 60 },
]
export const LONG_TERM_GOAL = '增肌减脂并重，重点胸、肩、手臂、背部与腰围改善'
