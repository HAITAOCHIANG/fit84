/** 可选的真实 AI：经由用户自己部署的代理。前端只持有代理地址和访问口令，不接触模型密钥。 */
import { KIND_INFO } from '../data/plan'
import { SLOT_NAME, SLOTS } from '../data/meals'
import { addDays, type DateStr } from '../lib/date'
import { dayItems, planFor, totals, showTotal } from '../domain/nutrition'
import { describeSets } from '../domain/progression'
import { activeItems, doseText, isMissed } from '../domain/session'
import type { AppData, ChatMessage } from '../domain/types'
import { currentRevision, healthContext } from '../store/actions'
import { chatResponse } from './schemas'
import { runTool, type Reply } from './tools'

export const remoteReady = (d: AppData) => d.settings.coachMode === 'remote' && !!d.settings.proxyUrl && !!d.settings.consentAt

/** 只发送回答所需的最少信息；不含姓名、备注原文、聊天以外的历史 */
export function buildContext(d: AppData, today: DateStr): string {
  const all = Object.values(d.sessions).filter((s) => !s.isRest && !s.outOfPlan)
  const brief = (s: (typeof all)[number]) => ({ sessionId: s.id, type: KIND_INFO[s.kind].name, originalDate: s.originalDate, date: s.date, status: s.status })
  const recent = all.filter((s) => s.date >= addDays(today, -14) && s.date <= today).map((s) => {
    const logs = Object.values(d.setLogs).filter((l) => l.sessionId === s.id)
    const ids = [...new Set(logs.map((l) => l.exerciseId))]
    return ids.length ? { sessionId: s.id, date: s.date, done: ids.map((id) => `${id}: ${describeSets(logs.filter((l) => l.exerciseId === id))}`) } : null
  }).filter(Boolean)
  const cur = all.filter((s) => s.date === today)
  const t = totals(dayItems(d, today))
  return JSON.stringify({
    today, longTermGoal: currentRevision(d)?.longTermGoal,
    todaySessions: cur.map((s) => ({ ...brief(s), phase: s.phase, items: activeItems(s).map((i) => `${i.exerciseId} ${doseText(i)} ${i.weightHint ?? ''}`.trim()) })),
    next7Days: all.filter((s) => s.date > today && s.date <= addDays(today, 7)).map(brief),
    missed: all.filter((s) => isMissed(s, today)).map(brief), recentLogs: recent,
    equipment: { maxDumbbellKg: d.settings.maxWeight ?? '未知', stepKg: d.settings.step ?? '未知' },
    injuries: d.profile.injuries, allergies: d.profile.allergies, dietPreference: d.profile.dietPref ?? '未知',
    health: healthContext(d, today), sleep: d.sleep[today] ? { hours: d.sleep[today].hours, recovery: d.sleep[today].recovery, fatigue: d.sleep[today].fatigue } : '今天未记录',
    dietToday: { eaten: { kcal: showTotal(t.kcal), protein: showTotal(t.protein) }, plan: SLOTS.map((s) => `${SLOT_NAME[s]}：${planFor(d, today, s).name}`), proteinRef: `${d.goal.proteinMin}-${d.goal.proteinMax}g` },
  }).slice(0, 20000)
}
export class RemoteError extends Error {}
export async function askRemote(d: AppData, today: DateStr, history: ChatMessage[], text: string): Promise<Reply & { model: string }> {
  const past = history.filter((m) => m.mode !== 'system' && m.text).slice(-8).map((m) => ({ role: m.role, text: m.text.slice(0, 2000) }))
  while (past[0]?.role === 'assistant') past.shift()
  let res: Response
  try {
    res = await fetch(`${d.settings.proxyUrl!.replace(/\/+$/, '')}/chat`, {
      method: 'POST', signal: AbortSignal.timeout(90000),
      headers: { 'content-type': 'application/json', ...(d.settings.proxyToken ? { authorization: `Bearer ${d.settings.proxyToken}` } : {}) },
      body: JSON.stringify({ messages: [...past, { role: 'user', text: text.slice(0, 4000) }], context: buildContext(d, today) }),
    })
  } catch (e) {
    throw new RemoteError((e as Error).name === 'TimeoutError' ? 'AI 响应超时' : '连不上 AI 服务，请检查网络或代理地址')
  }
  if (!res.ok) throw new RemoteError(res.status === 401 ? 'AI 代理的访问口令不正确' : res.status === 429 ? '请求太频繁，请稍后再试' : `AI 服务出错（${res.status}）`)
  const p = chatResponse.safeParse(await res.json().catch(() => null))
  if (!p.success) throw new RemoteError('AI 返回的内容无法识别')
  const rs = p.data.toolCalls.map((c) => runTool(d, today, c.name, c.input))
  const body = [p.data.text, ...rs.map((r) => r.text)].filter(Boolean).join('\n\n')
  if (!body) throw new RemoteError('AI 没有给出回复')
  return { text: body, payloads: rs.flatMap((r) => r.payloads), chips: rs.find((r) => r.chips)?.chips, model: p.data.model }
}
