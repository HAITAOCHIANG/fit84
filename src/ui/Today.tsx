import { useMemo, useState } from 'react'
import { KIND_INFO, PHASE_NAME } from '../data/plan'
import { SLOT_NAME, SLOTS } from '../data/meals'
import { diffDays, fullCn, mdCn, type DateStr } from '../lib/date'
import { allergensIn, dayItems, mealId, planFor, showTotal, totals } from '../domain/nutrition'
import { dayIndexOf, PLAN_DAYS, phaseOf, planEnd, weekOf } from '../domain/plan'
import { deloadOption, holdPhaseOption, shiftWeeksOption } from '../domain/scheduler'
import { isMissed, isStrength } from '../domain/session'
import { phaseReadiness, testDue } from '../domain/stats'
import type { AppData, ScheduledSession, ScheduleOption } from '../domain/types'
import { schedCtx, sessionsOn } from '../coach/tools'
import { adoptPlan, applyOption } from '../store/actions'
import { AdjustSheet, OptionPreview } from './Adjust'
import { Icon, run, Sheet } from './kit'
import { TestSheet } from './Measure'
import { SleepCard, WaterCard } from './Recovery'
import { SessionView } from './Session'

export function Today({ d, today, onCoach, onDiet, onBackup }: { d: AppData; today: DateStr; onCoach: () => void; onDiet: () => void; onBackup: () => void }) {
  const start = d.settings.startDate
  const idx = dayIndexOf(start, today)
  const list = sessionsOn(d, today)
  const inPlan = idx >= 1 && idx <= PLAN_DAYS
  const phase = phaseOf(Math.min(PLAN_DAYS, Math.max(1, idx)))
  const work = list.filter((s) => !s.isRest || list.length === 1)
  return (
    <div className="page">
      <header className="top">
        <div><h1>{fullCn(today)}</h1>
          <p className="dim">{idx < 1 ? `距离开始还有 ${1 - idx} 天` : inPlan ? `第 ${idx} 天 · 第 ${weekOf(idx)} 周 · ${PHASE_NAME[phase]}` : `84 天计划已在 ${mdCn(planEnd(start))} 结束`}</p></div>
        <button className="btn small" onClick={onCoach}><Icon n="chat" s={18} />教练</button>
      </header>
      <Banners d={d} today={today} onBackup={onBackup} />
      {work.length ? work.map((s) => <SessionView key={s.id} d={d} s={s} today={today} />)
        : <section className="card"><div className="pad"><h2>今天没有安排训练</h2><p className="dim">{idx < 1 ? `计划从 ${fullCn(start)} 开始。现在可以先熟悉动作库，记录饮食和体重。` : '可以休息，或到日历里查看其他日期。'}</p></div></section>}
      <Meals d={d} today={today} onDiet={onDiet} />
      <WaterCard d={d} date={today} />
      <SleepCard d={d} date={today} />
    </div>
  )
}

