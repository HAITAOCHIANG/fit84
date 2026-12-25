import { useState } from 'react'
import { fullCn, type DateStr } from '../lib/date'
import { METRICS, type MetricKey } from '../domain/stats'
import type { AppData, BodyMeasurement } from '../domain/types'
import { saveMeasurement } from '../store/actions'
import { Num, run, Sheet } from './kit'
import { startTimer } from './timer'

const inRange = (k: MetricKey, v: number) => { const m = METRICS.find((x) => x.key === k)!; return v >= m.min && v <= m.max }
export function MeasureSheet({ d, today, onClose }: { d: AppData; today: DateStr; onClose: () => void }) {
  const [date, setDate] = useState(today)
  const [v, setV] = useState<Partial<Record<MetricKey, number | undefined>>>({})
  const cur = { ...d.measurements[date], ...v } as Partial<BodyMeasurement>
  const bad = METRICS.filter((m) => v[m.key] !== undefined && !inRange(m.key, v[m.key]!))
  return (
    <Sheet title="记录身体数据" onClose={onClose} footer={<button className="btn primary wide" disabled={!Object.keys(v).length || bad.length > 0} onClick={() => void run(saveMeasurement(date, v), '已保存').then((ok) => { if (ok) onClose() })}>保存</button>}>
      <div className="stack">
        <label className="field"><div><b>日期</b></div><input type="date" value={date} max={today} onChange={(e) => { if (e.target.value && e.target.value <= today) { setDate(e.target.value); setV({}) } }} /></label>
        <p className="dim">只填测了的，没测的留空。每周同一时间、同样条件测。</p>
        {METRICS.map((m) => <div key={m.key} className="field"><div><b>{m.name}</b><small>{m.hint}</small></div><Num label={m.name} value={cur[m.key]} int={m.key === 'pushups' || m.key === 'plank'} unit={m.unit} onChange={(x) => setV({ ...v, [m.key]: x })} /></div>)}
        {bad.length > 0 && <p className="note warn">{bad.map((m) => `${m.name}应在 ${m.min}–${m.max}${m.unit}`).join('；')}</p>}
      </div>
    </Sheet>
  )
}
export function TestSheet({ d, date, week, onClose }: { d: AppData; date: DateStr; week: number; onClose: () => void }) {
  const [p, setP] = useState(d.measurements[date]?.pushups)
  const [k, setK] = useState(d.measurements[date]?.plank)
  return (
    <Sheet title={`第 ${week} 周体能小测`} onClose={onClose} footer={<button className="btn primary wide" disabled={p === undefined && k === undefined} onClick={() => void run(saveMeasurement(date, { ...(p !== undefined ? { pushups: p } : {}), ...(k !== undefined ? { plank: k } : {}) }), '已保存，可在“进步”查看').then((ok) => { if (ok) onClose() })}>保存</button>}>
      <div className="stack">
        <p>第 1、4、8、12 周各测一次，比体重更能看出力量变化。{fullCn(date)}</p>
        <p className="dim">先热身 5 分钟。姿势一变形就停，不要硬撑；有疼痛就不测。两项之间休息 3 分钟以上。</p>
        <div className="field"><div><b>俯卧撑</b><small>标准姿势，一次能做的最多次数</small></div><Num label="俯卧撑最多次数" value={p} onChange={setP} int unit="个" max={300} /></div>
        <div className="field"><div><b>平板支撑</b><small>不塌腰的最长时间</small></div><Num label="平板支撑秒数" value={k} onChange={setK} int unit="秒" max={3600} /></div>
        <button className="btn" onClick={() => startTimer(180, '小测间休息')}>休息 3 分钟</button>
      </div>
    </Sheet>
  )
}
