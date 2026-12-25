import { useEffect, useRef, useState } from 'react'
import { ex } from '../data/exercises'
import { SLOT_NAME } from '../data/meals'
import { fullCn, type DateStr } from '../lib/date'
import { showTotal, totals } from '../domain/nutrition'
import { METRICS, type MetricKey } from '../domain/stats'
import type { AppData, ChatMessage, PendingProposal, ProposalPayload, WorkoutDraftSet } from '../domain/types'
import { askRemote, remoteReady } from '../coach/remote'
import { ruleReply, STARTERS, type Pending } from '../coach/rules'
import type { Reply } from '../coach/tools'
import { addChat, confirmProposal, expireOthers, rejectProposal } from '../store/actions'
import { getData, uid } from '../store/store'
import { OptionPreview } from './Adjust'
import { Icon, Num, run } from './kit'

export function Coach({ d, today, onClose }: { d: AppData; today: DateStr; onClose: () => void }) {
  const [t, setT] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<Pending | undefined>(undefined)
  const end = useRef<HTMLDivElement>(null)
  const dlg = useRef<HTMLDialogElement>(null)
  const chat = Object.values(d.chat).sort((a, b) => a.at - b.at)
  const remote = remoteReady(d)
  useEffect(() => { const el = dlg.current!; if (!el.open) el.showModal(); return () => el.close() }, [])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [chat.length, busy])

  const send = async (text: string) => {
    const q = text.trim()
    if (!q || busy) return
    setT(''); setBusy(true)
    const at = Date.now()
    const user: ChatMessage = { id: uid('m'), at, role: 'user', text: q }
    if (!(await run(addChat([user])))) { setT(q); setBusy(false); return }
    const save = (r: Reply, mode: ChatMessage['mode'], extra: ChatMessage[] = []) => {
      const ps: PendingProposal[] = r.payloads.map((payload) => ({ id: uid('p'), at: Date.now(), status: 'pending', payload }))
      return run(addChat([...extra, { id: uid('m'), at: Date.now() + 1, role: 'assistant', text: r.text, mode, proposalIds: ps.map((p) => p.id), chips: r.chips }], ps))
    }
    const local = () => { const r = ruleReply(getData(), today, q, pending.current); pending.current = r.pending; return r }
    try {
      if (remote) {
        try { await save(await askRemote(getData(), today, chat, q), 'remote') } catch (e) {
          const why = (e as Error).message
          await save(local(), 'rules', [{ id: uid('m'), at: Date.now(), role: 'assistant', mode: 'system', text: `${why}。没有写入任何数据。下面改由规则助手回答。` }])
        }
      } else await save(local(), 'rules')
    } finally { setBusy(false) }
  }
  const lastA = chat.filter((m) => m.role === 'assistant').at(-1)
  const chips = !busy && chat.at(-1)?.role === 'assistant' ? lastA?.chips : chat.length ? undefined : STARTERS
  return (
    <dialog ref={dlg} className="sheet full coach" aria-label="教练" onCancel={(e) => { e.preventDefault(); onClose() }}>
      <div className="sheet-in">
        <header><div><h2>教练</h2><small className="dim">{remote ? 'AI 模式 · 会把相关记录发送给你配置的服务' : '规则助手 · 离线可用，不是 AI'}</small></div><button className="icon-btn" aria-label="关闭教练" onClick={onClose}><Icon n="close" /></button></header>
        <div className="sheet-body chat" role="log" aria-live="polite">
          {!chat.length && <p className="dim">可以汇报训练和饮食、处理漏练、问动作，或做每周复盘。所有记录和改期都会先给你预览，你确认后才写入。</p>}
          {chat.map((m) => <div key={m.id} className={`msg ${m.role}${m.mode === 'system' ? ' sys' : ''}`}>
            <div className="bub">{m.text}</div>
            {m.mode === 'remote' && <small className="dim">AI 生成，可能有误</small>}
            {m.proposalIds?.map((id) => d.proposals[id] && <Proposal key={id} d={d} p={d.proposals[id]} siblings={m.proposalIds!} />)}
          </div>)}
          {busy && <div className="msg assistant"><div className="bub dim">正在处理…</div></div>}
          <div ref={end} />
        </div>
        <footer>
          {chips && chips.length > 0 && <div className="chips scroll">{chips.map((c) => <button key={c} className="chip" onClick={() => void send(c)}>{c}</button>)}</div>}
          <form className="ask" onSubmit={(e) => { e.preventDefault(); void send(t) }}><input value={t} onChange={(e) => setT(e.target.value)} placeholder="例如：5kg卧推12/10/8" aria-label="对教练说" enterKeyHint="send" maxLength={1000} /><button className="send" aria-label="发送" disabled={!t.trim() || busy}><Icon n="send" /></button></form>
        </footer>
      </div>
    </dialog>
  )
}

