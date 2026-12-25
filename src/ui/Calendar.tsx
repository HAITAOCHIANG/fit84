import { useEffect, useMemo, useRef, useState } from 'react'
import { KIND_INFO } from '../data/plan'
import { SLOT_NAME, SLOTS } from '../data/meals'
import { addDays, diffDays, fullCn, mondayOf, range, type DateStr } from '../lib/date'
import { dayItems, mealId, planFor, showTotal, totals } from '../domain/nutrition'
import { dayIndexOf, PLAN_DAYS, planEnd, weekOf } from '../domain/plan'
import { dayView, type DayView } from '../domain/session'
import { currentWeek, weekStats } from '../domain/stats'
import type { AppData } from '../domain/types'
import { recordDate } from '../store/actions'
import { sessionsOn } from '../coach/tools'
import { Icon } from './kit'
import { SessionView } from './Session'

const MARK: Record<DayView, { icon?: string; t: string }> = {
  completed: { icon: 'check', t: '完成' }, partial: { icon: 'dash', t: '部分完成' }, skipped: { icon: 'close', t: '跳过' }, missed: { icon: 'alert', t: '漏练' },
  todo: { t: '今天' }, future: { t: '未开始' }, rest: { t: '休息' }, empty: { t: '无安排' },
}
export function Calendar({ d, today, day, setDay, onDiet }: { d: AppData; today: DateStr; day: DateStr | null; setDay: (d: DateStr | null) => void; onDiet: (d: DateStr) => void }) {
  const start = d.settings.startDate, end = planEnd(start)
  const [wk, setWk] = useState(currentWeek(start, today))
  const map = useMemo(() => {
    const m = new Map<DateStr, ReturnType<typeof sessionsOn>>()
    for (const s of Object.values(d.sessions)) { const k = recordDate(s); m.set(k, [...(m.get(k) ?? []), s].sort((a, b) => Number(a.isRest) - Number(b.isRest))) }
    return m
  }, [d.sessions])
  const keys = [...map.keys(), start, end].sort()
  const from = mondayOf(keys[0]), to = keys.at(-1)!
  const weeks = Math.floor(diffDays(from, to) / 7) + 1
  const cur = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!day) cur.current?.scrollIntoView({ block: 'center' }) }, [day])
  if (day) return <Day d={d} today={today} day={day} setDay={setDay} onDiet={onDiet} />
  const s = weekStats(d, wk, today)
  return (
    <div className="page">
      <header className="top"><h1>日历</h1></header>
      <section className="card pad">
        <div className="daynav flat"><button className="icon-btn" aria-label="前一周" disabled={wk <= 1} onClick={() => setWk(wk - 1)}><Icon n="back" /></button><b>第 {wk} 周<small>{fullCn(s.from)} – {fullCn(s.to)}</small></b><button className="icon-btn" aria-label="后一周" disabled={wk >= 12} onClick={() => setWk(wk + 1)}><Icon n="next" /></button></div>
        <div className="tiles"><div><b>{s.plannedDone}/{s.planned}</b><span>原计划完成</span></div><div><b>{s.actualDone}</b><span>本周实际完成</span></div><div><b>{s.deferred}</b><span>延期</span></div><div><b>{s.missed + s.skipped + s.partial}</b><span>未完成</span></div></div>
        <p className="dim">未完成包括漏练 {s.missed}、放弃 {s.skipped}、部分完成 {s.partial}。改期不会减少原计划的次数。</p>
      </section>
      <div className="calhead">{['一', '二', '三', '四', '五', '六', '日'].map((x) => <span key={x}>{x}</span>)}</div>
      <div className="cal">{range(from, weeks * 7).map((x) => {
        const list = map.get(x) ?? []
        const v = dayView(list, today)
        const inPlan = x >= start && x <= end
        const work = list.filter((l) => !l.isRest)
        const [, m, dd] = x.split('-').map(Number)
        return <button key={x} ref={x === today ? cur : undefined} className={`cell v-${v}${x === today ? ' now' : ''}${inPlan || list.length ? '' : ' out'}`} onClick={() => setDay(x)}
          aria-label={`${fullCn(x)}，${work.map((l) => KIND_INFO[l.kind].short).join('、') || '休息'}，${MARK[v].t}`}>
          <b>{dd === 1 || x === from ? `${m}/${dd}` : dd}</b><span>{work.length > 1 ? `${KIND_INFO[work[0].kind].short}+` : work.length ? KIND_INFO[work[0].kind].short : list.length ? '休息' : ''}</span>
          <i>{MARK[v].icon && <Icon n={MARK[v].icon!} s={14} />}{v === 'future' && work.some((l) => l.status === 'deferred') && <Icon n="move" s={14} />}</i></button>
      })}</div>
      <div className="legend">{(['completed', 'partial', 'missed', 'skipped'] as DayView[]).map((v) => <span key={v} className={`v-${v}`}><i><Icon n={MARK[v].icon!} s={14} /></i>{MARK[v].t}</span>)}<span><i><Icon n="move" s={14} /></i>已改期</span></div>
    </div>
  )
}
function Day({ d, today, day, setDay, onDiet }: { d: AppData; today: DateStr; day: DateStr; setDay: (d: DateStr | null) => void; onDiet: (d: DateStr) => void }) {
  const list = sessionsOn(d, day)
  const moved = Object.values(d.sessions).filter((s) => s.originalDate === day && recordDate(s) !== day)
  const idx = dayIndexOf(d.settings.startDate, day)
  const t = totals(dayItems(d, day))
  const show = list.some((s) => !s.isRest) ? list.filter((s) => !s.isRest) : list
  return (
    <div className="page">
      <header className="top sub"><button className="icon-btn" aria-label="返回日历" onClick={() => setDay(null)}><Icon n="back" /></button><div><h1>{fullCn(day)}</h1><p className="dim">{idx >= 1 && idx <= PLAN_DAYS ? `第 ${idx} 天 · 第 ${weekOf(idx)} 周` : '计划之外'}</p></div>
        <span className="row-in"><button className="icon-btn" aria-label="前一天" onClick={() => setDay(addDays(day, -1))}><Icon n="back" /></button><button className="icon-btn" aria-label="后一天" onClick={() => setDay(addDays(day, 1))}><Icon n="next" /></button></span></header>
      {moved.map((s) => <p key={s.id} className="note"><span>原定的{KIND_INFO[s.kind].short}已改到 <button className="link" onClick={() => setDay(recordDate(s))}>{fullCn(recordDate(s))}</button></span></p>)}
      {show.map((s) => <SessionView key={s.id} d={d} s={s} today={today} />)}
      {!list.length && <section className="card pad"><p>这天没有安排训练。</p></section>}
      <section className="card"><div className="card-h"><h2>饮食</h2><button className="link" onClick={() => onDiet(day)}>{day > today ? '查看和修改' : '记录'}<Icon n="next" s={16} /></button></div>
        {t.kcal.count > 0 && <p className="pad dim">已吃 <b className="ink">{showTotal(t.kcal)}</b> kcal · 蛋白质 {showTotal(t.protein)}g</p>}
        {SLOTS.map((s) => { const l = d.mealLogs[mealId(day, s)]; return <div className="mini" key={s}><span><b>{SLOT_NAME[s]}</b><small>{l?.items.length ? l.items.map((i) => i.name).join('、') : `计划：${planFor(d, day, s).name}`}</small></span>{l?.items.length ? <span className="ok"><Icon n="check" s={18} />已记</span> : null}</div> })}</section>
    </div>
  )
}
