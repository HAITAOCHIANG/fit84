import { useMemo, useState } from 'react'
import { ex } from '../data/exercises'
import { KIND_INFO, PHASE_NAME, WARMUP } from '../data/plan'
import { fullCn, mdCn, type DateStr } from '../lib/date'
import { prefill, suggestLoad, tooHeavy } from '../domain/progression'
import { activeItems, canFinishHint, doneSets, doseText, estimateMinutes, isMissed, isStrength, noteId, outcomeOf, sessionProgress, setLogId, sidesOf } from '../domain/session'
import type { AppData, PrescriptionItem, ScheduledSession, SetLog, Side, SkipReason } from '../domain/types'
import { confirmLoad, finishSession, removeSet, reopenSession, saveNote, saveSet, updateSettings } from '../store/actions'
import { Figure } from './Figure'
import { Bar, Icon, notify, Num, run, Sheet } from './kit'
import { startTimer } from './timer'
import { AdjustSheet } from './Adjust'

export const STATUS_NAME = { pending: '未开始', partial: '部分完成', completed: '已完成', deferred: '已改期', skipped: '已放弃' } as const
const REASONS: SkipReason[] = ['时间不足', '疲劳', '疼痛', '生病', '器械不足', '其他']

export function Teach({ id }: { id: string }) {
  const e = ex(id)
  return (
    <div className="teach">
      <Figure id={id} name={e.name} />
      <p><b>起始</b>{e.start}</p>
      <ol>{e.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <p><b>呼吸</b>{e.breath}</p>
      <p><b>常见错误</b>{e.mistakes.join('；')}</p>
      <p><b>替代动作</b>{e.alternatives.join('；')}</p>
      {e.stress.length > 0 && <p className="dim">主要用到{e.stress.join('、')}部。这些部位有伤时先咨询医生或物理治疗师。</p>}
    </div>
  )
}

function SetRow({ d, s, item, i, side, logs, locked }: { d: AppData; s: ScheduledSession; item: PrescriptionItem; i: number; side: Side; logs: SetLog[]; locked: boolean }) {
  const e = ex(item.exerciseId)
  const log = logs.find((l) => l.id === setLogId(s.id, item.exerciseId, i, side))
  const pf = useMemo(() => prefill(d, item, s.date, i, side), [d, item, s.date, i, side])
  const before = logs.filter((l) => l.side === side && l.setIndex < i).at(-1)
  const [w, setW] = useState<number | undefined>()
  const [v, setV] = useState<number | undefined>()
  const [r, setR] = useState<number | undefined>()
  const load = e.kind === 'load'
  const weight = log ? log.weight : w ?? before?.weight ?? pf.weight
  const val = log ? log.reps ?? log.seconds ?? log.minutes : v ?? pf.value
  const rir = log ? log.rir : r
  const key = item.unit === '次' ? 'reps' : item.unit === '秒' ? 'seconds' : 'minutes'
  const name = `${e.name}第 ${i + 1} 组${side === 'L' ? '左侧' : side === 'R' ? '右侧' : ''}`
  const put = (o: { weight?: number; val?: number; rir?: number }) => {
    const n = { weight, val, rir, ...o }
    if (n.val === undefined || n.val <= 0) { notify(`先填${item.unit === '次' ? '次数' : '时间'}`, true); return Promise.resolve(false) }
    if (load && n.weight === undefined) { notify('先填重量；没拿哑铃填 0', true); return Promise.resolve(false) }
    return run(saveSet(s.id, item.exerciseId, i, side, { ...(load ? { weight: n.weight } : {}), [key]: n.val, ...(n.rir !== undefined ? { rir: n.rir } : {}) }))
  }
  const toggle = async () => {
    if (log) return void run(removeSet(s.id, item.exerciseId, i, side), '已撤销这一组')
    const ok = await put({})
    if (ok && d.settings.autoRest && item.unit !== '分钟' && side !== 'L') startTimer(e.compound ? d.settings.restCompound : d.settings.restIsolation, `${e.name} · 组间休息`)
  }
  return (
    <div className={`set${log ? ' on' : ''}`}>
      <span className="si">{i + 1}{side !== 'both' && <em>{side === 'L' ? '左' : '右'}</em>}</span>
      {load && <Num label={`${name}重量`} value={weight} onChange={(x) => { setW(x); if (log && x !== undefined) void put({ weight: x }) }} unit="kg" max={200} />}
      <Num label={`${name}${item.unit === '次' ? '次数' : '时间'}`} value={val} int onChange={(x) => { setV(x); if (log && x) void put({ val: x }) }} unit={item.unit === '分钟' ? '分' : item.unit} max={item.unit === '秒' ? 3600 : 600} />
      {item.unit === '次' && <label className="rir"><select aria-label={`${name}余力`} value={rir ?? ''} onChange={(x) => { const n = x.target.value === '' ? undefined : Number(x.target.value); setR(n); if (log) void put({ rir: n }) }}>
        <option value="">余力</option>{[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>余{n}{n === 5 ? '+' : ''}</option>)}</select></label>}
      {item.unit === '秒' && !log && <button className="hold" onClick={() => startTimer(val ?? item.max, `${e.name}${side === 'L' ? ' 左' : side === 'R' ? ' 右' : ''}`)} aria-label={`${name}计时`}><Icon n="timer" s={20} /></button>}
      <button className="tick" aria-pressed={!!log} aria-label={`${name}${log ? '已完成，点按撤销' : '标记完成'}`} disabled={locked} onClick={() => void toggle()}><Icon n="check" /></button>
    </div>
  )
}

function LoadAdvice({ d, id }: { d: AppData; id: string }) {
  const g = suggestLoad(d, id)
  const [max, setMax] = useState(d.settings.maxWeight)
  const [step, setStep] = useState(d.settings.step)
  if (!g) return tooHeavy(d, id) ? <div className="note warn"><Icon n="alert" s={18} /><p>最近两次都有组数低于次数下限，重量可能偏重。下次减一档，或换替代动作。</p></div> : null
  if (g.kind === 'capped') return <div className="note"><p><b>已到哑铃上限</b>{g.evidence}。再加会超过你设置的 {d.settings.maxWeight}kg，保持现在的重量。</p></div>
  if (g.kind === 'increase') return (
    <div className="note good"><p><b>可以试 {g.to}kg</b>{g.evidence}。加重后从次数下限做起。</p>
      <button className="btn small primary" onClick={() => void run(confirmLoad(id, g.to), `下次按 ${g.to}kg 预填`)}>确认加重</button></div>
  )
  return (
    <div className="note good"><p><b>满足加重条件</b>{g.evidence}。先填哑铃信息，我才能算出下一档：</p>
      <div className="row2"><Num label="单只最大重量" value={max} onChange={setMax} unit="kg 上限" className="wide" /><Num label="最小调节步长" value={step} onChange={setStep} unit="kg 步长" className="wide" /></div>
      <button className="btn small primary" disabled={!max || !step} onClick={() => void run(updateSettings({ maxWeight: max, step }), '已保存')}>保存哑铃信息</button></div>
  )
}

function ExerciseCard({ d, s, item, logs, open, onToggle, locked }: { d: AppData; s: ScheduledSession; item: PrescriptionItem; logs: SetLog[]; open: boolean; onToggle: () => void; locked: boolean }) {
  const e = ex(item.exerciseId)
  const mine = logs.filter((l) => l.exerciseId === item.exerciseId)
  const note = d.notes[noteId(s.id, item.exerciseId)]
  const [teach, setTeach] = useState(false)
  const [want, setWant] = useState(0)
  const [skip, setSkip] = useState(false)
  const done = doneSets(item, logs)
  const sides = sidesOf(item)
  const rows = Math.max(item.sets, want, ...mine.map((l) => l.setIndex + 1))
  const last = useMemo(() => prefill(d, item, s.date, 0, sides[0]).last, [d, item, s.date, sides])
  const hurt = e.stress.filter((a) => d.profile.injuries.includes(a))
  const full = done >= item.sets
  return (
    <section className={`ex${open ? ' open' : ''}${full ? ' full' : ''}${note?.skipped ? ' skipped' : ''}`}>
      <button className="ex-h" aria-expanded={open} onClick={onToggle}>
        <span className="ex-n"><b>{e.name}</b><small>{doseText(item)}{item.weightHint ? ` · 参考 ${item.weightHint}` : ''}</small></span>
        <span className="ex-c">{note?.skipped ? '已跳过' : full ? <Icon n="check" s={20} /> : item.unit === '分钟' ? '' : `${done}/${item.sets}`}</span>
      </button>
      {open && <div className="ex-b">
        {hurt.length > 0 && <div className="note warn"><Icon n="alert" s={18} /><p>你登记过{hurt.join('、')}部伤病，这个动作会用到。可换：{e.alternatives.join('；')}</p></div>}
        {last && <p className="last">上次 {last}</p>}
        {!locked && <LoadAdvice d={d} id={e.id} />}
        <div className="sets">{Array.from({ length: rows }, (_, i) => sides.map((sd) => <SetRow key={`${i}${sd}`} d={d} s={s} item={item} i={i} side={sd} logs={mine} locked={locked} />))}</div>
        <div className="ex-act">
          <button onClick={() => setTeach(!teach)} aria-expanded={teach}>{teach ? '收起教学' : '动作教学'}</button>
          {!locked && item.unit !== '分钟' && <button onClick={() => setWant(rows + 1)}>加一组</button>}
          {!locked && <button aria-pressed={!!note?.pain} onClick={() => void run(saveNote(s.id, e.id, { pain: !note?.pain }))}>{note?.pain ? '已标疼痛' : '疼痛'}</button>}
          {!locked && (note?.skipped ? <button onClick={() => void run(saveNote(s.id, e.id, { skipped: false, reason: undefined }))}>取消跳过</button> : <button onClick={() => setSkip(true)}>跳过</button>)}
        </div>
        {note?.pain && <div className="note warn"><Icon n="alert" s={18} /><p>尖锐疼痛请立即停止这个动作，不要忍着做完。替代：{e.alternatives.join('；')}。持续疼痛请就医。</p></div>}
        {note?.skipped && <p className="dim">跳过原因：{note.reason}</p>}
        {teach && <Teach id={e.id} />}
        {!locked && <input className="memo" aria-label={`${e.name}备注`} placeholder="备注（可选）" defaultValue={note?.note ?? ''} maxLength={200} onBlur={(x) => { if (x.target.value !== (note?.note ?? '')) void run(saveNote(s.id, e.id, { note: x.target.value })) }} />}
      </div>}
      {skip && <Sheet title={`跳过${e.name}`} onClose={() => setSkip(false)}><div className="stack"><p className="dim">选一个原因。跳过后这次训练会如实记为部分完成。</p>
        {REASONS.map((r) => <button key={r} className="btn left" onClick={() => { void run(saveNote(s.id, e.id, { skipped: true, reason: r, ...(r === '疼痛' ? { pain: true } : {}) })); setSkip(false) }}>{r}</button>)}</div></Sheet>}
    </section>
  )
}

function Warmup({ date }: { date: DateStr }) {
  const key = `fit84-warm-${date}`
  const [on, set] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '[]') } catch { return [] } })
  const [open, setOpen] = useState(false)
  const flip = (id: string) => { const n = on.includes(id) ? on.filter((x) => x !== id) : [...on, id]; set(n); try { localStorage.setItem(key, JSON.stringify(n)) } catch { /* 忽略 */ } }
  return (
    <section className={`ex${open ? ' open' : ''}${on.length === WARMUP.length ? ' full' : ''}`}>
      <button className="ex-h" aria-expanded={open} onClick={() => setOpen(!open)}><span className="ex-n"><b>热身</b><small>5 分钟</small></span><span className="ex-c">{on.length === WARMUP.length ? <Icon n="check" s={20} /> : `${on.length}/${WARMUP.length}`}</span></button>
      {open && <div className="ex-b">{WARMUP.map((w) => <div key={w.id} className="warm"><label><input type="checkbox" checked={on.includes(w.id)} onChange={() => flip(w.id)} />{w.name}</label><button onClick={() => startTimer(w.sec, w.name)} aria-label={`${w.name}计时 ${w.sec} 秒`}><Icon n="timer" s={18} />{w.sec} 秒</button></div>)}</div>}
    </section>
  )
}

