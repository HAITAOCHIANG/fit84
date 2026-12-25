/** 教练工具的参数契约。前端与服务端代理共用；任何工具都只能产生“预览”，不能直接写数据。 */
import { z } from 'zod'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const n = (min: number, max: number) => z.number().min(min).max(max).nullable()

export const toolSchemas = {
  draftWorkoutLog: z.object({
    date, exerciseId: z.string().max(40),
    sets: z.array(z.object({
      reps: n(0, 300), seconds: n(0, 3600), minutes: n(0, 600), weight: n(0, 200), rir: n(0, 10), side: z.enum(['both', 'L', 'R']),
    }).strict()).min(1).max(20),
  }).strict(),
  draftMealLog: z.object({
    date, slot: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
    items: z.array(z.object({
      foodId: z.string().max(60).nullable(), name: z.string().min(1).max(60), amount: n(0, 5000),
      kcalLow: n(0, 10000), kcalHigh: n(0, 10000), protein: n(0, 1000), carb: n(0, 1000), fat: n(0, 1000),
    }).strict()).min(1).max(30),
  }).strict(),
  proposeReschedule: z.object({ sessionId: z.string().max(40), targetDate: date.nullable(), reason: z.string().max(200) }).strict(),
  proposeSessionReduction: z.object({
    sessionId: z.string().max(40), mode: z.enum(['time', 'fatigue', 'pain', 'noEquipment']), minutes: n(5, 180),
    painAreas: z.array(z.enum(['肩', '肘', '腕', '腰', '膝', '颈'])).max(6),
  }).strict(),
  getWeeklyReview: z.object({ week: z.number().int().min(1).max(12).nullable() }).strict(),
} as const
export type ToolName = keyof typeof toolSchemas
export type ToolInput<T extends ToolName> = z.infer<(typeof toolSchemas)[T]>
export const isToolName = (s: string): s is ToolName => Object.hasOwn(toolSchemas, s)

export const chatRequest = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().min(1).max(4000) }).strict()).min(1).max(20),
  context: z.string().max(20000),
}).strict()
export const chatResponse = z.object({
  text: z.string(), model: z.string(),
  toolCalls: z.array(z.object({ name: z.string(), input: z.unknown() })).max(10),
})
