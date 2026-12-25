import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { TOOLS, type Env } from '../../server/worker'

const O = 'https://me.github.io'
const env: Env = { ANTHROPIC_API_KEY: 'k-test', APP_TOKEN: 'pw', ALLOWED_ORIGIN: O }
const body = { messages: [{ role: 'user', text: '卧推12个' }], context: '{"today":"2026-12-28"}' }
const call = (o: { body?: unknown; token?: string; origin?: string; method?: string; path?: string; env?: Env } = {}) => worker.fetch(new Request(`https://p.dev${o.path ?? '/chat'}`, {
  method: o.method ?? 'POST', headers: { origin: o.origin ?? O, authorization: `Bearer ${o.token ?? 'pw'}`, 'content-type': 'application/json' },
  ...(o.method && o.method !== 'POST' ? {} : { body: typeof o.body === 'string' ? o.body : JSON.stringify(o.body ?? body) }),
}), o.env ?? env)
const sets = [{ reps: 12, seconds: null, minutes: null, weight: 5, rir: null, side: 'both' }]
const tool = (name: string, input: unknown) => ({ type: 'tool_use', id: 't1', name, input })
function mock(content: unknown[], stop_reason = 'end_turn', status = 200) {
  const f = vi.fn(async (_u: unknown, _i?: RequestInit) => Response.json(status === 200 ? { id: 'm', type: 'message', role: 'assistant', model: 'm-test', content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } : { type: 'error', error: { type: 'x', message: 'secret detail' } }, { status }))
  vi.stubGlobal('fetch', f)
  return f
}
afterEach(() => vi.unstubAllGlobals())

describe('AI 代理', () => {
  it('来源、口令、方法、路径、格式不对都不会请求模型', async () => {
    const f = mock([])
    expect((await call({ origin: 'https://evil.com' })).status).toBe(403)
    expect((await call({ token: 'no' })).status).toBe(401)
    expect((await call({ method: 'GET' })).status).toBe(405)
    expect((await call({ path: '/x' })).status).toBe(404)
    for (const b of ['x', {}, { ...body, messages: [] }, { ...body, extra: 1 }, { ...body, messages: [{ role: 'assistant', text: 'a' }] }]) expect((await call({ body: b })).status).toBe(400)
    expect((await call({ body: 'a'.repeat(100_001) })).status).toBe(413)
    expect((await call({ env: { ...env, ANTHROPIC_API_KEY: undefined } })).status).toBe(503)
    expect((await call({ env: { ...env, LIMITER: { limit: async () => ({ success: false }) } } })).status).toBe(429)
    expect(f).not.toHaveBeenCalled()
  })
  it('预检只对允许的来源放行', async () => {
    const r = await call({ method: 'OPTIONS' })
    expect(r.status).toBe(204); expect(r.headers.get('access-control-allow-origin')).toBe(O)
    expect((await call({ method: 'OPTIONS', origin: 'https://evil.com' })).headers.get('access-control-allow-origin')).toBeNull()
  })
  it('正常工具调用原样返回；密钥只在请求头里', async () => {
    const f = mock([{ type: 'text', text: '请核对' }, tool('draftWorkoutLog', { date: '2026-12-28', exerciseId: 'floor-press', sets })], 'tool_use')
    const r = await call()
    const t = await r.text()
    expect(JSON.parse(t)).toEqual({ text: '请核对', model: 'm-test', toolCalls: [{ name: 'draftWorkoutLog', input: { date: '2026-12-28', exerciseId: 'floor-press', sets } }] })
    expect(t).not.toContain('k-test')
    const i = f.mock.calls[0][1]!
    expect(new Headers(i.headers).get('authorization')).toBe('Bearer k-test')
    const q = JSON.parse(String(i.body))
    expect(q.tool_choice).toEqual({ type: 'auto' }); expect(q.fallbacks).toBe('default'); expect(q.temperature).toBeUndefined()
    expect(String(i.body)).not.toContain('k-test')
  })
  it('未知工具和不合格参数被丢弃；非 tool_use 结束时不执行工具', async () => {
    mock([{ type: 'text', text: '好' }, tool('dropDb', {}), tool('draftWorkoutLog', { date: 'x', exerciseId: 'a', sets: [] })], 'tool_use')
    expect((await (await call()).json()).toolCalls).toEqual([])
    const ok = tool('draftWorkoutLog', { date: '2026-12-28', exerciseId: 'floor-press', sets })
    for (const s of ['max_tokens', 'schema_enforcement_failed']) { mock([ok], s); expect((await call()).status, s).toBe(502) }
    mock([{ type: 'text', text: '好' }, ok], 'end_turn'); expect((await (await call()).json()).toolCalls).toEqual([])
    mock([], 'refusal'); expect((await (await call()).json()).toolCalls).toEqual([])
  })
  it('上游出错时给出对应状态，不泄露细节', async () => {
    for (const [up, st] of [[401, 502], [403, 502], [429, 429], [500, 502], [529, 502]]) { mock([], '', up); const r = await call(); expect(r.status, String(up)).toBe(st); expect(await r.text()).not.toContain('secret') }
    vi.stubGlobal('fetch', async () => { throw new TypeError('net') }); expect((await call()).status).toBe(504)
  })
  it('发给模型的工具结构符合严格模式：每个对象都封闭且字段全部必填，没有不支持的约束', () => {
    let unions = 0
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) return x.forEach(walk)
      if (!x || typeof x !== 'object') return
      const o = x as Record<string, unknown>
      if (o.type === 'object') { expect(o.additionalProperties).toBe(false); expect(new Set(o.required as string[])).toEqual(new Set(Object.keys(o.properties as object))) }
      if (o.anyOf || Array.isArray(o.type)) unions++
      for (const k of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'nullable', '$schema']) expect(o).not.toHaveProperty(k)
      Object.values(o).forEach(walk)
    }
    walk(TOOLS.map((t) => t.input_schema))
    expect(unions).toBeLessThanOrEqual(16)
  })
})