export function SessionView({ d, s, today }: { d: AppData; s: ScheduledSession; today: DateStr }) {
  const logs = useMemo(() => Object.values(d.setLogs).filter((l) => l.sessionId === s.id), [d.setLogs, s.id])
  const p = sessionProgress(s, logs)
  const items = activeItems(s)
  const first = items.find((i) => doneSets(i, logs) < i.sets && !d.notes[noteId(s.id, i.exerciseId)]?.skipped)?.exerciseId
  const [open, setOpen] = useState<string | null | undefined>(undefined)
  const [adj, setAdj] = useState(false)
  const [end, setEnd] = useState(false)
  const future = s.date > today
  const locked = future || s.status === 'skipped' || !!s.finishedAt
  const cur = open === undefined ? (locked || s.date !== today ? null : first) : open
  const cut = s.items.filter((i) => i.omitted)
  const notes = Object.values(d.notes).filter((n) => n.sessionId === s.id)
  const out = outcomeOf(s, logs, notes)

  if (s.isRest) return (
    <section className="card sess"><div className="sess-h"><div><h2>休息日</h2><p className="dim">{fullCn(s.date)} · 不计为缺勤</p></div></div>
      <p className="pad">今天不用练。想动一动，可以轻松散步 20 分钟。</p>
      {!future && items.map((i) => <ExerciseCard key={i.exerciseId} d={d} s={s} item={i} logs={logs} open={cur === i.exerciseId} onToggle={() => setOpen(cur === i.exerciseId ? null : i.exerciseId)} locked={false} />)}</section>
  )
  return (
    <section className="card sess">
      <div className="sess-h">
        <div><h2>{KIND_INFO[s.kind].name}</h2>
          <p className="dim">{PHASE_NAME[s.phase]} · 约 {estimateMinutes(s)} 分钟{s.status !== 'pending' && s.status !== 'partial' ? ` · ${STATUS_NAME[s.status]}` : s.finishedAt ? ' · 部分完成' : ''}</p></div>
        {!s.finishedAt && s.status !== 'partial' && s.status !== 'skipped' && !s.outOfPlan && <button className="btn small" onClick={() => setAdj(true)}><Icon n="move" s={18} />调整</button>}
      </div>
      {s.date !== s.originalDate && <p className="pad dim">原定 {fullCn(s.originalDate)}{s.adjustReason ? ` · ${s.adjustReason}` : ''}</p>}
      {s.outOfPlan && <p className="pad dim">这是修改开始日期之前的记录，已保留。</p>}
      {s.status === 'skipped' ? <p className="pad dim">已放弃{s.skipReason ? `：${s.skipReason}` : ''}。想恢复，可在“我的 → 计划调整记录”里撤销。</p> : <>
        <div className="pad"><Bar v={p.ratio} label="训练进度" /><small className="dim">{p.done}/{p.total} 组</small></div>
        {cut.length > 0 && <p className="pad dim">这次省略：{cut.map((i) => ex(i.exerciseId).name).join('、')}{s.adjustReason ? `（${s.adjustReason}）` : ''}</p>}
        {s.reduced && s.reduced !== 'time' && s.reduced !== 'health' && <p className="pad dim">{s.adjustReason}</p>}
        {isMissed(s, today) && <p className="note pad-m"><span>在这里打卡会<b>补录到 {mdCn(s.date)}</b>。如果想改天再练，请点“调整”。</span></p>}
        {s.week === 1 && !locked && isStrength(s) && <p className="pad dim">第 1 周每个动作可以少做一组。做到还剩 2–3 次余力就停。</p>}
        {!locked && (isStrength(s) || s.kind === 'cardio_core') && <Warmup date={s.date} />}
        {items.map((i) => <ExerciseCard key={i.exerciseId} d={d} s={s} item={i} logs={logs} open={cur === i.exerciseId} onToggle={() => setOpen(cur === i.exerciseId ? null : i.exerciseId)} locked={locked} />)}
        {future ? <p className="pad dim">还没到这一天，只能查看。想提前练，请点“调整”。</p>
          : s.finishedAt ? <div className="pad"><button className="btn wide" onClick={() => void run(reopenSession(s.id), '已重新打开，可以修改')}>重新打开修改</button></div>
          : <div className="pad"><button className="btn primary wide" disabled={!out} onClick={() => setEnd(true)}>{out ? '结束训练' : '完成至少一组后可结束'}</button></div>}
      </>}
      {adj && <AdjustSheet d={d} s={s} today={today} onClose={() => setAdj(false)} />}
      {end && out && <Sheet title="结束训练" onClose={() => setEnd(false)} footer={<div className="row2"><button className="btn" onClick={() => setEnd(false)}>继续练</button><button className="btn primary" onClick={() => { setEnd(false); void run(finishSession(s.id), out === 'completed' ? '已完成，辛苦了' : '已记为部分完成') }}>{out === 'completed' ? '记为完成' : '记为部分完成'}</button></div>}>
        <div className="stack"><p>做了 {p.done}/{p.total} 组。</p>{out === 'partial' && <p className="dim">{canFinishHint(s)}没做的组不会挪到明天。</p>}<p className="dim">结束后还可以重新打开修改。</p></div></Sheet>}
    </section>
  )
}
