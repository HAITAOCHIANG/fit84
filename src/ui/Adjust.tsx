import { useMemo, useState } from 'react'
import { KIND_INFO } from '../data/plan'
import { addDays, fullCn, type DateStr } from '../lib/date'
import { avoidPainOption, checkMove, deloadOption, noEquipmentOption, reduceForTime, skipOption, suggestMoves, type Conflict } from '../domain/scheduler'
import { isStrength } from '../domain/session'
import type { AppData, BodyArea, ScheduledSession, ScheduleOption, SkipReason } from '../domain/types'
import { schedCtx } from '../coach/tools'
import { applyOption } from '../store/actions'
import { Chips, Num, run, Sheet } from './kit'

export function OptionPreview({ d, o }: { d: AppData; o: ScheduleOption }) {
  const many = o.patches.length > 8
  return (
    <div className="opt">
      <b>{o.title}</b>
      <table><tbody>{(many ? o.patches.filter((p) => !d.sessions[p.sessionId]?.isRest).slice(0, 5) : o.patches).map((p) => {
        const s = d.sessions[p.sessionId]
        if (!s) return null
        const from = p.before.date ?? s.date
        return <tr key={p.sessionId}><td>{KIND_INFO[s.kind].short}</td><td>{p.after.date ? <>{fullCn(from)} → <b>{fullCn(p.after.date)}</b></> : p.after.status === 'skipped' ? <>{fullCn(from)} · 放弃</> : <>{fullCn(from)} · 调整内容</>}
          {s.originalDate !== from && <small>原定 {fullCn(s.originalDate)}</small>}</td></tr>
      })}{many && <tr><td /><td className="dim">以及后面的全部训练</td></tr>}</tbody></table>
      <ul>{o.notes.map((n) => <li key={n}>{n}</li>)}<li>原因：{o.reason}</li></ul>
    </div>
  )
}

export function AdjustSheet({ d, s, today, onClose }: { d: AppData; s: ScheduledSession; today: DateStr; onClose: () => void }) {
  const [mode, setMode] = useState<'home' | 'move' | 'time' | 'pain' | 'less' | 'gear' | 'skip'>('home')
  const [min, setMin] = useState<number | undefined>(20)
  const [areas, setAreas] = useState<BodyArea[]>([])
  const [date, setDate] = useState('')
  const [reason, setReason] = useState<SkipReason>('时间不足')
  const ctx = useMemo(() => schedCtx(d, today), [d, today])
  const auto = useMemo(() => (mode === 'move' ? suggestMoves(ctx, s.id, s.date < today ? '漏练补课' : '时间冲突') : null), [mode, ctx, s, today])
  const picked = useMemo(() => (mode === 'move' && date ? checkMove(ctx, s.id, date) : null), [mode, date, ctx, s.id])
  const apply = (o: ScheduleOption) => void run(applyOption(o), '已更新计划，可在“我的”里撤销').then((ok) => { if (ok) onClose() })
  const Opt = ({ o }: { o: ScheduleOption }) => <div className="stack tight"><OptionPreview d={d} o={o} /><button className="btn primary" onClick={() => apply(o)}>确认这个安排</button></div>
  const Bad = ({ c }: { c: Conflict[] }) => <div className="note warn"><div><b>{fullCn(date)} 不安全</b>{c.map((x) => <p key={x.key}>{x.message}</p>)}</div></div>
  const eq = noEquipmentOption(s), pain = areas.length ? avoidPainOption(s, areas) : null
  const title = { home: '调整这次训练', move: '改期', time: '时间不够', pain: '身体不适', less: '减量', gear: '没有哑铃', skip: '放弃这一次' }[mode]
  const missed = s.date < today
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="stack">
        {mode === 'home' && <>
          <button className="btn left" onClick={() => setMode('move')}><span>改到别的日子<small>自动检查肌群恢复和休息</small></span></button>
          {!missed && <button className="btn left" onClick={() => setMode('time')}><span>今天时间不够<small>保留主动作，缩短时长</small></span></button>}
          {!missed && isStrength(s) && <button className="btn left" onClick={() => setMode('less')}><span>有点累，减量约 1/3<small>重量不变，每个动作少做一些组</small></span></button>}
          {!missed && isStrength(s) && <button className="btn left" onClick={() => setMode('pain')}><span>身体有地方不舒服<small>避开相关动作</small></span></button>}
          {!missed && isStrength(s) && <button className="btn left" disabled={!eq.patches.length} onClick={() => setMode('gear')}><span>手边没有哑铃<small>{eq.patches.length ? eq.notes.join('；') : '这次主要靠哑铃，建议改期'}</small></span></button>}
          <button className="btn left" onClick={() => setMode('skip')}><span>放弃这一次<small>保留在历史里，不用偿还</small></span></button>
        </>}
        {mode === 'move' && auto && <>
          <label className="field"><div><b>指定日期</b><small>或直接选下面的建议</small></div><input type="date" value={date} min={today} max={addDays(ctx.planEnd, 28)} onChange={(e) => setDate(e.target.value)} /></label>
          {picked ? (picked.option ? <Opt o={picked.option} /> : <><Bad c={picked.conflicts} />{picked.alternatives.map((o) => <Opt key={o.key} o={o} />)}</>)
            : auto.options.length ? auto.options.map((o) => <Opt key={o.key} o={o} />) : <><div className="note warn"><p>{auto.conflict}</p></div><button className="btn" onClick={() => setMode('skip')}>放弃这一次</button></>}
        </>}
        {mode === 'time' && <><div className="field"><div><b>大约有多久</b></div><Num label="可用分钟" value={min} onChange={setMin} int unit="分钟" max={180} /></div>{min && min >= 5 ? <Opt o={reduceForTime(s, min)} /> : <p className="dim">至少 5 分钟。</p>}</>}
        {mode === 'less' && <Opt o={deloadOption(s)} />}
        {mode === 'gear' && <Opt o={eq} />}
        {mode === 'pain' && <><p className="dim">尖锐疼痛请直接停止训练。胸痛、晕厥、呼吸困难请立即就医。</p>
          <Chips<BodyArea> label="不适部位" value={areas} options={['肩', '肘', '腕', '腰', '膝', '颈']} onChange={setAreas} />
          {areas.length > 0 && (pain ? <Opt o={pain} /> : <><div className="note warn"><p>今天的动作都会用到这个部位，建议先不练。</p></div><button className="btn" onClick={() => setMode('move')}>改期</button></>)}</>}
        {mode === 'skip' && <><Chips<SkipReason> label="原因" value={[reason]} options={['时间不足', '疲劳', '疼痛', '生病', '器械不足', '其他']} onChange={(v) => setReason(v.at(-1) ?? reason)} /><Opt o={skipOption(s, reason)} /></>}
      </div>
    </Sheet>
  )
}
