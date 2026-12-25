import { useState } from 'react'
import type { DateStr } from '../lib/date'
import type { AppData } from '../domain/types'
import { addWater, removeWater, saveSleep } from '../store/actions'
import { Icon, Num, run, Seg } from './kit'

export function WaterCard({ d, date }: { d: AppData; date: DateStr }) {
  const list = Object.values(d.water).filter((w) => w.date === date).sort((a, b) => a.at - b.at)
  const sum = list.reduce((a, w) => a + w.ml, 0)
  const [ml, setMl] = useState<number | undefined>()
  const add = (n: number) => void run(addWater(date, n))
  return (
    <section className="card">
      <div className="card-h"><h2>饮水</h2><span className="dim"><b className="ink">{sum}</b> ml · 参考 {d.settings.waterMin}–{d.settings.waterMax}</span></div>
      <div className="pad row3"><button className="btn" onClick={() => add(250)}>+250</button><button className="btn" onClick={() => add(500)}>+500</button>
        <span className="join"><Num label="自定义毫升" value={ml} onChange={setMl} int unit="ml" placeholder="其他" max={5000} /><button className="icon-btn" aria-label="添加自定义饮水" disabled={!ml} onClick={() => { if (ml) { add(ml); setMl(undefined) } }}><Icon n="plus" s={20} /></button></span></div>
      {list.length > 0 && <div className="pad"><button className="link" onClick={() => void run(removeWater(list.at(-1)!.id), '已撤销')}>撤销上一次（{list.at(-1)!.ml}ml）</button></div>}
    </section>
  )
}
const S5 = [1, 2, 3, 4, 5].map((v) => ({ v, t: String(v) }))
export function SleepCard({ d, date }: { d: AppData; date: DateStr }) {
  const s = d.sleep[date]
  const [more, setMore] = useState(false)
  return (
    <section className="card">
      <div className="card-h"><h2>睡眠与恢复</h2><span className="dim">参考 7–9 小时</span></div>
      <div className="pad stack tight">
        <div className="field"><div><b>昨晚睡了</b></div><Num label="睡眠小时" value={s?.hours} onChange={(v) => void run(saveSleep(date, { hours: v }))} unit="小时" max={24} /></div>
        <div className="field"><div><b>恢复感</b><small>1 很差 · 5 很好</small></div><Seg label="恢复感" value={s?.recovery} options={S5} onChange={(v) => void run(saveSleep(date, { recovery: v }))} /></div>
        {(more || s?.fatigue || s?.hunger) ? <>
          <div className="field"><div><b>疲劳</b><small>1 没有 · 5 很累</small></div><Seg label="疲劳" value={s?.fatigue} options={S5} onChange={(v) => void run(saveSleep(date, { fatigue: v }))} /></div>
          <div className="field"><div><b>饥饿</b><small>1 不饿 · 5 很饿</small></div><Seg label="饥饿" value={s?.hunger} options={S5} onChange={(v) => void run(saveSleep(date, { hunger: v }))} /></div>
        </> : <button className="link" onClick={() => setMore(true)}>记录疲劳和饥饿</button>}
        {(s?.fatigue ?? 0) >= 4 || (s?.recovery ?? 5) <= 2 ? <p className="note"><span>今天恢复不太好。可以减量或改期，也别少吃。</span></p> : null}
      </div>
    </section>
  )
}
