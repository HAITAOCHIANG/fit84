import { useMemo, useRef, useState, type ReactNode } from 'react'
import { EXERCISES } from '../data/exercises'
import { BREATH_DEFAULT } from '../data/exercises'
import { fullCn, today as now, toDateStr, type DateStr } from '../lib/date'
import { ACTIVITY, foodOf, maintenance } from '../domain/nutrition'
import { planEnd, rebuildForStart } from '../domain/plan'
import { avg7 } from '../domain/stats'
import type { AppData } from '../domain/types'
import { changeStart, canUndo, clearChat, currentRevision, deleteFood, reviseGoal, undoChange, updateGoal, updateProfile, updateSettings } from '../store/actions'
import { backupCounts, bodyCsv, dietCsv, exportJson, parseBackup, recoveryCsv, trainingCsv, type ParsedBackup } from '../store/backup'
import { clearAll, replace } from '../store/store'
import { buildContext } from '../coach/remote'
import { DietForm, InstallGuide, isStandalone, ProfileForm } from './Onboarding'
import { AddFood } from './Diet'
import { Confirm, Field, Icon, notify, Num, run, saveFile, Seg, Sheet, Toggle } from './kit'
import { Teach } from './Session'

export type MePage = 'home' | 'lib' | 'profile' | 'goal' | 'plan' | 'changes' | 'settings' | 'data' | 'coach' | 'foods' | 'about'
const Row = ({ t, s, on }: { t: string; s?: string; on: () => void }) => <button className="mrow" onClick={on}><span>{t}{s && <small>{s}</small>}</span><Icon n="next" s={18} /></button>

export function Me({ d, today, page, setPage, onTimer }: { d: AppData; today: DateStr; page: MePage; setPage: (p: MePage) => void; onTimer: () => void }) {
  if (page === 'home') return (
    <div className="page"><header className="top"><h1>我的</h1></header>
      <section className="card list"><Row t="动作库" s={`${EXERCISES.length - 1} 个动作的教学和替代`} on={() => setPage('lib')} /><Row t="计时器" on={onTimer} /><Row t="我的食物" s="自建和按包装修改过的" on={() => setPage('foods')} /></section>
      <section className="card list"><Row t="身体与饮食资料" on={() => setPage('profile')} /><Row t="营养参考" s={d.goal.kcal ? `${d.goal.kcal} kcal（你确认的估算）` : '未设热量目标'} on={() => setPage('goal')} /><Row t="计划修订" s={`${fullCn(d.settings.startDate)} 开始`} on={() => setPage('plan')} /><Row t="计划调整记录" s="查看或撤销改期" on={() => setPage('changes')} /></section>
      <section className="card list"><Row t="训练与显示" s="哑铃、休息时间、提示音、外观" on={() => setPage('settings')} /><Row t="备份与数据" s={d.settings.lastBackupAt ? `上次备份 ${toDateStr(new Date(d.settings.lastBackupAt))}` : '还没有备份'} on={() => setPage('data')} /><Row t="教练设置" s={d.settings.coachMode === 'remote' ? 'AI 模式' : '规则助手'} on={() => setPage('coach')} /><Row t="关于与健康提示" on={() => setPage('about')} /></section>
    </div>)
  const T: Record<Exclude<MePage, 'home'>, [string, ReactNode]> = {
    lib: ['动作库', <Library />], profile: ['身体与饮食资料', <ProfilePage d={d} />], goal: ['营养参考', <Goal d={d} today={today} />], plan: ['计划修订', <Plan d={d} />], changes: ['计划调整记录', <Changes d={d} />],
    settings: ['训练与显示', <SettingsPage d={d} />], data: ['备份与数据', <DataPage d={d} />], coach: ['教练设置', <CoachPage d={d} today={today} />], foods: ['我的食物', <Foods d={d} />], about: ['关于与健康提示', <About />],
  }
  return <div className="page"><header className="top sub"><button className="icon-btn" aria-label="返回" onClick={() => setPage('home')}><Icon n="back" /></button><h1>{T[page][0]}</h1></header>{T[page][1]}</div>
}
function Library() {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const k = q.trim().toLowerCase()
  const list = EXERCISES.filter((e) => e.id !== 'easy-walk' && (!k || [e.name, ...e.aliases, ...e.muscles].some((x) => x.toLowerCase().includes(k))))
  return <><input type="search" placeholder="搜索动作或部位，例如 背" aria-label="搜索动作" value={q} onChange={(e) => setQ(e.target.value)} />
    <section className="card">{list.map((e) => <section key={e.id} className={`ex${open === e.id ? ' open' : ''}`}><button className="ex-h" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}><span className="ex-n"><b>{e.name}</b><small>{e.muscles.join('、') || '有氧与放松'}{e.unilateral ? ' · 左右分别做' : ''}</small></span><Icon n="down" s={18} /></button>{open === e.id && <div className="ex-b"><Teach id={e.id} /></div>}</section>)}
      {!list.length && <p className="pad dim">没有找到这个动作。</p>}</section></>
}
const ProfilePage = ({ d }: { d: AppData }) => <><section className="card pad stack"><h2>身体</h2><ProfileForm p={d.profile} set={(x) => void run(updateProfile(x))} /></section><section className="card pad stack"><h2>饮食</h2><DietForm p={d.profile} set={(x) => void run(updateProfile(x))} /></section></>

