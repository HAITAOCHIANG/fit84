import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { today as now, type DateStr } from '../lib/date'

const P: Record<string, ReactNode> = {
  today: <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4M16 3v4M8.5 13.5l2.5 2.5 4.5-5" /></>,
  diet: <path d="M7 3v7a2.5 2.5 0 0 0 5 0V3M9.5 12.5V21M17 21v-7h-2.5V7c0-2.5 1-4 2.5-4z" />,
  cal: <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4M16 3v4M4 10h16M8 14h.01M12 14h.01M16 14h.01" /></>,
  chart: <path d="M4 19h16M5 15l4-5 4 3 6-8" />,
  me: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.6-3.6 3.3-5.5 7-5.5s6.4 1.9 7 5.5" /></>,
  chat: <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.5 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />, close: <path d="M6 6l12 12M18 6L6 18" />,
  back: <path d="M15 5l-7 7 7 7" />, next: <path d="M9 5l7 7-7 7" />, down: <path d="M6 9l6 6 6-6" />,
  plus: <path d="M12 5v14M5 12h14" />, timer: <><circle cx="12" cy="13.5" r="7" /><path d="M12 10v3.5l2 1.5M10 3h4" /></>,
  move: <path d="M4 8h13l-3-3M20 16H7l3 3" />, trash: <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />,
  star: <path d="M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.7-5 2.7 1.1-5.5L4 9.7 9.6 9z" />,
  alert: <path d="M12 4l9 16H3zM12 10v4M12 17h.01" />, send: <path d="M12 20V5M6 11l6-6 6 6" />,
  edit: <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />, drop: <path d="M12 3.5c4 4.5 6 7.5 6 10.5a6 6 0 0 1-12 0c0-3 2-6 6-10.5z" />,
  moon: <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z" />, skip: <path d="M6 6l8 6-8 6zM18 6v12" />, dash: <path d="M6 12h12" />,
}
export const Icon = ({ n, s = 22 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>
)

/* ---------- 提示条 ---------- */
let toast: { text: string; bad?: boolean; k: number } | null = null
const tl = new Set<() => void>()
let tt = 0
export function notify(text: string, bad = false) {
  toast = { text, bad, k: Date.now() }
  tl.forEach((f) => f())
  clearTimeout(tt)
  tt = window.setTimeout(() => { toast = null; tl.forEach((f) => f()) }, bad ? 5000 : 2400)
}
export function Toast() {
  const t = useSyncExternalStore((f) => { tl.add(f); return () => tl.delete(f) }, () => toast)
  const ref = useRef<HTMLDivElement>(null)
  // 放进顶层，弹窗打开时也看得见
  useEffect(() => { const el = ref.current; try { if (el?.matches(':popover-open')) el.hidePopover(); if (t) el?.showPopover() } catch { /* 旧系统按普通层显示 */ } }, [t])
  return <div ref={ref} popover="manual" className="toast-wrap" role="status" aria-live="polite">{t && <div key={t.k} className={`toast${t.bad ? ' bad' : ''}`}>{t.text}</div>}</div>
}
/** 执行写操作；失败时如实提示，不假装成功 */
export async function run(p: Promise<unknown>, ok?: string): Promise<boolean> {
  try { await p; if (ok) notify(ok); return true } catch (e) {
    notify(e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message) ? e.message : '保存失败，数据没有改动。请检查手机存储空间后重试。', true)
    return false
  }
}

/** 跨午夜或从后台返回时自动更新“今天” */
export function useToday(): DateStr {
  const [d, set] = useState(now)
  useEffect(() => {
    const f = () => set(now())
    const i = setInterval(f, 30000)
    document.addEventListener('visibilitychange', f)
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', f) }
  }, [])
  return d
}

/* ---------- 底部弹层 ---------- */
export function Sheet({ title, onClose, children, full, footer }: { title: string; onClose: () => void; children: ReactNode; full?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const el = ref.current!
    if (!el.open) el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} className={`sheet${full ? ' full' : ''}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="sheet-in">
        <header><h2 id={id}>{title}</h2><button className="icon-btn" aria-label="关闭" onClick={onClose}><Icon n="close" /></button></header>
        <div className="sheet-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  )
}
export function Confirm({ title, children, ok, danger, onOk, onClose }: { title: string; children: ReactNode; ok: string; danger?: boolean; onOk: () => void; onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose} footer={<div className="row2"><button className="btn" onClick={onClose}>取消</button><button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onOk}>{ok}</button></div>}>
      <div className="stack">{children}</div>
    </Sheet>
  )
}

/* ---------- 输入 ---------- */
export function parseNum(s: string): number | undefined {
  const v = Number(s.replace(/[,，]/g, '.').replace('。', '.').trim())
  return s.trim() === '' || !Number.isFinite(v) || v < 0 ? undefined : v
}
/** 数字输入：失焦或回车时提交；非法输入恢复原值 */
export function Num({ value, onChange, label, int, unit, placeholder, className, max }: {
  value: number | undefined; onChange: (v: number | undefined) => void; label: string; int?: boolean; unit?: string; placeholder?: string; className?: string; max?: number
}) {
  const [t, set] = useState<string | null>(null)
  const done = () => {
    if (t === null) return
    set(null)
    let v = parseNum(t)
    if (t.trim() && v === undefined) return
    if (v !== undefined && int) v = Math.round(v)
    if (v !== undefined && max !== undefined && v > max) { notify(`${label}最大 ${max}`, true); return }
    if (v !== value) onChange(v)
  }
  return (
    <span className={`num ${className ?? ''}`}>
      <input aria-label={label} inputMode={int ? 'numeric' : 'decimal'} value={t ?? value ?? ''} placeholder={placeholder ?? '—'} autoComplete="off"
        onFocus={(e) => e.target.select()} onChange={(e) => set(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      {unit && <i>{unit}</i>}
    </span>
  )
}
export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T | undefined; options: { v: T; t: string }[]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map((o) => <button key={o.v} aria-pressed={o.v === value} onClick={() => onChange(o.v)}>{o.t}</button>)}</div>
}
export function Chips<T extends string>({ value, options, onChange, label }: { value: T[]; options: T[]; onChange: (v: T[]) => void; label: string }) {
  return <div className="chips" role="group" aria-label={label}>{options.map((o) => <button key={o} className="chip" aria-pressed={value.includes(o)} onClick={() => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o])}>{o}</button>)}</div>
}
export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return <label className="toggle"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /></label>
}
export const Bar = ({ v, label }: { v: number; label: string }) => (
  <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(v * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.min(1, v) * 100}%` }} /></div>
)
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <div className="field"><div><b>{label}</b>{hint && <small>{hint}</small>}</div>{children}</div>

/** iPhone 主屏幕 App 里下载不可靠，优先用系统分享面板存到“文件” */
export async function saveFile(name: string, text: string, type: string): Promise<boolean> {
  const file = new File([text], name, { type })
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file] }); return true } catch (e) { if ((e as Error).name === 'AbortError') return false }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return true
}
