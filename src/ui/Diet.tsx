import { useMemo, useState } from 'react'
import { ALL_TEMPLATES, SLOT_NAME, SLOTS } from '../data/meals'
import { addDays, fullCn, mondayOf, range, weekCn, type DateStr } from '../lib/date'
import { allergensIn, allFoods, dayItems, foodOf, mealId, planFor, planTotals, shoppingList, showTotal, toEaten, totals, valueOf } from '../domain/nutrition'
import type { AppData, EatenItem, Food, MealTemplate, PlanItem, Slot } from '../domain/types'
import { addEaten, adoptPlan, copyPrevious, deleteFavorite, previousMeal, resetMealPlan, saveFavorite, saveFood, saveMealPlan, setEatenItems, updateSettings } from '../store/actions'
import { uid } from '../store/store'
import { Icon, notify, Num, run, Sheet, Toggle } from './kit'
import { SleepCard, WaterCard } from './Recovery'

const r0 = (n: number | null) => (n === null ? '未知' : `${Math.round(n)}`)

export function Diet({ d, today, date, setDate, onCoach, onGoal }: { d: AppData; today: DateStr; date: DateStr; setDate: (d: DateStr) => void; onCoach: () => void; onGoal: () => void }) {
  const [shop, setShop] = useState(false)
  const t = useMemo(() => totals(dayItems(d, date)), [d, date])
  const g = d.goal
  const future = date > today
  return (
    <div className="page">
      <header className="top"><h1>饮食</h1><div className="row-in"><button className="btn small" onClick={() => setShop(true)}>购物清单</button><button className="btn small" onClick={onCoach}><Icon n="chat" s={18} />教练</button></div></header>
      <div className="daynav"><button className="icon-btn" aria-label="前一天" onClick={() => setDate(addDays(date, -1))}><Icon n="back" /></button>
        <label><b>{date === today ? '今天' : fullCn(date)}</b><input type="date" aria-label="选择日期" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <button className="icon-btn" aria-label="后一天" onClick={() => setDate(addDays(date, 1))}><Icon n="next" /></button></div>
      <section className="card">
        <div className="macro">
          <div className="big"><b data-testid="kcal">{t.kcal.count ? showTotal(t.kcal) : 0}</b><span>kcal 已吃{g.kcal ? ` / 参考 ${g.kcal}` : ''}</span></div>
          <div><b>{t.kcal.count ? showTotal(t.protein) : 0}g</b><span>蛋白质<br />{g.proteinMin}–{g.proteinMax}</span></div>
          <div><b>{t.kcal.count ? showTotal(t.carb) : 0}g</b><span>碳水</span></div>
          <div><b>{t.kcal.count ? showTotal(t.fat) : 0}g</b><span>脂肪<br />{g.fatMin}–{g.fatMax}</span></div>
        </div>
        <p className="pad dim">{t.kcal.unknown ? `有 ${t.kcal.unknown} 项热量未知，≥ 表示实际会更高。` : '营养值是通用估算，可按包装修改。'}{!g.kcal && <button className="link" onClick={onGoal}>估算维持热量</button>}</p>
      </section>
      {SLOTS.map((s) => <Meal key={`${date}${s}`} d={d} date={date} slot={s} future={future} />)}
      {!future && <><WaterCard d={d} date={date} /><SleepCard d={d} date={date} /></>}
      {shop && <Shop d={d} date={date} onClose={() => setShop(false)} />}
    </div>
  )
}