function Banners({ d, today, onBackup }: { d: AppData; today: DateStr; onBackup: () => void }) {
  const missed = useMemo(() => Object.values(d.sessions).filter((s) => isMissed(s, today)).sort((a, b) => b.date.localeCompare(a.date)), [d.sessions, today])
  const [open, setOpen] = useState(false)
  const [adj, setAdj] = useState<ScheduledSession | null>(null)
  const [test, setTest] = useState(false)
  const [opt, setOpt] = useState<ScheduleOption | null>(null)
  const idx = dayIndexOf(d.settings.startDate, today)
  const week = weekOf(idx)
  const cur = sessionsOn(d, today).find((s) => isStrength(s) && (s.status === 'pending' || s.status === 'deferred'))
  const ready = useMemo(() => phaseReadiness(d, today), [d, today])
  const hold = ready && !ready.ready ? holdPhaseOption(schedCtx(d, today)) : null
  const shift = open && missed.length >= 3 ? shiftWeeksOption(schedCtx(d, today)) : null
  const due = testDue(d, today)
  const records = Object.keys(d.setLogs).length + Object.keys(d.mealLogs).length
  const since = Math.floor((Date.now() - (d.settings.lastBackupAt ?? Math.min(...Object.values(d.revisions).map((r) => r.at), Date.now()))) / 86400000)
  const items = [
    missed.length > 0 && <Banner key="m" t={`${missed.length} 次训练漏练`} s="可以改期、补录或放弃，不用加倍偿还" b="处理" on={() => setOpen(true)} warn />,
    hold && ready && <Banner key="h" t="建议先沿用上一阶段的组数" s={`上阶段力量课完成 ${Math.round(ready.rate * 100)}%${ready.recovery !== null ? `，近期恢复 ${ready.recovery.toFixed(1)}/5` : ''}`} b="查看" on={() => setOpt(hold)} />,
    (week === 4 || week === 8) && cur && !cur.reduced && <Banner key="d" t={`第 ${week} 周：疲劳明显就减量`} s="组数约减 1/3；状态好就照常练" b="减量" on={() => setOpt(deloadOption(cur))} />,
    due?.ok && <Banner key="t" t={`第 ${due.week} 周体能小测`} s={`还差：${due.missing.map((k) => (k === 'pushups' ? '俯卧撑最多次数' : '平板支撑时长')).join('、')}`} b="记录" on={() => setTest(true)} />,
    records > 0 && since >= 7 && <Banner key="b" t={d.settings.lastBackupAt ? `已经 ${since} 天没有备份` : '还没有备份过'} s="数据只在这台手机里，清除浏览器数据会丢失" b="备份" on={onBackup} />,
  ].filter(Boolean).slice(0, 2)
  return <>
    {items}
    {open && <Sheet title="漏练的训练" onClose={() => setOpen(false)}><div className="stack">
      <p className="dim">一次处理一个。优先补力量课；太久以前的放弃就好。</p>
      {shift && <button className="btn left" onClick={() => { setOpen(false); setOpt(shift) }}><span>{shift.title}<small>适合出差、生病等较长中断</small></span></button>}
      {missed.map((s) => <button key={s.id} className="btn left" onClick={() => { setOpen(false); setAdj(s) }}><span>{fullCn(s.date)} · {KIND_INFO[s.kind].short}<small>{s.date !== s.originalDate ? `原定 ${fullCn(s.originalDate)}` : `${diffDays(s.date, today)} 天前`}{isStrength(s) ? ' · 力量课' : ''}</small></span><Icon n="next" s={18} /></button>)}
      <p className="dim">已经练了、只是忘记打卡？到日历里点那一天补录。</p></div></Sheet>}
    {adj && <AdjustSheet d={d} s={adj} today={today} onClose={() => setAdj(null)} />}
    {opt && <Sheet title="确认调整" onClose={() => setOpt(null)} footer={<div className="row2"><button className="btn" onClick={() => setOpt(null)}>保持原计划</button><button className="btn primary" onClick={() => void run(applyOption(opt), '已更新计划').then((ok) => { if (ok) setOpt(null) })}>确认</button></div>}><OptionPreview d={d} o={opt} /></Sheet>}
    {test && due && <TestSheet d={d} date={today} week={due.week} onClose={() => setTest(false)} />}
  </>
}
const Banner = ({ t, s, b, on, warn }: { t: string; s: string; b: string; on: () => void; warn?: boolean }) => (
  <div className={`banner${warn ? ' warn' : ''}`}><div><b>{t}</b><small>{s}</small></div><button className="btn small" onClick={on}>{b}</button></div>
)

function Meals({ d, today, onDiet }: { d: AppData; today: DateStr; onDiet: () => void }) {
  const t = totals(dayItems(d, today))
  const has = t.kcal.count > 0
  return (
    <section className="card">
      <div className="card-h"><h2>饮食</h2><button className="link" onClick={onDiet}>全部<Icon n="next" s={16} /></button></div>
      <p className="pad dim">{has ? <>已吃 <b className="ink">{showTotal(t.kcal)}</b> kcal · 蛋白质 <b className="ink">{showTotal(t.protein)}</b>g（参考 {d.goal.proteinMin}–{d.goal.proteinMax}g）</> : '还没有记录。只有确认吃过的才会计入。'}</p>
      {SLOTS.map((s) => {
        const log = d.mealLogs[mealId(today, s)]
        const plan = planFor(d, today, s)
        const al = allergensIn(d, plan.items, d.profile.allergies)
        return <div className="mini" key={s}><span><b>{SLOT_NAME[s]}{s === 'snack' && <em>可选</em>}</b><small>{log?.items.length ? log.items.map((i) => i.name).join('、') : plan.name}{!log && al.length > 0 && ` · 含${al.join('、')}`}</small></span>
          {log?.items.length ? <span className="ok"><Icon n="check" s={18} />已记</span>
            : al.length > 0 ? <button className="btn small" onClick={onDiet}>替换</button>
            : <button className="btn small" aria-label={`${SLOT_NAME[s]}按计划吃了`} onClick={() => void run(adoptPlan(today, s, plan.items), `已记录${SLOT_NAME[s]}`)}>吃了</button>}</div>
      })}
    </section>
  )
}
