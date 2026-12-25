import type { DateStr } from '../lib/date'

export type Muscle =
  | '胸' | '三头' | '背' | '二头' | '肩前' | '肩侧' | '肩后' | '股四头' | '腘绳臀' | '核心'

export type BodyArea = '肩' | '肘' | '腕' | '腰' | '膝' | '颈'

export interface Exercise {
  id: string
  name: string
  aliases: string[]
  kind: 'load' | 'body' | 'time' | 'cardio'
  unilateral: boolean
  compound: boolean
  muscles: Muscle[]
  /** 该动作主要受力、伤病时需留意的部位 */
  stress: BodyArea[]
  start: string
  steps: string[]
  breath: string
  mistakes: string[]
  alternatives: string[]
}

export type Phase = 1 | 2 | 3
export type SessionKind =
  | 'chest_triceps' | 'back_biceps' | 'cardio_core' | 'chest_shoulder_back' | 'legs_core' | 'recovery' | 'rest'

/** 单个动作的处方。repsMin==repsMax 表示固定次数；秒/分钟用 target。 */
export interface PrescriptionItem {
  /** 在一次训练内稳定：动作 id */
  exerciseId: string
  sets: number
  unit: '次' | '秒' | '分钟'
  min: number
  max: number
  weightHint?: string
  /** 单只哑铃起始参考重量（kg），无则为自重 */
  startWeight?: number
  priority: 'main' | 'accessory'
  /** 在缩减方案中被省略（保留在处方里以透明显示） */
  omitted?: boolean
}

export type SessionStatus = 'pending' | 'partial' | 'completed' | 'deferred' | 'skipped'
export type SkipReason = '时间不足' | '疲劳' | '疼痛' | '生病' | '器械不足' | '其他'

/** 执行计划：一次训练。id 由原计划日期派生，改期、补练都沿用。 */
export interface ScheduledSession {
  id: string
  originalDate: DateStr
  date: DateStr
  dayIndex: number
  week: number
  phase: Phase
  kind: SessionKind
  isRest: boolean
  items: PrescriptionItem[]
  version: number
  status: SessionStatus
  /** 已由用户确认结束（完成或部分完成） */
  finishedAt?: number
  completedDate?: DateStr
  reduced?: 'time' | 'deload' | 'hold' | 'health'
  adjustReason?: string
  skipReason?: string
  /** 修订开始日后不再属于当前计划、但有真实记录而保留的训练 */
  outOfPlan?: boolean
}

export type Side = 'both' | 'L' | 'R'
export interface SetLog {
  id: string
  sessionId: string
  exerciseId: string
  setIndex: number
  side: Side
  date: DateStr
  weight?: number
  reps?: number
  seconds?: number
  minutes?: number
  rir?: number
  at: number
  source: 'manual' | 'chat'
}
/** 动作级记录：跳过、疼痛、备注 */
export interface ExerciseNote {
  id: string
  sessionId: string
  exerciseId: string
  skipped?: boolean
  reason?: SkipReason
  pain?: boolean
  note?: string
}
/** 用户确认后的加重目标 */
export interface LoadTarget {
  id: string
  weight: number
  confirmedAt: number
}

export interface BodyMeasurement {
  id: DateStr
  date: DateStr
  weight?: number
  waist?: number
  chest?: number
  arm?: number
  pushups?: number
  plank?: number
  benchWeight?: number
}

export interface Profile {
  id: 'me'
  onboarded: boolean
  age: number
  height: number
  weight: number
  sex?: 'male' | 'female'
  activity?: number
  injuries: BodyArea[]
  injuryNote?: string
  dietPref?: string
  allergies: Allergen[]
  budget?: string
  cooking?: string
}
export interface Settings {
  id: 'settings'
  startDate: DateStr
  maxWeight?: number
  step?: number
  restCompound: number
  restIsolation: number
  autoRest: boolean
  sound: boolean
  theme: 'dark' | 'light' | 'system'
  waterMin: number
  waterMax: number
  people: number
  lastBackupAt?: number
  coachMode: 'rules' | 'remote'
  proxyUrl?: string
  proxyToken?: string
  consentAt?: number
}

