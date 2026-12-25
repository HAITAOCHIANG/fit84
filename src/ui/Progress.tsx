import { useMemo, useState } from 'react'
import { diffDays, fullCn, mdCn, type DateStr } from '../lib/date'
import { weeklyReview } from '../domain/review'
import { currentWeek, METRICS, overall, series, TEST_WEEKS, weekStats, type MetricKey } from '../domain/stats'
import type { AppData } from '../domain/types'
import { Icon } from './kit'
import { MeasureSheet, TestSheet } from './Measure'

const n1 = (x: number) => (Math.round(x * 10) / 10).toString()
export function Chart({ pts, unit, name }: { pts: { date: DateStr; v: number }[]; unit: string; name: string }) {
  const [sel, setSel] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  if (!pts.length) return <p className="empty">还没有{name}记录。测过之后才会画线。</p>
  const W = 340, H = 170, L = 38, R = 14, T = 16, B = 24
  const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v))
  const pad = Math.max((hi - lo) * 0.2, hi === lo ? Math.max(1, hi * 0.02) : 0)
  const y0 = Math.max(0, lo - pad), y1 = hi + pad
  const span = Math.max(1, diffDays(pts[0].date, pts.at(-1)!.date))
  const x = (p: { date: DateStr }) => (pts.length === 1 ? (L + W - R) / 2 : L + (diffDays(pts[0].date, p.date) / span) * (W - L - R))
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B)
  const i = sel !== null && sel < pts.length ? sel : pts.length - 1
  const cur = pts[i]
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W
    setSel(pts.reduce((b, p, k) => (Math.abs(x(p) - px) < Math.abs(x(pts[b]) - px) ? k : b), 0))
  }
  return (
    <div>
      <div className="chart-cur"><b>{n1(cur.v)}<small>{unit}</small></b><span>{fullCn(cur.date)}{pts.length > 1 && i > 0 && ` · 较首次 ${cur.v - pts[0].v > 0 ? '+' : ''}${n1(cur.v - pts[0].v)}`}</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`${name}折线图，${pts.length} 次测量，从 ${n1(pts[0].v)} 到 ${n1(pts.at(-1)!.v)}${unit}`} onPointerDown={pick} onPointerMove={(e) => { if (e.buttons || e.pointerType === 'mouse') pick(e) }}>
        {[y0, (y0 + y1) / 2, y1].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 6} y={y(v) + 4} textAnchor="end">{n1(v)}</text></g>)}
        <text x={x(pts[0])} y={H - 6} textAnchor={pts.length === 1 ? 'middle' : 'start'}>{mdCn(pts[0].date)}</text>
        {pts.length > 1 && <text x={W - R} y={H - 6} textAnchor="end">{mdCn(pts.at(-1)!.date)}</text>}
        <line x1={x(cur)} x2={x(cur)} y1={T} y2={H - B} className="cross" />
        {pts.length > 1 && <polyline points={pts.map((p) => `${x(p)},${y(p.v)}`).join(' ')} className="ln" />}
        {pts.map((p, k) => <circle key={p.date} cx={x(p)} cy={y(p.v)} r={k === i ? 5.5 : 4} className="pt" />)}
      </svg>
      <button className="link" aria-expanded={table} onClick={() => setTable(!table)}>{table ? '收起数据' : '查看数据表'}</button>
      {table && <table className="tbl"><tbody>{[...pts].reverse().map((p) => <tr key={p.date}><td>{fullCn(p.date)}</td><td>{n1(p.v)} {unit}</td></tr>)}</tbody></table>}
    </div>
  )
}