function Meal({ d, date, slot, future }: { d: AppData; date: DateStr; slot: Slot; future: boolean }) {
  const log = d.mealLogs[mealId(date, slot)]
  const plan = planFor(d, date, slot)
  const changed = !!d.mealPlans[mealId(date, slot)]
  const pt = planTotals(d, plan.items)
  const al = allergensIn(d, plan.items, d.profile.allergies)
  const prev = previousMeal(d, date, slot)
  const [open, setOpen] = useState(false)
  const [sheet, setSheet] = useState<'confirm' | 'edit' | 'add' | null>(null)
  const items = log?.items ?? []
  const it = totals(items)
  const saveFav = () => void run(saveFavorite({ name: items.map((i) => i.name).join('、').slice(0, 24), slot, method: '', swaps: '', items: items.filter((i) => i.foodId && i.amount !== null).map((i) => ({ foodId: i.foodId!, amount: i.amount! })) }), '已收藏')
  return (
    <section className="card">
      <div className="card-h"><h2>{SLOT_NAME[slot]}{slot === 'snack' && <em>可选</em>}</h2>{items.length > 0 && <span className="dim"><b className="ink">{showTotal(it.kcal)}</b> kcal · 蛋白 {showTotal(it.protein)}g</span>}</div>
      {items.length > 0 && <div className="eaten">{items.map((i) => <Eaten key={i.id} i={i} onAmount={(a) => void run(setEatenItems(date, slot, (x) => x.map((y) => (y.id === i.id ? { ...y, amount: a ?? null } : y))))} onDel={() => void run(setEatenItems(date, slot, (x) => x.filter((y) => y.id !== i.id)), '已删除')} />)}</div>}
      {!log?.adoptedPlan && <div className="plan">
        <button className="plan-h" aria-expanded={open} onClick={() => setOpen(!open)}><span><small>计划{changed ? '（已改）' : ''}</small><b>{plan.name}</b><small>约 {Math.round(pt.kcal.sum)} kcal · 蛋白 {Math.round(pt.protein.sum)}g{pt.kcal.unknown ? ' · 部分未知' : ''}</small></span><Icon n="down" s={18} /></button>
        {al.length > 0 && <div className="note warn pad-m"><Icon n="alert" s={18} /><p>含你登记的过敏原：{al.join('、')}。请先替换。</p></div>}
        {open && <div className="recipe">
          <ul>{plan.items.map((p, k) => { const f = foodOf(d, p.foodId); return <li key={k}><span>{f?.name ?? '未知食物'}{f && !['即食', '液体', '—'].includes(f.state) && <em>{f.state === '干' ? '干重' : `${f.state}重`}</em>}</span><b>{p.amount}{f?.unit ?? 'g'}</b></li> })}</ul>
          {plan.method && <p><b>做法</b>{plan.method}</p>}{plan.swaps && <p><b>可替换</b>{plan.swaps}</p>}
          <p className="dim">烹调油、酱料和饮料请另外添加。</p></div>}
        <div className="acts">{!future && <button className="btn primary small" onClick={() => setSheet('confirm')}>按计划吃了</button>}<button className="btn small" onClick={() => setSheet('edit')}>换一餐</button></div>
      </div>}
      {!future && <div className="acts foot"><button className="link" onClick={() => setSheet('add')}><Icon n="plus" s={16} />添加食物</button>
        {prev && !items.length && <button className="link" onClick={() => void run(copyPrevious(date, slot), '已复制')}>复制{prev.date === addDays(date, -1) ? '昨天' : weekCn(prev.date)}这一餐</button>}
        {items.some((i) => i.foodId && i.amount !== null) && <button className="link" onClick={saveFav}><Icon n="star" s={16} />收藏</button>}</div>}
      {sheet === 'confirm' && <ConfirmMeal d={d} date={date} slot={slot} items={plan.items} onClose={() => setSheet(null)} />}
      {sheet === 'edit' && <EditPlan d={d} date={date} slot={slot} onClose={() => setSheet(null)} />}
      {sheet === 'add' && <AddFood d={d} title={`添加到${SLOT_NAME[slot]}`} onClose={() => setSheet(null)} onAdd={(e) => run(addEaten(date, slot, [e]), '已添加')} />}
    </section>
  )
}
function Eaten({ i, onAmount, onDel }: { i: EatenItem; onAmount: (a: number | undefined) => void; onDel: () => void }) {
  return <div className="eat"><span><b>{i.name}</b><small>{i.kcalRange ? `${i.kcalRange[0]}–${i.kcalRange[1]} kcal 估算 · ` : ''}{r0(valueOf(i, 'kcal'))} kcal · 蛋白 {r0(valueOf(i, 'protein'))}{valueOf(i, 'protein') !== null && 'g'}</small></span>
    <Num label={`${i.name}份量`} value={i.amount ?? undefined} onChange={onAmount} unit={i.unit} placeholder="未知" max={5000} /><button className="icon-btn" aria-label={`删除${i.name}`} onClick={onDel}><Icon n="trash" s={18} /></button></div>
}

