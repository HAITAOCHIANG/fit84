import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import type { DateStr } from '../lib/date'
import { useData } from '../store/store'
import { Calendar } from './Calendar'
import { Coach } from './Coach'
import { Diet } from './Diet'
import { Icon, Toast, useToday } from './kit'
import { Me, type MePage } from './Me'
import { Onboarding } from './Onboarding'
import { Progress } from './Progress'
import { TimerBar, TimerSheet } from './timer'
import { Today } from './Today'

type Tab = 'today' | 'diet' | 'cal' | 'chart' | 'me'
const TABS: [Tab, string][] = [['today', '今日'], ['diet', '饮食'], ['cal', '日历'], ['chart', '进步'], ['me', '我的']]

export function App() {
  const d = useData()
  const today = useToday()
  const [tab, setTab] = useState<Tab>('today')
  const [me, setMe] = useState<MePage>('home')
  const [day, setDay] = useState<DateStr | null>(null)
  const [diet, setDiet] = useState<DateStr | null>(null)
  const [coach, setCoach] = useState(false)
  const [timer, setTimer] = useState(false)
  const theme = d.settings.theme
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: light)')
    const f = () => {
      const t = theme === 'system' ? (mq.matches ? 'light' : 'dark') : theme
      document.documentElement.dataset.theme = t
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'light' ? '#f3f4f2' : '#0f1113')
    }
    f(); mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [theme])
  useEffect(() => { if (tab !== 'cal' || day) window.scrollTo(0, 0) }, [tab, me, day])
  const go = (t: Tab) => { setTab(t); setMe('home'); setDay(null); setDiet(null) }
  return (
    <>
      <Update />
      <main>
        {!d.profile.onboarded ? <Onboarding d={d} />
          : tab === 'today' ? <Today d={d} today={today} onCoach={() => setCoach(true)} onDiet={() => go('diet')} onBackup={() => { setTab('me'); setMe('data') }} />
          : tab === 'diet' ? <Diet d={d} today={today} date={diet ?? today} setDate={setDiet} onCoach={() => setCoach(true)} onGoal={() => { setTab('me'); setMe('goal') }} />
          : tab === 'cal' ? <Calendar d={d} today={today} day={day} setDay={setDay} onDiet={(x) => { setDiet(x); setTab('diet') }} />
          : tab === 'chart' ? <Progress d={d} today={today} />
          : <Me d={d} today={today} page={me} setPage={setMe} onTimer={() => setTimer(true)} />}
      </main>
      {d.profile.onboarded && <div className="dock"><TimerBar onOpen={() => setTimer(true)} />
        <nav aria-label="主导航">{TABS.map(([t, n]) => <button key={t} aria-current={tab === t ? 'page' : undefined} onClick={() => go(t)}><Icon n={t} s={24} /><span>{n}</span></button>)}</nav></div>}
      {coach && <Coach d={d} today={today} onClose={() => setCoach(false)} />}
      {timer && <TimerSheet sound={d.settings.sound} onClose={() => setTimer(false)} />}
      <Toast />
    </>
  )
}
/** 发布新版本后提示更新；更新只换程序，不动数据 */
function Update() {
  const { needRefresh: [need], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_u, r) {
      if (!r) return
      const f = () => { if (document.visibilityState === 'visible' && navigator.onLine) void r.update().catch(() => {}) }
      document.addEventListener('visibilitychange', f)
      setInterval(f, 3600000)
    },
  })
  return need ? <div className="update" role="status"><span>有新版本，记录不受影响</span><button className="btn small primary" onClick={() => void updateServiceWorker(true)}>更新</button></div> : null
}
