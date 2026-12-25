import { useSyncExternalStore } from 'react'
import type { AppData } from '../domain/types'
import { COLLECTIONS, emptyData, KV, loadAll, replaceAll, writeOps, type Op } from './db'

let data: AppData = emptyData()
const listeners = new Set<() => void>()
let queue: Promise<unknown> = Promise.resolve()
const channel = typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined' ? new BroadcastChannel('fit84') : null

const emit = () => listeners.forEach((l) => l())
export const getData = () => data
export const useData = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, getData)

export async function init(): Promise<void> {
  data = await loadAll()
  emit()
}
if (channel) channel.onmessage = () => { void enqueue(init) }

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn)
  queue = p.catch(() => {})
  return p
}

function reduce(d: AppData, ops: Op[]): AppData {
  const n = { ...d } as AppData & Record<string, unknown>
  const copied = new Set<string>()
  for (const o of ops) {
    if (o.c === KV) {
      if (!('put' in o)) continue
      const k = o.put.id === 'me' ? 'profile' : o.put.id
      n[k as 'profile'] = o.put as AppData['profile']
      continue
    }
    if (!copied.has(o.c)) { (n as Record<string, unknown>)[o.c] = { ...d[o.c] }; copied.add(o.c) }
    const col = n[o.c] as Record<string, unknown>
    if ('put' in o) col[o.put.id] = o.put
    else delete col[o.del]
  }
  return n
}

/** 所有写入的唯一入口：串行执行，build 读到的一定是最新数据；落库成功后才更新界面。 */
export function commit(build: (d: AppData) => Op[]): Promise<void> {
  return enqueue(async () => {
    const ops = build(data)
    if (!ops.length) return
    await writeOps(ops)
    data = reduce(data, ops)
    emit()
    channel?.postMessage(1)
  })
}
export function replace(next: AppData): Promise<void> {
  return enqueue(async () => {
    await replaceAll(next)
    data = next
    emit()
    channel?.postMessage(1)
  })
}
export const clearAll = () => replace(emptyData())

let seq = 0
export const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`
export { COLLECTIONS }
