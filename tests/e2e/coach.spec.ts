import { expect, test, type Page } from '@playwright/test'
import { close, me, openCoach, rows, say, start, tab } from './helpers'

type S = { id: string; date: string; originalDate: string; status: string; reduced?: string }
const ses = async (p: Page, id: string) => (await rows<S>(p, 'sessions')).find((s) => s.id === id)!
const CHEST = 's-2026-12-28'

test('漏练：先预览、确认才改、原日期保留、可撤销', async ({ page }) => {
  await start(page, '2026-12-29')
  await page.getByRole('button', { name: '处理' }).click()
  await page.getByRole('button', { name: /12月28日 周一 · 胸三头/ }).click()
  await page.getByRole('button', { name: /改到别的日子/ }).click()
  await expect(page.getByRole('button', { name: '确认这个安排' }).first()).toBeVisible()
  expect((await ses(page, CHEST)).date).toBe('2026-12-28')
  await page.getByRole('button', { name: '确认这个安排' }).first().click()
  await expect.poll(async () => (await ses(page, CHEST)).status).toBe('deferred')
  const s = await ses(page, CHEST)
  expect(s.date > '2026-12-28').toBe(true); expect(s.originalDate).toBe('2026-12-28')
  await me(page, '计划调整记录')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(async () => (await ses(page, CHEST)).date).toBe('2026-12-28')
})
test('手动指定不安全日期会被拒绝并说明原因', async ({ page }) => {
  await start(page, '2026-12-28')
  await page.getByRole('button', { name: '地板卧推第 1 组标记完成' }).click() // 今天已经练了胸，不能再叠一次
  await expect(page.getByText('1/11 组')).toBeVisible()
  await tab(page, '日历'); await page.getByRole('button', { name: /^12月31日 周四/ }).click()
  await page.getByRole('button', { name: '调整' }).click(); await page.getByRole('button', { name: /改到别的日子/ }).click()
  await page.locator('dialog input[type=date]').fill('2026-12-28')
  await expect(page.getByText('12月28日 周一 不安全')).toBeVisible()
})
test('减量先预览，关掉就不改', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: '调整' }).click(); await page.getByRole('button', { name: /减量约 1\/3/ }).click()
  await expect(page.getByRole('button', { name: '确认这个安排' })).toBeVisible()
  await close(page)
  expect((await ses(page, CHEST)).reduced).toBeFalsy()
})
test('“5kg卧推12/10/8”：预览 → 可改 → 确认写入 → 重复发送只替换不重复', async ({ page }) => {
  await start(page); await openCoach(page)
  await say(page, '5kg卧推12/10/8')
  const p = page.locator('.prop').last()
  await expect(p.getByLabel('第 1 行次')).toHaveValue('12')
  expect(await rows(page, 'setLogs')).toHaveLength(0)
  await p.getByLabel('第 3 行次').fill('9'); await p.getByLabel('第 3 行次').blur()
  await p.getByRole('button', { name: '确认' }).click()
  await expect(p.getByText('已确认写入')).toBeVisible()
  expect((await rows<{ reps: number }>(page, 'setLogs')).map((x) => x.reps).sort((a, b) => b - a)).toEqual([12, 10, 9])
  await say(page, '5kg卧推12/10/8')
  await page.locator('.prop').last().getByRole('button', { name: '确认' }).click()
  await expect(page.getByText('已确认写入')).toHaveCount(2)
  expect(await rows(page, 'setLogs')).toHaveLength(3)
})
test('拒绝预览不写入；未确认的预览刷新后仍待确认', async ({ page }) => {
  await start(page); await openCoach(page)
  await say(page, '午餐吃了鸡胸150g、米饭200g')
  await page.reload(); await openCoach(page)
  await expect(page.locator('.prop').getByRole('button', { name: '确认' })).toBeVisible()
  expect(await rows(page, 'mealLogs')).toHaveLength(0)
  await page.getByRole('button', { name: '不用' }).click()
  await expect(page.getByText('已取消，没有改动')).toBeVisible()
  expect(await rows(page, 'mealLogs')).toHaveLength(0)
})
test('聊天改期：确认一个，其余选项失效；胸痛只给就医提示', async ({ page }) => {
  await start(page, '2026-12-29'); await openCoach(page)
  await say(page, '我周一没练，帮我补')
  const n = await page.locator('.prop').count(); expect(n).toBeGreaterThan(1)
  await page.locator('.prop').first().getByRole('button', { name: '确认' }).click()
  await expect(page.getByText('已失效')).toHaveCount(n - 1)
  await say(page, '胸痛，喘不上气')
  await expect(page.locator('.msg.assistant').last()).toContainText('就医')
  await expect(page.locator('.msg.assistant').last().locator('.prop')).toHaveCount(0)
})
test('规则助手断网可用，且不发任何请求', async ({ page, context }) => {
  await start(page); await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await context.setOffline(true)
  const urls: string[] = []; page.on('request', (r) => urls.push(r.url()))
  await openCoach(page); await say(page, '只有20分钟')
  await expect(page.locator('.prop')).toBeVisible()
  expect(urls).toEqual([])
})

