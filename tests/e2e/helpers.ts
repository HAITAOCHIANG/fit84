import { expect, type Page } from '@playwright/test'

export async function open(page: Page, day: string, time = '10:00:00') {
  await page.clock.install({ time: new Date(`${day}T${time}Z`) })
  await page.goto('./')
}
export async function start(page: Page, day = '2026-12-28') {
  await open(page, day)
  await page.getByText('先在浏览器里试用').click()
  await page.getByRole('button', { name: '下一步' }).click()
  await page.getByRole('button', { name: '下一步' }).click()
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.getByRole('navigation')).toBeVisible()
}
export const tab = (page: Page, n: string) => page.getByRole('navigation').getByRole('button', { name: n, exact: true }).click()
export const close = (page: Page) => page.getByLabel('关闭', { exact: true }).last().click()
export async function me(page: Page, row: string) { await tab(page, '我的'); await page.getByRole('button', { name: new RegExp(`^${row}`) }).click() }
export async function fill(page: Page, label: string, v: string) { const x = page.getByLabel(label, { exact: true }); await x.fill(v); await x.blur() }
export async function openCoach(page: Page) { await tab(page, '今日'); await page.getByRole('button', { name: '教练', exact: true }).click() }
export async function say(page: Page, t: string) { await page.getByLabel('对教练说').fill(t); await page.getByLabel('发送').click(); await expect(page.locator('.msg.user', { hasText: t }).last()).toBeVisible(); await expect(page.getByText('正在处理…')).toHaveCount(0) }

/** 直接读 IndexedDB，验证真的写进了存储 */
export const rows = <T = Record<string, unknown>>(page: Page, store: string) => page.evaluate((s) => new Promise<unknown[]>((ok, no) => {
  const r = indexedDB.open('fit84')
  r.onerror = () => no(r.error)
  r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { r.result.close(); ok(q.result) }; q.onerror = () => no(q.error) }
}), store) as Promise<T[]>
export async function dump(page: Page) {
  const o: Record<string, unknown> = {}
  for (const s of ['sessions', 'setLogs', 'notes', 'targets', 'measurements', 'foods', 'mealPlans', 'favorites', 'mealLogs', 'water', 'sleep', 'changes', 'proposals', 'chat', 'revisions']) o[s] = await rows(page, s)
  return o
}
/** 今天的力量课：一键做满所有组 */
export async function tickAll(page: Page) {
  const b = page.getByRole('button', { name: /标记完成$/ })
  while (await b.count()) { const n = await b.count(); await b.first().click(); await expect(b).toHaveCount(n - 1) }
}