function Goal({ d, today }: { d: AppData; today: DateStr }) {
  const g = d.goal, p = d.profile
  const w7 = avg7(d, today)
  const weight = w7 ? Math.round(w7.avg * 10) / 10 : p.weight
  const [def, setDef] = useState(0)
  const m = p.sex && p.activity ? maintenance({ sex: p.sex, activity: p.activity, weight, height: p.height, age: p.age }) : null
  const act = ACTIVITY.find((a) => a.v === p.activity)
  const set = (x: Partial<typeof g>) => void run(updateGoal({ ...g, ...x }))
  return <>
    <section className="card pad stack"><h2>营养素参考范围</h2>
      <Field label="蛋白质"><span className="join"><Num label="蛋白质下限" value={g.proteinMin} int max={300} onChange={(v) => v && set({ proteinMin: v })} /><Num label="蛋白质上限" value={g.proteinMax} int unit="g" max={400} onChange={(v) => v && set({ proteinMax: v })} /></span></Field>
      <Field label="脂肪"><span className="join"><Num label="脂肪下限" value={g.fatMin} int max={300} onChange={(v) => v && set({ fatMin: v })} /><Num label="脂肪上限" value={g.fatMax} int unit="g" max={300} onChange={(v) => v && set({ fatMax: v })} /></span></Field>
      <p className="dim">其余热量由碳水补充。这是范围，不是考核。</p></section>
    <section className="card pad stack"><h2>热量估算（可选）</h2>
      {g.kcal ? <p>你确认的参考是 <b>{g.kcal} kcal/天</b>。<small className="dim">{g.basisNote}</small></p> : <p className="dim">没有设热量目标，也可以一直不设。</p>}
      {m === null ? <p className="note"><span>先在“身体与饮食资料”里填性别和活动量，才能估算。</span></p> : <>
        <p>估算维持热量约 <b>{m} kcal/天</b></p><p className="dim">Mifflin-St Jeor 公式：{weight}kg{w7 ? `（近 7 天均值，${w7.n} 次）` : ''}、{p.height}cm、{p.age} 岁，活动系数 {p.activity}（{act?.name}）。个体误差可达一两百 kcal 以上。</p>
        <Field label="缺口" hint="建议先吃接近维持的热量 2–3 周"><Seg label="热量缺口" value={def} options={[{ v: 0, t: '不减' }, { v: 200, t: '200' }, { v: 300, t: '300' }]} onChange={setDef} /></Field>
        <button className="btn primary" onClick={() => void run(updateGoal({ ...g, kcal: m - def, maintenance: m, deficit: def, basisNote: `维持约 ${m}${def ? `，减 ${def}` : ''}；${weight}kg × 活动系数 ${p.activity}`, confirmedAt: Date.now() }), '已设为参考')}>用 {m - def} kcal 作参考</button></>}
      {g.kcal && <button className="btn" onClick={() => void run(updateGoal({ id: 'goal', proteinMin: g.proteinMin, proteinMax: g.proteinMax, fatMin: g.fatMin, fatMax: g.fatMax }), '已移除热量参考')}>移除热量参考</button>}
      <p className="dim">App 不会自动降低这个数，也不会因为漏练少给、或因为运动多扣。</p></section></>
}
function Plan({ d }: { d: AppData }) {
  const [start, setStart] = useState(d.settings.startDate)
  const cur = currentRevision(d)
  const [goal, setGoal] = useState(cur?.longTermGoal ?? '')
  const [why, setWhy] = useState('')
  const [ask, setAsk] = useState<'start' | 'goal' | null>(null)
  const r = useMemo(() => rebuildForStart(Object.values(d.sessions), Object.values(d.setLogs), start), [d.sessions, d.setLogs, start])
  return <>
    <section className="card pad stack"><h2>开始日期</h2><label className="field"><div><b>第 1 天</b><small>{fullCn(start)} 至 {fullCn(planEnd(start))}</small></div><input type="date" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
      <button className="btn" disabled={start === d.settings.startDate} onClick={() => setAsk('start')}>查看影响</button></section>
    <section className="card pad stack"><h2>长期目标</h2><textarea aria-label="长期目标" rows={3} maxLength={200} value={goal} onChange={(e) => setGoal(e.target.value)} /><input aria-label="修改原因" placeholder="为什么要改（可不填）" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} /><button className="btn" disabled={!goal.trim() || goal === cur?.longTermGoal} onClick={() => setAsk('goal')}>查看影响</button></section>
    <section className="card pad stack"><h2>修订历史</h2>{Object.values(d.revisions).sort((a, b) => b.version - a.version).map((v) => <div key={v.id} className="hist"><b>第 {v.version} 版 · {toDateStr(new Date(v.at))}</b><small>{v.reason || '修改长期目标'}</small><small>{fullCn(v.startDate)} 开始；{v.longTermGoal}</small></div>)}</section>
    {ask === 'start' && <Confirm title="修改开始日期" ok="确认修改" onClose={() => setAsk(null)} onOk={() => { setAsk(null); void run(changeStart(start), '已更新，记录都保留了') }}>
      <p>{fullCn(d.settings.startDate)} → <b>{fullCn(start)}</b></p><ul className="plain"><li>没练过的训练按新日期重排</li><li>{r.kept.length + r.outOfPlan.length} 次有记录的训练保留{r.outOfPlan.length ? `，其中 ${r.outOfPlan.length} 次在新计划之外，仍可在日历查看` : ''}</li>{r.resetAdjustments > 0 && <li>{r.resetAdjustments} 次还没执行的改期会取消</li>}<li>饮食、饮水、睡眠和身体数据不受影响</li><li>旧版本会存进修订历史</li></ul></Confirm>}
    {ask === 'goal' && <Confirm title="修改长期目标" ok="确认修改" onClose={() => setAsk(null)} onOk={() => { setAsk(null); void run(reviseGoal(goal.trim(), why.trim()), '已保存新目标') }}><p>改为：<b>{goal}</b></p><p className="dim">这会更新目标说明和教练的参考方向。84 天训练表的动作、组数和食谱不会自动改变；如需调整单次训练，请用“调整”。旧目标会留在历史里。</p></Confirm>}
  </>
}
function Changes({ d }: { d: AppData }) {
  const list = Object.values(d.changes).sort((a, b) => b.at - a.at)
  if (!list.length) return <section className="card pad"><p className="dim">还没有调整过计划。</p></section>
  return <section className="card pad stack">{list.map((c) => <div key={c.id} className="hist"><b>{c.title}</b><small>{toDateStr(new Date(c.at))} · {c.reason} · {c.source === 'chat' ? '来自聊天' : '手动'} · 影响 {c.patches.length} 项</small>
    {c.undoneAt ? <small>已撤销</small> : canUndo(d, c) ? <button className="btn small" onClick={() => void run(undoChange(c.id), '已撤销')}>撤销</button> : <small>相关训练已执行或又有新调整，不能撤销</small>}</div>)}</section>
}
function SettingsPage({ d }: { d: AppData }) {
  const s = d.settings
  const u = (p: Partial<typeof s>) => void run(updateSettings(p))
  return <>
    <section className="card pad stack"><h2>哑铃</h2><Field label="单只最大重量" hint="加重建议不会超过它"><Num label="单只最大重量" value={s.maxWeight} unit="kg" placeholder="未知" max={200} onChange={(v) => u({ maxWeight: v })} /></Field><Field label="最小调节步长"><Num label="最小调节步长" value={s.step} unit="kg" placeholder="未知" max={20} onChange={(v) => u({ step: v || undefined })} /></Field></section>
    <section className="card pad stack"><h2>组间休息</h2><Field label="复合动作" hint="卧推、划船、深蹲等"><Num label="复合动作休息" value={s.restCompound} int unit="秒" max={600} onChange={(v) => v && u({ restCompound: v })} /></Field><Field label="其他动作"><Num label="其他动作休息" value={s.restIsolation} int unit="秒" max={600} onChange={(v) => v && u({ restIsolation: v })} /></Field>
      <Toggle on={s.autoRest} onChange={(v) => u({ autoRest: v })} label="做完一组自动计时" /><Toggle on={s.sound} onChange={(v) => u({ sound: v })} label="结束提示音" hint="只在 App 打开时响" /></section>
    <section className="card pad stack"><h2>饮水参考</h2><Field label="每天"><span className="join"><Num label="饮水下限" value={s.waterMin} int max={10000} onChange={(v) => v && u({ waterMin: v })} /><Num label="饮水上限" value={s.waterMax} int unit="ml" max={10000} onChange={(v) => v && u({ waterMax: v })} /></span></Field></section>
    <section className="card pad stack"><h2>外观</h2><Seg label="外观" value={s.theme} options={[{ v: 'dark', t: '深色' }, { v: 'light', t: '浅色' }, { v: 'system', t: '跟随系统' }]} onChange={(v) => u({ theme: v })} /></section></>
}
function DataPage({ d }: { d: AppData }) {
  const file = useRef<HTMLInputElement>(null)
  const [b, setB] = useState<ParsedBackup | null>(null)
  const [clr, setClr] = useState(0)
  const [word, setWord] = useState('')
  const exp = async () => { if (await saveFile(`练习册84-备份-${now()}.json`, exportJson(d), 'application/json')) await run(updateSettings({ lastBackupAt: Date.now() }), '已导出，请确认文件存好了') }
  const csv = (n: string, t: string) => void saveFile(`练习册84-${n}-${now()}.csv`, t, 'text/csv')
  const read = async (f?: File) => { if (!f) return; try { if (f.size > 50e6) throw new Error('文件太大，不像是本 App 的备份'); setB(parseBackup(await f.text())) } catch (e) { notify((e as Error).message, true) } finally { if (file.current) file.current.value = '' } }
  const a = backupCounts(d), n = b && backupCounts(b.data)
  return <>
    <section className="card pad stack"><h2>备份</h2><p className="dim">所有记录只存在这台设备的浏览器里，不会自动同步。清除 Safari 数据、删除主屏幕图标或换手机都可能丢失，请定期备份到“文件”或 iCloud。</p>
      <button className="btn primary" onClick={() => void exp()}>导出完整备份（JSON）</button><button className="btn" onClick={() => file.current?.click()}>从备份恢复</button>
      <input ref={file} type="file" accept=".json,application/json" hidden data-testid="restore" onChange={(e) => void read(e.target.files?.[0])} /></section>
    <section className="card pad stack"><h2>导出表格（CSV）</h2><div className="row2"><button className="btn" onClick={() => csv('训练', trainingCsv(d))}>训练</button><button className="btn" onClick={() => csv('饮食', dietCsv(d))}>饮食</button></div><div className="row2"><button className="btn" onClick={() => csv('恢复', recoveryCsv(d))}>饮水和睡眠</button><button className="btn" onClick={() => csv('身体', bodyCsv(d))}>身体数据</button></div></section>
    <section className="card pad stack"><h2>清除数据</h2><button className="btn danger" onClick={() => { setWord(''); setClr(1) }}>清除全部数据</button></section>
    {b && n && <Confirm title="用备份覆盖？" ok="覆盖并恢复" danger onClose={() => setB(null)} onOk={() => { const x = b.data; setB(null); void run(replace(x), '已恢复') }}>
      <p>现在的数据会被<b>全部替换</b>，不能撤销。</p><table className="tbl"><thead><tr><th /><th>现在</th><th>备份</th></tr></thead><tbody>{([['训练组数', 'sets'], ['餐次', 'meals'], ['身体测量', 'body'], ['饮水和睡眠', 'recovery']] as const).map(([t, k]) => <tr key={k}><td>{t}</td><td>{a[k]}</td><td>{n[k]}</td></tr>)}</tbody></table>{b.exportedAt && <p className="dim">备份时间 {toDateStr(new Date(b.exportedAt))}</p>}<p className="dim">AI 代理的访问口令不在备份里，需要重新填。</p></Confirm>}
    {clr === 1 && <Confirm title="清除全部数据？" ok="继续" danger onClose={() => setClr(0)} onOk={() => setClr(2)}><p>训练 {a.sets} 组、餐次 {a.meals}、身体测量 {a.body}、饮水和睡眠 {a.recovery} 条，以及全部设置和聊天都会删除。</p><p>建议先导出备份。</p></Confirm>}
    {clr === 2 && <Sheet title="最后确认" onClose={() => setClr(0)} footer={<button className="btn danger wide" disabled={word.trim() !== '清除'} onClick={() => { setClr(0); void run(clearAll().then(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('fit84-')) localStorage.removeItem(k) }), '已清除') }}>永久清除</button>}><div className="stack"><p>输入“清除”两个字。删除后无法恢复。</p><input aria-label="输入清除以确认" value={word} onChange={(e) => setWord(e.target.value)} /></div></Sheet>}
  </>
}
function CoachPage({ d, today }: { d: AppData; today: DateStr }) {
  const s = d.settings
  const [url, setUrl] = useState(s.proxyUrl ?? ''), [tok, setTok] = useState(s.proxyToken ?? '')
  const [ask, setAsk] = useState(false), [del, setDel] = useState(false), [see, setSee] = useState(false)
  const valid = /^https:\/\/[^\s]+$/.test(url.trim())
  const n = Object.keys(d.chat).length
  const exp = () => void saveFile(`练习册84-聊天-${now()}.txt`, Object.values(d.chat).sort((a, b) => a.at - b.at).map((m) => `[${new Date(m.at).toLocaleString('zh-CN')}] ${m.role === 'user' ? '我' : m.mode === 'remote' ? 'AI' : '助手'}\n${m.text}`).join('\n\n'), 'text/plain')
  return <>
    <section className="card pad stack"><h2>模式</h2><p>{s.coachMode === 'remote' ? '正在使用你配置的 AI 服务。断网或出错时会自动改用规则助手，并告诉你。' : '正在使用规则助手：离线可用，不联网，不收费，不是 AI。'}</p>{s.coachMode === 'remote' && <button className="btn" onClick={() => void run(updateSettings({ coachMode: 'rules', consentAt: undefined }), '已关闭 AI')}>关闭 AI，只用规则助手</button>}</section>
    <section className="card pad stack"><h2>接入 AI（可选）</h2><p className="dim">需要你自己部署项目里的代理服务，并在服务端填 API 密钥。不要把 API 密钥填在这里。步骤见项目的 README。</p>
      <label className="field col"><div><b>代理地址</b></div><input type="url" value={url} placeholder="https://…workers.dev" onChange={(e) => setUrl(e.target.value)} autoCapitalize="off" /></label>
      <label className="field col"><div><b>访问口令</b><small>部署时自己定的，用来防止别人用你的代理；会存在本机，不会写进备份</small></div><input type="password" value={tok} autoComplete="off" onChange={(e) => setTok(e.target.value)} /></label>
      <button className="btn" disabled={!valid || !tok.trim()} onClick={() => setAsk(true)}>启用 AI</button></section>
    <section className="card pad stack"><h2>聊天记录</h2><p className="dim">{n} 条，只存在本机。</p><div className="row2"><button className="btn" disabled={!n} onClick={exp}>导出</button><button className="btn danger" disabled={!n} onClick={() => setDel(true)}>删除</button></div></section>
    {ask && <Confirm title="发送数据给 AI？" ok="同意并启用" onClose={() => setAsk(false)} onOk={() => { setAsk(false); void run(updateSettings({ coachMode: 'remote', proxyUrl: url.trim(), proxyToken: tok.trim(), consentAt: Date.now() }), '已启用 AI') }}>
      <p>每次提问时，会经你的代理（{url.replace(/^https:\/\//, '').split('/')[0]}）发送给 <b>Anthropic（Claude）</b>：</p><ul className="plain"><li>你的问题和最近 8 条聊天</li><li>今天和未来 7 天的训练安排、漏练</li><li>近 14 天的训练组数和重量</li><li>今天的饮食合计、睡眠和疲劳</li><li>长期目标、伤病和近期疼痛部位、过敏、饮食偏好、哑铃重量</li></ul><p>不发送身高体重、备注、照片或账号信息。每次提问按用量从你的 API 账户扣费。随时可以关闭。</p>
      <button className="link" onClick={() => setSee(!see)}>{see ? '收起' : '查看将发送的内容'}</button>{see && <pre className="ctx">{buildContext(d, today)}</pre>}</Confirm>}
    {del && <Confirm title="删除聊天记录？" ok="删除" danger onClose={() => setDel(false)} onOk={() => { setDel(false); void run(clearChat(), '已删除') }}><p>{n} 条聊天和未确认的预览会删除。已经写入的训练、饮食和改期历史不受影响。</p></Confirm>}
  </>
}
function Foods({ d }: { d: AppData }) {
  const [add, setAdd] = useState(false)
  const list = Object.values(d.foods)
  return <><section className="card pad stack">{!list.length && <p className="dim">还没有。预置食物是通用估算，可以按包装修改。</p>}
    {list.map((f) => { const seed = foodOf({ foods: {} }, f.id); return <div key={f.id} className="eat"><span><b>{f.name}</b><small>{f.kcal ?? '未知'} kcal · 蛋白 {f.protein ?? '未知'}g / {f.basis}{f.unit}</small></span><button className="btn small" onClick={() => void run(deleteFood(f.id), seed ? '已恢复预置值' : '已删除')}>{seed ? '恢复预置' : '删除'}</button></div> })}
    <button className="btn" onClick={() => setAdd(true)}>浏览、修改或新建</button><p className="dim">删除或修改都不影响已经记录过的餐。</p></section>
    {add && <AddFood d={d} title="食物库" planOnly onClose={() => setAdd(false)} onAdd={() => Promise.resolve(true)} />}</>
}
function About() {
  return <>
    <section className="card pad stack"><h2>怎么练</h2><ul className="plain"><li>第 1 周可以少做一组；第 2–3 周逐步做到次数范围</li><li>第 4、8 周疲劳明显时，组数减约 1/3；第 12 周回顾表现</li><li>同一重量连续两次全部做满、末组还剩 ≥2 次余力、不疼，才加最小一档</li><li>{BREATH_DEFAULT}</li><li>复合动作休息 90–120 秒或更久，其他 60–90 秒</li></ul></section>
    <section className="card pad stack"><h2>健康提示</h2><ul className="plain"><li>尖锐疼痛立即停止。胸痛、晕厥、呼吸困难请马上就医</li><li>蛋白质参考 120–150g/天，睡眠 7–9 小时，快走逐步累计到每周 150 分钟</li><li>先吃接近维持的热量，不强制减重</li><li>不能只减某个部位的脂肪，也不保证腰围或肌肉的变化幅度</li><li>食物营养是通用估算，不是品牌标签</li></ul></section>
    {!isStandalone() && <section className="card pad stack"><h2>安装到 iPhone</h2><InstallGuide /></section>}
    <section className="card pad"><p className="dim">练习册84 · 版本 1.0.0 · 数据只存在本机</p></section></>
}