function ItemsEditor({ d, items, onChange }: { d: AppData; items: PlanItem[]; onChange: (i: PlanItem[]) => void }) {
  const [add, setAdd] = useState(false)
  return <div className="stack tight">
    {items.map((p, k) => { const f = foodOf(d, p.foodId); return <div key={k} className="eat"><span><b>{f?.name ?? '未知食物'}</b><small>{f ? `${r0(f.kcal === null ? null : (f.kcal * p.amount) / f.basis)} kcal · ${f.state}` : ''}</small></span>
      <Num label={`${f?.name}份量`} value={p.amount} unit={f?.unit ?? 'g'} max={5000} onChange={(a) => onChange(items.map((x, j) => (j === k ? { ...x, amount: a ?? 0 } : x)))} />
      <button className="icon-btn" aria-label={`移除${f?.name}`} onClick={() => onChange(items.filter((_, j) => j !== k))}><Icon n="trash" s={18} /></button></div> })}
    <button className="btn" onClick={() => setAdd(true)}><Icon n="plus" s={18} />加一样食物</button>
    {add && <AddFood d={d} title="添加食物" planOnly onClose={() => setAdd(false)} onAdd={(e) => { if (e.foodId) onChange([...items, { foodId: e.foodId, amount: e.amount ?? 0 }]); return Promise.resolve(true) }} />}
  </div>
}
function ConfirmMeal({ d, date, slot, items: init, onClose }: { d: AppData; date: DateStr; slot: Slot; items: PlanItem[]; onClose: () => void }) {
  const [items, set] = useState(init)
  const t = planTotals(d, items)
  return <Sheet title={`${SLOT_NAME[slot]}吃了这些？`} onClose={onClose} footer={<button className="btn primary wide" disabled={!items.length} onClick={() => void run(adoptPlan(date, slot, items.filter((i) => i.amount > 0)), '已计入').then((ok) => { if (ok) onClose() })}>确认计入 · {Math.round(t.kcal.sum)} kcal</button>}>
    <p className="dim">按实际吃的改份量，没吃的删掉。</p><ItemsEditor d={d} items={items} onChange={set} /></Sheet>
}
function EditPlan({ d, date, slot, onClose }: { d: AppData; date: DateStr; slot: Slot; onClose: () => void }) {
  const cur = planFor(d, date, slot)
  const [items, set] = useState(cur.items)
  const [meta, setMeta] = useState<Pick<MealTemplate, 'name' | 'method' | 'swaps'>>(cur)
  const [pick, setPick] = useState(false)
  const favs = Object.values(d.favorites)
  const seen = new Set<string>()
  const tpl = ALL_TEMPLATES.filter((t) => (t.slot === slot || (slot !== 'breakfast' && slot !== 'snack' && (t.slot === 'lunch' || t.slot === 'dinner'))) && !seen.has(t.name) && seen.add(t.name))
  const use = (t: MealTemplate) => { set(t.items); setMeta({ name: t.name, method: t.method, swaps: t.swaps }); setPick(false) }
  return <Sheet title={`${weekCn(date)}${SLOT_NAME[slot]}计划`} onClose={onClose} footer={<div className="row2">
    <button className="btn" onClick={() => void run(resetMealPlan(mealId(date, slot)), '已恢复默认').then(onClose)}>恢复默认</button>
    <button className="btn primary" disabled={!items.length} onClick={() => void run(saveMealPlan({ ...meta, id: mealId(date, slot), date, slot, items }), '已更新计划').then((ok) => { if (ok) onClose() })}>保存计划</button></div>}>
    <div className="stack">
      <button className="btn left" aria-expanded={pick} onClick={() => setPick(!pick)}><span>从食谱或收藏里选</span><Icon n="down" s={18} /></button>
      {pick && <div className="stack tight">{favs.map((t) => <div key={t.id} className="row-in"><button className="btn left grow" onClick={() => use(t)}><span><Icon n="star" s={16} /> {t.name}</span></button><button className="icon-btn" aria-label={`删除收藏${t.name}`} onClick={() => void run(deleteFavorite(t.id))}><Icon n="trash" s={18} /></button></div>)}
        {tpl.map((t) => <button key={t.id} className="btn left" onClick={() => use(t)}><span>{t.name}<small>约 {Math.round(planTotals(d, t.items).kcal.sum)} kcal · 蛋白 {Math.round(planTotals(d, t.items).protein.sum)}g{allergensIn(d, t.items, d.profile.allergies).map((a) => ` · 含${a}`)}</small></span></button>)}</div>}
      <label className="field"><div><b>名称</b></div><input value={meta.name} maxLength={30} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></label>
      <ItemsEditor d={d} items={items} onChange={(x) => { set(x) }} />
      <p className="dim">这里只改计划。实际吃了什么，要在饮食页确认后才计入。</p>
    </div></Sheet>
}

