import { useEffect, useState, useSyncExternalStore } from 'react'
import { getData } from '../store/store'
import { updateSettings } from '../store/actions'
import { Icon, notify, Num, run, Sheet, Toggle } from './kit'

export interface TimerState { label: string; total: number; endAt: number | null; left: number; done: boolean }
const KEY = 'fit84-timer'
const read = (): TimerState | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
let st: TimerState | null = typeof localStorage === 'undefined' ? null : read()
const ls = new Set<() => void>()
function set(n: TimerState | null) {
  st = n
  try { if (n) localStorage.setItem(KEY, JSON.stringify(n)); else localStorage.removeItem(KEY) } catch { /* 存不下时计时仍可用 */ }
  ls.forEach((f) => f())
  sync()
}
/** 剩余毫秒：运行时始终由目标时间戳推算，切后台再回来也准确 */
export const leftOf = (t: TimerState, now = Date.now()) => (t.endAt === null ? t.left : Math.max(0, t.endAt - now))

export const startTimer = (sec: number, label = '组间休息') => { unlock(); set({ label, total: sec, endAt: Date.now() + sec * 1000, left: sec * 1000, done: false }) }
export const pauseTimer = () => { if (st?.endAt) set({ ...st, left: leftOf(st), endAt: null }) }
export const resumeTimer = () => { if (st && !st.endAt && !st.done) { unlock(); set({ ...st, endAt: Date.now() + st.left }) } }
export const resetTimer = () => { if (st) set({ ...st, endAt: null, left: st.total * 1000, done: false }) }
export const closeTimer = () => set(null)

let ac: AudioContext | null = null
/** 浏览器要求在点击中启用声音；只有用户在设置里打开后才会调用 */
export function unlock() {
  if (!getData().settings.sound) return
  try { ac ??= new AudioContext(); void ac.resume() } catch { /* 不支持就静音 */ }
}
export function beep() {
  if (!ac || !getData().settings.sound) return
  for (let i = 0; i < 3; i++) {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.28
    o.frequency.value = 880; o.connect(g); g.connect(ac.destination)
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2)
    o.start(t); o.stop(t + 0.22)
  }
}
let iv = 0
let lock: { release(): Promise<void> } | null = null
async function wake(on: boolean) {
  try {
    if (on && !lock && document.visibilityState === 'visible') lock = await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null
    if (!on && lock) { await lock.release(); lock = null }
  } catch { lock = null }
}
function tick() {
  if (st?.endAt && leftOf(st) <= 0) {
    const late = Date.now() - st.endAt > 3000
    set({ ...st, endAt: null, left: 0, done: true })
    if (!late) beep()
    notify(late ? `${st!.label}已结束` : `${st!.label}结束`)
  }
}
function sync() {
  if (typeof window === 'undefined') return
  clearInterval(iv)
  if (st?.endAt) iv = window.setInterval(tick, 250)
  void wake(!!st?.endAt)
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { lock = null; tick(); sync() })
  sync()
}
export const useTimer = () => useSyncExternalStore((f) => { ls.add(f); return () => ls.delete(f) }, () => st)
function useLeft(t: TimerState | null) {
  const [, f] = useState(0)
  useEffect(() => {
    if (!t?.endAt) return
    const i = setInterval(() => f((x) => x + 1), 250)
    return () => clearInterval(i)
  }, [t?.endAt])
  return t ? Math.ceil(leftOf(t) / 1000) : 0
}
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function TimerBar({ onOpen }: { onOpen: () => void }) {
  const t = useTimer()
  const left = useLeft(t)
  if (!t) return null
  return (
    <div className={`timerbar${t.done ? ' done' : ''}`}>
      <button className="tb-main" onClick={onOpen} aria-label={`${t.label}，剩余 ${left} 秒，打开计时器`}><b>{t.done ? '时间到' : mmss(left)}</b><span>{t.label}</span></button>
      {!t.done && (t.endAt ? <button onClick={pauseTimer}>暂停</button> : <button onClick={resumeTimer}>继续</button>)}
      {t.done && <button onClick={() => startTimer(t.total, t.label)}>再来</button>}
      <button className="icon-btn" aria-label="关闭计时" onClick={closeTimer}><Icon n="close" s={20} /></button>
    </div>
  )
}
export function TimerSheet({ onClose, sound }: { onClose: () => void; sound: boolean }) {
  const t = useTimer()
  const left = useLeft(t)
  const [custom, setCustom] = useState<number | undefined>(45)
  return (
    <Sheet title="计时器" onClose={onClose}>
      <div className="stack">
        <div className="bigtime" aria-live="off">{t ? (t.done ? '时间到' : mmss(left)) : '0:00'}<small>{t?.label ?? '选择时长开始'}</small></div>
        {t && <div className="row2">
          {t.endAt ? <button className="btn" onClick={pauseTimer}>暂停</button> : t.done ? <button className="btn" onClick={() => startTimer(t.total, t.label)}>再来一次</button> : <button className="btn primary" onClick={resumeTimer}>继续</button>}
          <button className="btn" onClick={resetTimer}>重置</button>
        </div>}
        <div className="row3">{[60, 90, 120].map((s) => <button key={s} className="btn" onClick={() => startTimer(s)}>{s} 秒</button>)}</div>
        <div className="row2"><Num label="自定义秒数" value={custom} onChange={setCustom} int unit="秒" max={3600} className="wide" /><button className="btn" disabled={!custom} onClick={() => custom && startTimer(custom, '自定义计时')}>开始</button></div>
        <Toggle on={sound} onChange={(v) => void run(updateSettings({ sound: v })).then(() => { unlock(); if (v) beep() })} label="结束提示音" hint="只在 App 打开时响。锁屏或切到后台不会响，回来后时间会自动校正。" />
      </div>
    </Sheet>
  )
}