export function Progress({ d, today }: { d: AppData; today: DateStr }) {
  const [k, setK] = useState<MetricKey>('weight')
  const [sheet, setSheet] = useState<'measure' | 'test' | null>(null)
  const [wk, setWk] = useState(currentWeek(d.settings.startDate, today))
  const m = METRICS.find((x) => x.key === k)!
  const o = overall(d, today)
  const r = useMemo(() => weeklyReview(d, today, wk), [d, today, wk])
  const cw = currentWeek(d.settings.startDate, today)
  const total = Object.values(d.sessions).filter((s) => s.status === 'completed' && !s.isRest).length
  return (
    <div className="page">
      <header className="top"><h1>进步</h1><button className="btn small" onClick={() => setSheet('measure')}><Icon n="plus" s={18} />记录测量</button></header>
      <section className="card pad"><div className="tiles">
        <div><b>{total}</b><span>完成训练</span></div><div><b>{o.rate === null ? '—' : `${Math.round(o.rate * 100)}%`}</b><span>完成率</span></div><div><b>{o.partial}</b><span>部分完成</span></div><div><b>{Object.keys(d.setLogs).length}</b><span>记录组数</span></div></div>
        <p className="dim">完成率 = 已完成 ÷ 到昨天为止应完成的 {o.due} 次。休息日不算，改期不会让分母变小。</p></section>
      <section className="card pad"><div className="chips scroll" role="group" aria-label="指标">{METRICS.map((x) => <button key={x.key} className="chip" aria-pressed={x.key === k} onClick={() => setK(x.key)}>{x.name}</button>)}</div>
        <Chart key={k} pts={series(d, k)} unit={m.unit} name={m.name} /></section>
      <section className="card"><div className="card-h"><h2>体能小测</h2><button className="btn small" onClick={() => setSheet('test')}>现在测</button></div>
        <table className="tbl pad"><thead><tr><th>周</th><th>俯卧撑</th><th>平板支撑</th></tr></thead><tbody>{TEST_WEEKS.map((w) => { const s = weekStats(d, w, today); const g = (key: MetricKey) => series(d, key).filter((p) => p.date >= s.from && p.date <= s.to).at(-1)?.v
          return <tr key={w}><td>第 {w} 周</td><td>{g('pushups') ?? '—'}{g('pushups') !== undefined && ' 个'}</td><td>{g('plank') ?? '—'}{g('plank') !== undefined && ' 秒'}</td></tr> })}</tbody></table></section>
      <section className="card"><div className="card-h"><h2>每周复盘</h2><span className="row-in"><button className="icon-btn" aria-label="前一周" disabled={wk <= 1} onClick={() => setWk(wk - 1)}><Icon n="back" s={18} /></button><b>第 {wk} 周</b><button className="icon-btn" aria-label="后一周" disabled={wk >= cw} onClick={() => setWk(wk + 1)}><Icon n="next" s={18} /></button></span></div>
        <div className="pad stack tight review">
          <p><b>训练</b>原计划 {r.stats.planned} 次，完成 {r.stats.plannedDone} 次；本周实际完成 {r.stats.actualDone} 次{r.stats.deferred ? `；延期 ${r.stats.deferred}` : ''}{r.stats.missed ? `；漏练 ${r.stats.missed}` : ''}{r.stats.skipped ? `；放弃 ${r.stats.skipped}` : ''}</p>
          <p><b>力量</b>{r.trends.length ? r.trends.map((t) => <span key={t.exerciseId} className="ln-i">{t.name}{t.weight ? ` ${t.weight}kg` : ''}：每组平均 {n1(t.from)} → {n1(t.to)}{t.unit}</span>) : '未知'}</p>
          <p><b>体重</b>{r.weight.now ? `7 日均值 ${n1(r.weight.now.avg)}kg（${r.weight.now.n} 次测量）${r.weight.prev ? `，前 7 日 ${n1(r.weight.prev.avg)}kg（${r.weight.prev.n} 次）` : ''}` : '未知'}</p>
          <p><b>恢复</b>{r.sleep.n ? `睡眠 ${r.sleep.hours === null ? '未知' : `${n1(r.sleep.hours)} 小时`}，恢复 ${r.sleep.recovery === null ? '未知' : `${n1(r.sleep.recovery)}/5`}（${r.sleep.n} 天记录）` : '未知'}</p>
          <p><b>饮食</b>{r.diet.days}/7 天有记录，共 {r.diet.meals} 餐{r.diet.protein !== null && `；日均蛋白质 ${r.diet.proteinPartial ? '≥' : ''}${Math.round(r.diet.protein)}g`}</p>
          {r.advice.map((a) => <p key={a.text} className="note good"><span>{a.text}<small>依据：{a.basis}</small></span></p>)}
          {r.unknowns.length > 0 && <p className="dim">还不知道：{r.unknowns.join('；')}。</p>}
          <p><b>下周</b>{r.nextFocus}</p>
        </div></section>
      {sheet === 'measure' && <MeasureSheet d={d} today={today} onClose={() => setSheet(null)} />}
      {sheet === 'test' && <TestSheet d={d} date={today} week={cw} onClose={() => setSheet(null)} />}
    </div>
  )
}