const DONE = { confirmed: '已确认写入', rejected: '已取消，没有改动', expired: '已失效' } as const
function Proposal({ d, p, siblings }: { d: AppData; p: PendingProposal; siblings: string[] }) {
  const [e, setE] = useState<ProposalPayload>(p.payload)
  const v = p.status === 'pending' ? e : p.payload
  const live = p.status === 'pending'
  const ok = async () => { if (await run(confirmProposal(p.id, e), '已写入') && e.type === 'schedule') await expireOthers(siblings.filter((x) => x !== p.id)) }
  return (
    <div className={`prop${live ? '' : ' off'}`}>
      {v.type === 'schedule' && <OptionPreview d={d} o={v.option} />}
      {v.type === 'workoutLog' && <WorkoutEdit v={v.draft.sets} id={v.draft.exerciseId} head={`${fullCn(v.draft.date)} · ${ex(v.draft.exerciseId).name}`} live={live} onChange={(sets) => setE({ ...v, draft: { ...v.draft, sets } })} />}
      {v.type === 'mealLog' && <div className="stack tight"><b>{fullCn(v.draft.date)} · {SLOT_NAME[v.draft.slot]}</b>
        {v.draft.items.map((i, k) => <div className="eat" key={i.id}><span><b>{i.name}</b><small>{i.kcal === null ? '营养未知' : `${i.kcal} kcal/${i.basis === 1 ? '份' : `${i.basis}${i.unit}`}`}</small></span>
          {live ? <><Num label={`${i.name}份量`} value={i.amount ?? undefined} unit={i.unit} placeholder="未知" max={5000} onChange={(a) => setE({ ...v, draft: { ...v.draft, items: v.draft.items.map((x, j) => (j === k ? { ...x, amount: a ?? null } : x)) } })} />
            <button className="icon-btn" aria-label={`移除${i.name}`} onClick={() => setE({ ...v, draft: { ...v.draft, items: v.draft.items.filter((_, j) => j !== k) } })}><Icon n="trash" s={18} /></button></> : <span>{i.amount ?? '未知'}{i.unit}</span>}</div>)}
        <small className="dim">合计 {showTotal(totals(v.draft.items).kcal)} kcal · 蛋白质 {showTotal(totals(v.draft.items).protein)}g</small></div>}
      {v.type === 'water' && <b>{fullCn(v.date)} · 饮水 {v.ml}ml</b>}
      {v.type === 'sleep' && <b>{fullCn(v.date)} · 睡眠 {v.hours} 小时</b>}
      {v.type === 'measurement' && <b>{fullCn(v.date)} · {Object.entries(v.values).map(([k, x]) => { const m = METRICS.find((y) => y.key === (k as MetricKey)); return `${m?.name} ${x}${m?.unit}` }).join('、')}</b>}
      {live ? <div className="row2"><button className="btn small" onClick={() => void run(rejectProposal(p.id))}>不用</button><button className="btn small primary" disabled={(v.type === 'mealLog' && !v.draft.items.length) || (v.type === 'workoutLog' && !v.draft.sets.length)} onClick={() => void ok()}>确认</button></div> : <small className="dim">{DONE[p.status as keyof typeof DONE]}</small>}
    </div>
  )
}
function WorkoutEdit({ v, id, head, live, onChange }: { v: WorkoutDraftSet[]; id: string; head: string; live: boolean; onChange: (s: WorkoutDraftSet[]) => void }) {
  const e = ex(id)
  const key = e.kind === 'time' ? 'seconds' : e.kind === 'cardio' ? 'minutes' : 'reps'
  const unit = { seconds: '秒', minutes: '分钟', reps: '次' }[key]
  const set = (i: number, p: Partial<WorkoutDraftSet>) => onChange(v.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return <div className="stack tight"><b>{head}</b>{v.map((s, i) => <div key={i} className="pset"><span>第 {v.slice(0, i + 1).filter((x) => x.side === s.side).length} 组{s.side === 'L' ? ' 左' : s.side === 'R' ? ' 右' : ''}</span>
    {live ? <>{e.kind === 'load' && <Num label={`第 ${i + 1} 行重量`} value={s.weight} unit="kg" max={200} onChange={(x) => x !== undefined && set(i, { weight: x })} />}<Num label={`第 ${i + 1} 行${unit}`} value={s[key]} int unit={unit} max={3600} onChange={(x) => x && set(i, { [key]: x })} />
      <button className="icon-btn" aria-label={`移除第 ${i + 1} 行`} onClick={() => onChange(v.filter((_, j) => j !== i))}><Icon n="trash" s={18} /></button></>
      : <span>{e.kind === 'load' ? `${s.weight}kg × ` : ''}{s[key]}{unit}{s.rir !== undefined ? ` · 余${s.rir}` : ''}</span>}</div>)}
    {live && v.some((s) => s.rir !== undefined) && <small className="dim">末组余力 {v.filter((s) => s.rir !== undefined).at(-1)!.rir}</small>}</div>
}
