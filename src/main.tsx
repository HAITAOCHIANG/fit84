import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { init } from './store/store'
import { App } from './ui/App'
import './styles.css'

const root = createRoot(document.getElementById('root')!)
init().then(() => root.render(<StrictMode><App /></StrictMode>), (e: unknown) => {
  console.error(e)
  // 读不到数据时绝不进入空白的新用户流程，以免误以为记录丢失
  root.render(<div className="page"><h1>暂时读不到数据</h1><p>浏览器的本地存储打不开，记录没有被删除。请关闭其他打开的本 App 页面，退出无痕模式，再重新打开。</p><button className="btn primary" onClick={() => location.reload()}>重试</button></div>)
})