export type Allergen = '奶' | '蛋' | '鱼' | '大豆' | '麸质' | '坚果' | '甲壳类' | '花生' | '芝麻'
export interface Food {
  id: string
  name: string
  aliases?: string[]
  unit: 'g' | 'ml'
  /** 营养值对应的基准量；常规为 100，外卖等按“份”记为 1 */
  basis: number
  state: '生' | '熟' | '干' | '即食' | '液体' | '—'
  kcal: number | null
  protein: number | null
  carb: number | null
  fat: number | null
  source: string
  estimated: boolean
  /** 常用份量 */
  serving?: { label: string; amount: number }
  allergens?: Allergen[]
  group: string
}
export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export interface PlanItem { foodId: string; amount: number }
export interface MealTemplate {
  id: string
  name: string
  slot?: Slot
  items: PlanItem[]
  method: string
  swaps: string
  favorite?: boolean
}
/** 某天某餐的计划覆盖（未覆盖时用七天循环模板） */
export interface MealPlan extends Omit<MealTemplate, 'id'> { id: string; date: DateStr; slot: Slot }

/** 吃下时保存营养快照，之后修改食物库不会改写历史 */
export interface EatenItem {
  id: string
  foodId?: string
  name: string
  unit: 'g' | 'ml' | '份'
  /** null = 份量未知 */
  amount: number | null
  basis: number
  kcal: number | null
  protein: number | null
  carb: number | null
  fat: number | null
  kcalRange?: [number, number]
  source: string
}
export interface MealLog {
  id: string
  date: DateStr
  slot: Slot
  items: EatenItem[]
  at: number
  adoptedPlan?: boolean
}
export interface NutritionGoal {
  id: 'goal'
  proteinMin: number
  proteinMax: number
  fatMin: number
  fatMax: number
  /** 仅在用户确认估算后存在 */
  kcal?: number
  maintenance?: number
  deficit?: number
  basisNote?: string
  confirmedAt?: number
}
export interface WaterLog { id: string; date: DateStr; ml: number; at: number }
export interface SleepLog {
  id: DateStr
  date: DateStr
  hours?: number
  recovery?: number
  fatigue?: number
  hunger?: number
  note?: string
}

export interface SessionPatch {
  sessionId: string
  /** 期望的版本；不一致说明计划已变化，拒绝应用 */
  version: number
  before: Partial<ScheduledSession>
  after: Partial<ScheduledSession>
}
export interface ScheduleChange {
  id: string
  at: number
  title: string
  reason: string
  patches: SessionPatch[]
  source: 'manual' | 'chat'
  undoneAt?: number
}
export type ProposalPayload =
  | { type: 'schedule'; option: ScheduleOption }
  | { type: 'workoutLog'; draft: WorkoutDraft }
  | { type: 'mealLog'; draft: MealDraft }
  | { type: 'water'; date: DateStr; ml: number }
  | { type: 'sleep'; date: DateStr; hours: number }
  | { type: 'measurement'; date: DateStr; values: Partial<BodyMeasurement> }
export interface PendingProposal {
  id: string
  at: number
  status: 'pending' | 'confirmed' | 'rejected' | 'expired'
  payload: ProposalPayload
  resolvedAt?: number
}
export interface ScheduleOption {
  key: string
  title: string
  reason: string
  patches: SessionPatch[]
  notes: string[]
}
export interface WorkoutDraftSet { reps?: number; seconds?: number; minutes?: number; weight?: number; rir?: number; side: Side }
export interface WorkoutDraft {
  sessionId: string
  date: DateStr
  exerciseId: string
  sets: WorkoutDraftSet[]
}
export interface MealDraft { date: DateStr; slot: Slot; items: EatenItem[] }

export interface ChatMessage {
  id: string
  at: number
  role: 'user' | 'assistant'
  text: string
  mode?: 'rules' | 'remote' | 'system'
  proposalIds?: string[]
  chips?: string[]
}
export interface PlanRevision {
  id: string
  at: number
  version: number
  startDate: DateStr
  longTermGoal: string
  reason: string
  /** 修订前的执行计划快照，供追溯 */
  previousSessions?: ScheduledSession[]
}

type Rec<T> = Record<string, T>
export interface Collections {
  sessions: Rec<ScheduledSession>
  setLogs: Rec<SetLog>
  notes: Rec<ExerciseNote>
  targets: Rec<LoadTarget>
  measurements: Rec<BodyMeasurement>
  /** 自定义食物，以及用户按包装覆盖过的预置食物 */
  foods: Rec<Food>
  mealPlans: Rec<MealPlan>
  favorites: Rec<MealTemplate>
  mealLogs: Rec<MealLog>
  water: Rec<WaterLog>
  sleep: Rec<SleepLog>
  changes: Rec<ScheduleChange>
  proposals: Rec<PendingProposal>
  chat: Rec<ChatMessage>
  revisions: Rec<PlanRevision>
}
export type CollectionName = keyof Collections
export interface AppData extends Collections {
  profile: Profile
  settings: Settings
  goal: NutritionGoal
}
