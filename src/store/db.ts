import { openDB, type IDBPDatabase } from 'idb'
import { DEFAULT_START } from '../domain/plan'
import type { AppData, CollectionName, Collections, NutritionGoal, Profile, Settings } from '../domain/types'

export const COLLECTIONS: CollectionName[] = [
  'sessions', 'setLogs', 'notes', 'targets', 'measurements', 'foods', 'mealPlans', 'favorites', 'mealLogs',
  'water', 'sleep', 'changes', 'proposals', 'chat', 'revisions',
]
export const KV = 'kv'
const DB_NAME = 'fit84'

export const defaultProfile = (): Profile => ({ id: 'me', onboarded: false, age: 21, height: 180, weight: 75, injuries: [], allergies: [] })
export const defaultSettings = (): Settings => ({
  id: 'settings', startDate: DEFAULT_START, restCompound: 120, restIsolation: 90, autoRest: true, sound: false,
  theme: 'dark', waterMin: 2000, waterMax: 2500, people: 1, coachMode: 'rules',
})
export const defaultGoal = (): NutritionGoal => ({ id: 'goal', proteinMin: 120, proteinMax: 150, fatMin: 60, fatMax: 75 })
export function emptyData(): AppData {
  const c = Object.fromEntries(COLLECTIONS.map((n) => [n, {}])) as unknown as Collections
  return { ...c, profile: defaultProfile(), settings: defaultSettings(), goal: defaultGoal() }
}

type PutOp = { [K in CollectionName]: { c: K; put: Collections[K][string] } }[CollectionName]
export type Op = PutOp | { c: typeof KV; put: Profile | Settings | NutritionGoal } | { c: CollectionName; del: string }

let dbp: Promise<IDBPDatabase> | null = null
export function openDb(): Promise<IDBPDatabase> {
  dbp ??= openDB(DB_NAME, 1, {
    upgrade(db) {
      for (const n of [...COLLECTIONS, KV]) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' })
    },
    blocking(_c, _b, e) { (e.target as IDBDatabase).close(); dbp = null },
    terminated() { dbp = null },
  }).catch((e) => { dbp = null; throw e })
  return dbp
}
export async function loadAll(): Promise<AppData> {
  const db = await openDb()
  const tx = db.transaction([...COLLECTIONS, KV])
  const data = emptyData()
  await Promise.all([
    ...COLLECTIONS.map(async (n) => {
      const rows = await tx.objectStore(n).getAll()
      ;(data as unknown as Record<string, unknown>)[n] = Object.fromEntries(rows.map((r: { id: string }) => [r.id, r]))
    }),
    tx.objectStore(KV).getAll().then((rows) => {
      for (const r of rows) {
        if (r.id === 'me') data.profile = { ...data.profile, ...r }
        if (r.id === 'settings') data.settings = { ...data.settings, ...r }
        if (r.id === 'goal') data.goal = { ...data.goal, ...r }
      }
    }),
  ])
  await tx.done
  return data
}
/** 所有操作在同一个事务里：要么全部写入，要么都不写 */
export async function writeOps(ops: Op[]): Promise<void> {
  if (!ops.length) return
  const db = await openDb()
  const tx = db.transaction([...new Set(ops.map((o) => o.c))], 'readwrite')
  try {
    for (const o of ops) {
      if ('put' in o) void tx.objectStore(o.c).put(o.put).catch(() => {})
      else void tx.objectStore(o.c).delete(o.del).catch(() => {})
    }
  } catch (e) {
    // put 会对不可克隆的数据同步抛错，此时必须主动回滚整个事务
    tx.done.catch(() => {})
    tx.abort()
    throw e
  }
  await tx.done
}
export async function replaceAll(d: AppData): Promise<void> {
  const db = await openDb()
  const tx = db.transaction([...COLLECTIONS, KV], 'readwrite')
  for (const n of [...COLLECTIONS, KV]) void tx.objectStore(n).clear().catch(() => {})
  for (const n of COLLECTIONS) for (const r of Object.values(d[n])) void tx.objectStore(n).put(r).catch(() => {})
  for (const r of [d.profile, d.settings, d.goal]) void tx.objectStore(KV).put(r).catch(() => {})
  await tx.done
}