export function AddFood({ d, title, onAdd, onClose, planOnly }: { d: AppData; title: string; onAdd: (e: EatenItem) => Promise<boolean>; onClose: () => void; planOnly?: boolean }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<Food | null>(null)
  const [amt, setAmt] = useState<number | undefined>()
  const [mode, setMode] = useState<'list' | 'manual' | 'edit'>('list')
  const list = useMemo(() => { const k = q.trim().toLowerCase(); return allFoods(d).filter((f) => !k || f.name.toLowerCase().includes(k) || f.aliases?.some((a) => a.toLowerCase().includes(k)) || f.group.includes(k)) }, [d, q])
  const choose = (f: Food) => { setSel(f); setAmt(f.serving?.amount ?? 100) }
  const add = (e: EatenItem) => void onAdd(e).then((ok) => { if (ok) onClose() })
  if (mode === 'manual') return <Manual onClose={() => setMode('list')} onAdd={add} />
  if (mode === 'edit') return <FoodEdit food={sel} onClose={() => setMode('list')} onSaved={(f) => { choose(f); setMode('list') }} />
  return <Sheet title={title} onClose={onClose} full footer={sel ? <div className="stack tight">
    <div className="eat"><span><b>{sel.name}</b><small>{amt && sel.kcal !== null ? `${Math.round((sel.kcal * amt) / sel.basis)} kcal · 蛋白 ${sel.protein === null ? '未知' : `${Math.round((sel.protein * amt) / sel.basis)}g`}` : '热量未知'}</small></span><Num label="份量" value={amt} onChange={setAmt} unit={sel.unit} max={5000} /></div>
    <div className="row2"><button className="btn" onClick={() => setMode('edit')}>按包装修改</button><button className="btn primary" disabled={!amt} onClick={() => amt && add(toEaten(d, { foodId: sel.id, amount: amt }, uid('e')))}>添加</button></div></div> : undefined}>
    <div className="stack tight">
      <input type="search" placeholder="搜索食物" aria-label="搜索食物" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row2">{!planOnly && <button className="btn small" onClick={() => setMode('manual')}>外卖或估算</button>}<button className="btn small" onClick={() => { setSel(null); setMode('edit') }}>新建食物</button></div>
      {list.map((f) => <button key={f.id} className={`food${sel?.id === f.id ? ' on' : ''}`} aria-pressed={sel?.id === f.id} onClick={() => choose(f)}><span><b>{f.name}</b><small>{f.serving ? `${f.serving.label} ${f.serving.amount}${f.unit}` : f.group}{f.state !== '—' ? ` · ${f.state}` : ''}{!f.estimated ? ' · 按包装' : ''}</small></span><small>{f.kcal === null ? '未知' : f.kcal} kcal/{f.basis}{f.unit}</small></button>)}
      {!list.length && <p className="dim">没找到。可以新建食物，或用“外卖或估算”记录。</p>}
    </div></Sheet>
}
function Manual({ onClose, onAdd }: { onClose: () => void; onAdd: (e: EatenItem) => void }) {
  const [name, setName] = useState('')
  const [v, setV] = useState<{ lo?: number; hi?: number; p?: number; c?: number; f?: number }>({})
  const save = () => {
    if (!name.trim()) return notify('先写名称', true)
    const range = v.lo !== undefined && v.hi !== undefined ? ([Math.min(v.lo, v.hi), Math.max(v.lo, v.hi)] as [number, number]) : undefined
    onAdd({ id: uid('e'), name: name.trim(), unit: '份', amount: 1, basis: 1, kcal: range ? Math.round((range[0] + range[1]) / 2) : v.lo ?? v.hi ?? null, protein: v.p ?? null, carb: v.c ?? null, fat: v.f ?? null, ...(range ? { kcalRange: range } : {}), source: '手动估算' })
  }
  return <Sheet title="外卖或估算" onClose={onClose} footer={<button className="btn primary wide" onClick={save}>添加</button>}><div className="stack">
    <p className="dim">不知道的留空，会显示为“未知”，不会当成 0。热量填一个范围更诚实。</p>
    <label className="field"><div><b>名称</b></div><input value={name} maxLength={40} placeholder="例如：牛肉拉面" onChange={(e) => setName(e.target.value)} /></label>
    <div className="field"><div><b>热量范围</b><small>按中间值计入</small></div><span className="join"><Num label="热量下限" value={v.lo} onChange={(x) => setV({ ...v, lo: x })} placeholder="低" max={10000} /><Num label="热量上限" value={v.hi} onChange={(x) => setV({ ...v, hi: x })} placeholder="高" unit="kcal" max={10000} /></span></div>
    {([['p', '蛋白质'], ['c', '碳水'], ['f', '脂肪']] as const).map(([k, n]) => <div className="field" key={k}><div><b>{n}</b></div><Num label={n} value={v[k]} onChange={(x) => setV({ ...v, [k]: x })} unit="g" placeholder="未知" max={1000} /></div>)}
  </div></Sheet>
}
export function FoodEdit({ food, onClose, onSaved }: { food: Food | null; onClose: () => void; onSaved: (f: Food) => void }) {
  const [f, set] = useState<Food>(food ?? { id: uid('food'), name: '', unit: 'g', basis: 100, state: '即食', kcal: null, protein: null, carb: null, fat: null, source: '包装标签', estimated: false, group: '我的食物' })
  const bad = f.unit === 'g' && (f.protein ?? 0) + (f.carb ?? 0) + (f.fat ?? 0) > 105
  return <Sheet title={food ? `修改${food.name}` : '新建食物'} onClose={onClose} footer={<button className="btn primary wide" disabled={!f.name.trim() || bad} onClick={() => { const n: Food = { ...f, name: f.name.trim(), source: '包装标签（自己填写）', estimated: false }; void run(saveFood(n), '已保存').then((ok) => { if (ok) onSaved(n) }) }}>保存</button>}><div className="stack">
    <p className="dim">按包装上“每 100{f.unit}”一栏填写。已经记录过的餐不会被改动。</p>
    <label className="field"><div><b>名称</b></div><input value={f.name} maxLength={40} onChange={(e) => set({ ...f, name: e.target.value })} /></label>
    {!food && <div className="field"><div><b>单位</b></div><div className="seg" role="group" aria-label="单位">{(['g', 'ml'] as const).map((u) => <button key={u} aria-pressed={f.unit === u} onClick={() => set({ ...f, unit: u })}>{u}</button>)}</div></div>}
    <label className="field"><div><b>状态</b></div><select value={f.state} onChange={(e) => set({ ...f, state: e.target.value as Food['state'] })}>{['生', '熟', '干', '即食', '液体'].map((s) => <option key={s}>{s}</option>)}</select></label>
    {([['kcal', '热量', 'kcal', 950], ['protein', '蛋白质', 'g', 100], ['carb', '碳水', 'g', 100], ['fat', '脂肪', 'g', 100]] as const).map(([k, n, u, max]) => <div className="field" key={k}><div><b>{n}</b></div><Num label={n} value={f[k] ?? undefined} onChange={(x) => set({ ...f, [k]: x ?? null })} unit={u} placeholder="未知" max={max} /></div>)}
    {bad && <p className="note warn">三大营养素加起来超过 100g，请检查。</p>}
  </div></Sheet>
}

