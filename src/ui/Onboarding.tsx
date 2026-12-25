import { useState } from 'react'
import { addDays, fullCn, today, weekday } from '../lib/date'
import { DEFAULT_START, planEnd } from '../domain/plan'
import { ACTIVITY } from '../domain/nutrition'
import type { Allergen, AppData, BodyArea, Profile } from '../domain/types'
import { completeOnboarding } from '../store/actions'
import { Chips, Num, run, Seg } from './kit'

export const AREAS: BodyArea[] = ['肩', '肘', '腕', '腰', '膝', '颈']
export const ALLERGENS: Allergen[] = ['奶', '蛋', '鱼', '甲壳类', '大豆', '麸质', '坚果', '花生', '芝麻']
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

export function InstallGuide() {
  return <div className="stack">
    <p>先装到主屏幕再开始记录。Safari 和主屏幕图标里的数据可能是分开的，装好后请只用主屏幕图标打开。</p>
    <ol className="steps"><li>在 <b>Safari</b> 里打开这个网页</li><li>点<b>分享</b>按钮（方框加向上箭头）</li><li>选<b>添加到主屏幕</b>，再点添加</li><li>回到主屏幕，点新图标打开</li></ol>
  </div>
}
export function ProfileForm({ p, set }: { p: Profile; set: (x: Partial<Profile>) => void }) {
  return <>
    <div className="field"><div><b>身高</b></div><Num label="身高" value={p.height} unit="cm" max={250} onChange={(v) => v && set({ height: v })} /></div>
    <div className="field"><div><b>体重</b></div><Num label="体重" value={p.weight} unit="kg" max={250} onChange={(v) => v && set({ weight: v })} /></div>
    <div className="field"><div><b>年龄</b></div><Num label="年龄" value={p.age} int unit="岁" max={100} onChange={(v) => v && set({ age: v })} /></div>
    <div className="field col"><div><b>有伤或不舒服的部位</b><small>没有就不选。相关动作会显示提醒和替代</small></div><Chips label="伤病部位" value={p.injuries} options={AREAS} onChange={(v) => set({ injuries: v })} /></div>
    <label className="field col"><div><b>其他伤病或医嘱</b></div><input value={p.injuryNote ?? ''} maxLength={200} placeholder="可不填" onChange={(e) => set({ injuryNote: e.target.value || undefined })} /></label>
  </>
}
export function DietForm({ p, set }: { p: Profile; set: (x: Partial<Profile>) => void }) {
  return <>
    <div className="field"><div><b>性别</b><small>仅用于估算热量</small></div><Seg label="性别" value={p.sex} options={[{ v: 'male', t: '男' }, { v: 'female', t: '女' }]} onChange={(v) => set({ sex: v })} /></div>
    <label className="field col"><div><b>活动量</b></div><select value={p.activity ?? ''} onChange={(e) => set({ activity: e.target.value ? Number(e.target.value) : undefined })}><option value="">不确定</option>{ACTIVITY.map((a) => <option key={a.v} value={a.v}>{a.name}：{a.desc}</option>)}</select></label>
    <div className="field col"><div><b>过敏</b><small>含有这些的餐会标出来</small></div><Chips label="过敏原" value={p.allergies} options={ALLERGENS} onChange={(v) => set({ allergies: v })} /></div>
    <label className="field col"><div><b>饮食偏好</b></div><input value={p.dietPref ?? ''} maxLength={100} placeholder="例如：不吃牛肉" onChange={(e) => set({ dietPref: e.target.value || undefined })} /></label>
    <label className="field"><div><b>每周食物预算</b></div><select value={p.budget ?? ''} onChange={(e) => set({ budget: e.target.value || undefined })}><option value="">不填</option>{['尽量省', '中等', '宽松'].map((x) => <option key={x}>{x}</option>)}</select></label>
    <label className="field"><div><b>做饭条件</b></div><select value={p.cooking ?? ''} onChange={(e) => set({ cooking: e.target.value || undefined })}><option value="">不填</option>{['完整厨房', '共用厨房', '只有微波炉', '基本不做饭'].map((x) => <option key={x}>{x}</option>)}</select></label>
  </>
}
export function Onboarding({ d }: { d: AppData }) {
  const t = today()
  const [step, setStep] = useState(isIos() && !isStandalone() ? 0 : 1)
  const [start, setStart] = useState(DEFAULT_START)
  const [p, setP] = useState<Profile>(d.profile)
  const [max, setMax] = useState<number | undefined>()
  const [inc, setInc] = useState<number | undefined>()
  const set = (x: Partial<Profile>) => setP({ ...p, ...x })
  const finish = (skipDiet: boolean) => {
    void navigator.storage?.persist?.().catch(() => false)
    const { sex, activity, allergies, dietPref, budget, cooking, ...base } = p
    void run(completeOnboarding(skipDiet ? base : { ...base, sex, activity, allergies, dietPref, budget, cooking }, { maxWeight: max, step: inc }, start))
  }
  const next = () => { setStep(step + 1); window.scrollTo(0, 0) }
  return (
    <div className="page onb">
      {step > 0 && <p className="dim">{step} / 3</p>}
      {step === 0 && <><h1>先添加到主屏幕</h1><InstallGuide /><button className="link" onClick={next}>先在浏览器里试用</button></>}
      {step === 1 && <><h1>哪天开始？</h1><div className="stack">
        <label className="field"><div><b>开始日期</b><small>{fullCn(start)}</small></div><input type="date" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
        <p className="dim">共 84 天，到 {fullCn(planEnd(start))} 结束。每天练什么跟着星期走：周一胸三头、周二背二头、周三核心有氧、周四胸肩背、周五腿、周六恢复、周日休息。</p>
        {start < t && <p className="note"><span>这个日期已经过去，之前的训练会显示为漏练，可以补录或放弃。</span></p>}
        {start !== t && <button className="btn" onClick={() => setStart(t)}>从今天开始</button>}
        {weekday(start) !== 1 && <button className="btn" onClick={() => setStart(addDays(start, (8 - weekday(start)) % 7))}>从下一个周一开始</button>}
        <p className="dim">以后可以在“我的”里改，已有记录会保留。</p></div>
        <button className="btn primary wide" onClick={next}>下一步</button></>}
      {step === 2 && <><h1>身体和哑铃</h1><p className="dim">都可以跳过，以后在“我的”里补。</p><div className="stack"><ProfileForm p={p} set={set} />
        <div className="field"><div><b>单只哑铃最重</b><small>不知道就留空</small></div><Num label="单只哑铃最大重量" value={max} onChange={setMax} unit="kg" max={200} /></div>
        <div className="field"><div><b>每次最少能加</b><small>单只的最小调节重量</small></div><Num label="最小调节步长" value={inc} onChange={setInc} unit="kg" max={20} /></div></div>
        <p className="note"><span>这个 App 不能代替医生。有心脏病、近期手术或持续疼痛，请先咨询医生再开始。</span></p>
        <div className="row2"><button className="btn" onClick={next}>跳过</button><button className="btn primary" onClick={next}>下一步</button></div></>}
      {step === 3 && <><h1>饮食</h1><p className="dim">都可以跳过。不会因此给你设热量目标。</p><div className="stack"><DietForm p={p} set={set} /></div>
        <div className="row2"><button className="btn" onClick={() => finish(true)}>跳过并开始</button><button className="btn primary" onClick={() => finish(false)}>开始</button></div></>}
    </div>
  )
}