const enable = async (page: Page) => {
  await me(page, '教练设置')
  await page.getByPlaceholder('https://…workers.dev').fill('https://proxy.test')
  await page.locator('input[type=password]').fill('pw')
  await page.getByRole('button', { name: '启用 AI' }).click()
  await expect(page.getByText('发送给 Anthropic（Claude）')).toBeVisible()
  await page.getByRole('button', { name: '同意并启用' }).click()
  await expect(page.getByText('正在使用你配置的 AI 服务')).toBeVisible()
}
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
test('AI 模式：同意前不启用；工具调用只生成预览；请求不含身高体重', async ({ page }) => {
  await start(page)
  let body = ''
  await page.context().route('https://proxy.test/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    body = r.request().postData() ?? ''
    expect(r.request().headers().authorization).toBe('Bearer pw')
    return r.fulfill({ status: 200, headers: cors, json: { text: '识别到了，请核对。', model: 'test', toolCalls: [{ name: 'draftWorkoutLog', input: { date: '2026-12-28', exerciseId: 'floor-press', sets: [{ reps: 12, seconds: null, minutes: null, weight: 5, rir: null, side: 'both' }] } }, { name: 'deleteEverything', input: {} }] } })
  })
  await enable(page); await openCoach(page); await say(page, '卧推12个')
  await expect(page.locator('.prop')).toHaveCount(1)
  await expect(page.getByText('不支持的操作，已忽略')).toBeVisible()
  await expect(page.getByText('AI 生成，可能有误')).toBeVisible()
  expect(await rows(page, 'setLogs')).toHaveLength(0)
  expect(body).not.toMatch(/"height"|"weight":75|身高/)
})
for (const [name, act] of [['网络失败', 'abort'], ['服务出错', 500], ['口令错误', 401], ['内容损坏', 'junk']] as const) test(`AI ${name}：说明原因、不写入、改用规则助手`, async ({ page }) => {
  await start(page)
  await page.context().route('https://proxy.test/**', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors })
    : act === 'abort' ? r.abort() : act === 'junk' ? r.fulfill({ status: 200, headers: cors, body: '<html>' }) : r.fulfill({ status: act, headers: cors, body: '{}' }))
  await enable(page); await openCoach(page); await say(page, '5kg卧推12/10/8')
  await expect(page.locator('.msg.sys')).toContainText('没有写入任何数据')
  await expect(page.locator('.prop')).toHaveCount(1)
  expect(await rows(page, 'setLogs')).toHaveLength(0)
})
test('删除聊天不影响训练记录', async ({ page }) => {
  await start(page); await openCoach(page); await say(page, '5kg卧推12/10/8')
  await page.locator('.prop').getByRole('button', { name: '确认' }).click(); await expect(page.getByText('已确认写入')).toBeVisible()
  await page.getByLabel('关闭教练').click()
  await me(page, '教练设置'); await page.getByRole('button', { name: '删除', exact: true }).click(); await page.locator('dialog').getByRole('button', { name: '删除', exact: true }).click()
  await expect.poll(() => rows(page, 'chat')).toHaveLength(0)
  expect(await rows(page, 'setLogs')).toHaveLength(3)
})