function Shop({ d, date, onClose }: { d: AppData; date: DateStr; onClose: () => void }) {
  const [from, setFrom] = useState(mondayOf(date))
  const [snack, setSnack] = useState(true)
  const n = d.settings.people
  const list = shoppingList(d, range(from, 7), n, snack)
  const groups = [...new Set(list.map((l) => l.food.group))]
  const key = `fit84-shop-${from}`
  const [got, setGot] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '[]') } catch { return [] } })
  const flip = (id: string) => { const x = got.includes(id) ? got.filter((y) => y !== id) : [...got, id]; setGot(x); try { localStorage.setItem(key, JSON.stringify(x)) } catch { /* 忽略 */ } }
  const move = (k: number) => { const f = addDays(from, k); setFrom(f); try { setGot(JSON.parse(localStorage.getItem(`fit84-shop-${f}`) ?? '[]')) } catch { setGot([]) } }
  return <Sheet title="每周购物清单" full onClose={onClose}><div className="stack">
    <div className="daynav"><button className="icon-btn" aria-label="前一周" onClick={() => move(-7)}><Icon n="back" /></button><b>{fullCn(from)} 起 7 天</b><button className="icon-btn" aria-label="后一周" onClick={() => move(7)}><Icon n="next" /></button></div>
    <div className="field"><div><b>人数</b></div><Num label="人数" value={n} int unit="人" max={20} onChange={(v) => v && void run(updateSettings({ people: v }))} /></div>
    <Toggle on={snack} onChange={setSnack} label="包含加餐" />
    <p className="note"><span>食谱里的肉、鱼、米饭、土豆和蔬菜是<b>熟重</b>，和购买时的生重不同。每种食物的损耗不一样，这里不做换算，只提示方向。</span></p>
    {groups.map((g) => <div key={g}><h3>{g}</h3>{list.filter((l) => l.food.group === g).map((l) => <label key={l.food.id} className="shop"><input type="checkbox" checked={got.includes(l.food.id)} onChange={() => flip(l.food.id)} /><span><b>{l.food.name}</b>{l.note && <small>{l.note}</small>}</span><b>{l.food.id === 'egg' ? `${Math.ceil(l.amount / 50)} 个` : l.amount >= 1000 ? `${(l.amount / 1000).toFixed(l.amount % 1000 ? 2 : 0)}${l.food.unit === 'g' ? 'kg' : 'L'}` : `${l.amount}${l.food.unit}`}</b></label>)}</div>)}
    <p className="dim">不含烹调油、调料和饮料。</p>
  </div></Sheet>
}
