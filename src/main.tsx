import { useState, useRef, useEffect, Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeftRight,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  Cloud,
  CloudAlert,
  Coins,
  FileInput,
  HardDrive,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useDesk } from './storage/desk'
import { DemoTag, ErrorText, UIContext, useApp, type Page, type Dialog } from './features/common'
import { Overview, Performance, Detail, GainDetail } from './features/overview'
import { Transactions, IncomePage } from './features/records'
import { TransactionForm, ImportForm, FeeForm, ConfirmDelete, EventForm } from './features/forms'
import {
  Settings,
  InfoDialog,
  BackupDialog,
  IssuesDialog,
  ConnectDialog,
  ReviewDialog,
  ConsentDialog,
  syncText,
} from './features/settings'
import './style.css'

const pages = [
  ['home', '投資總覽', '總覽', LayoutDashboard, Overview],
  ['trades', '交易紀錄', '交易', ArrowLeftRight, Transactions],
  ['income', '股息與配股', '股利', Coins, IncomePage],
  ['performance', '績效分析', '績效', ChartNoAxesCombined, Performance],
  ['settings', '設定與資料', '設定', Settings2, Settings],
] as const
function DialogBox({ m }: { m: Dialog }) {
  switch (m.type) {
    case 'trade':
      return <TransactionForm initial={m.trade} code={m.code} />
    case 'event':
      return <EventForm initial={m.event} code={m.code} income={m.income} kind={m.kind} />
    case 'delete':
      return <ConfirmDelete entry={m.entry} />
    case 'import':
      return <ImportForm />
    case 'fees':
      return <FeeForm />
    case 'detail':
      return <Detail code={m.code} />
    case 'info':
      return <InfoDialog />
    case 'gains':
      return <GainDetail />
    case 'issues':
      return <IssuesDialog report={m.report} />
    case 'backup':
      return <BackupDialog />
    case 'consent':
      return <ConsentDialog />
    case 'connect':
      return <ConnectDialog />
  }
}
function Navigation() {
  const { page, go, desk: d, open } = useApp()
  const local = d.scope === 'local'
  return (
    <aside className="sidebar">
      <button className="brand" onClick={() => go('home')}>
        <img width={36} height={36} src="./mark.svg" alt="" />
        存股日誌
      </button>
      <nav aria-label="主要選單">
        {pages.map(([key, title, label, Icon]) => (
          <button key={key} onClick={() => go(key)} aria-current={page === key ? 'page' : undefined}>
            <Icon size={19} />
            <span className="wideLabel">{title}</span>
            <span className="narrowLabel">{label}</span>
          </button>
        ))}
      </nav>
      <div className="sideEnd">
        <button className="account" onClick={() => go('settings')}>
          <span>{d.demo || local ? <HardDrive size={17} /> : <Cloud size={17} />}</span>
          <div>
            <b>{syncText(d)}</b>
            <small>{d.demo ? '體驗模式' : local ? '資料與備份' : d.pending + ' 筆待處理'}</small>
          </div>
          <ChevronRight size={14} />
        </button>
        <button className="sideInfo" onClick={() => open({ type: 'info' })}>
          <ShieldCheck size={15} />
          計算與資料來源
        </button>
      </div>
    </aside>
  )
}
function Header() {
  const { desk: d, open, page, trade, go } = useApp()
  const entry = pages.find((p) => p[0] === page)!
  const market = d.ctx.market
  const hasEsb = d.codes.some((code) => market.quotes[code]?.exchange === '興櫃')
  const date =
    hasEsb && market.esb
      ? market.twse === market.tpex && market.tpex === market.esb
        ? market.esb.replaceAll('-', '/') + ' 盤後行情'
        : '各市場行情日期'
      : market.twse && market.twse === market.tpex
        ? market.twse.replaceAll('-', '/') + ' 收盤'
        : market.twse
          ? '上市 ' + market.twse.slice(5) + ' · 上櫃 ' + market.tpex.slice(5)
          : '取得行情中'
  const SyncIcon =
    d.sync === 'local' || d.demo
      ? HardDrive
      : d.sync === 'expired' || d.sync === 'failed'
        ? CloudAlert
        : Cloud
  return (
    <header className="topbar">
      <div className="headingBlock">
        <h1>
          <img className="mobilemark" src="./mark.svg" width={29} height={29} alt="" />
          {entry[1]}
        </h1>
        <div className="subline">
          <button type="button" onClick={() => open({ type: 'issues' })}>
            {d.demo ? '示範行情' : date}
          </button>
          {!d.demo && (
            <button
              aria-label="更新行情"
              className={'refresh ' + (d.progress ? 'spinning' : '')}
              disabled={!!d.progress}
              onClick={() => {
                d.refresh()
                d.notify('正在更新行情')
              }}
            >
              <RefreshCw size={13} />
            </button>
          )}
          <span className="vertical"></span>
          <button
            onClick={() =>
              !d.demo && d.sync === 'expired' ? open({ type: 'connect' }) : go('settings')
            }
          >
            <SyncIcon size={14} />
            {syncText(d)}
            {d.pending && !d.demo ? ' · ' + d.pending + ' 筆' : ''}
          </button>
        </div>
      </div>
      <div className="headerActions">
        <button
          className="btn ghost importBtn"
          aria-label="批次匯入"
          onClick={() => open({ type: 'import' })}
        >
          <FileInput size={17} />
          <span>批次匯入</span>
        </button>
        <button className="btn primary addBtn" onClick={() => trade()}>
          <Plus size={17} />
          新增交易
        </button>
      </div>
    </header>
  )
}
function App() {
  const d = useDesk()
  const [page, setPage] = useState<Page>('home')
  const [modal, setModal] = useState<Dialog | null>(null)
  const [hidden, mask] = useState(false)
  const [notice, keep] = useState(true)
  const warned = useRef(false)
  function go(p: Page) {
    setPage(p)
    setModal(null)
    window.scrollTo(0, 0)
  }
  function real() {
    d.start()
    go('home')
  }
  function open(m: Dialog) {
    if (d.demo && ['trade', 'import', 'backup'].includes(m.type)) real()
    setModal(m)
  }
  const close = () => setModal(null)
  useEffect(() => {
    function toggle() {
      mask((v) => !v)
    }
    window.addEventListener('toggle-mask', toggle)
    return () => window.removeEventListener('toggle-mask', toggle)
  }, [])
  useEffect(() => {
    if (!d.ready || d.demo || d.review || modal) return
    if (d.askHistory) {
      open({ type: 'consent' })
      return
    }
    if (d.sync === 'expired' && !warned.current) {
      warned.current = true
      open({ type: 'connect' })
    } else if (d.sync === 'ready' || d.sync === 'local') warned.current = false
  }, [d.ready, d.askHistory, d.review, d.sync, d.demo, modal])
  if (d.fatal)
    return (
      <div className="splash">
        <ErrorText text={d.fatal} />
      </div>
    )
  if (!d.ready)
    return (
      <div className="splash">
        <img src="./mark.svg" alt="" width={48} />
        正在開啟帳本…
      </div>
    )
  const Body = pages.find((p) => p[0] === page)![4]
  const attention = ['failed', 'expired', 'offline'].includes(d.sync) && !d.demo
  return (
    <UIContext.Provider
      value={{
        desk: d,
        page,
        go,
        open,
        close,
        trade: (code) => open({ type: 'trade', code }),
        real,
        hidden,
      }}
    >
      <div className="app">
        <Navigation />
        <main>
          <Header />
          <DemoTag />
          {!d.demo && notice && d.scope === 'local' && d.trades.length === 0 && page === 'home' && (
            <div className="notice localNotice">
              <HardDrive size={17} />
              <span>交易會儲存在這個瀏覽器。清除網站資料前，請到「設定」下載備份。</span>
              <button className="iconBtn small" aria-label="關閉提醒" onClick={() => keep(false)}>
                <X size={16} />
              </button>
            </div>
          )}
          {attention && (
            <div className="notice warn">
              <CloudAlert size={18} />
              <span>
                {d.sync === 'offline' ? '目前離線，連線後會補傳。' : 'Google Drive 同步暫停。'}
                資料已存於此裝置，{d.pending} 筆待同步。
              </span>
              {d.sync !== 'offline' && (
                <button
                  className="link"
                  onClick={() => (d.sync === 'expired' ? open({ type: 'connect' }) : void d.syncNow())}
                >
                  {d.sync === 'expired' ? '重新連線' : '重試'}
                </button>
              )}
            </div>
          )}
          {!d.demo && d.marketError && <ErrorText text={d.marketError} />}
          {!!d.progress && !d.demo && (
            <div className="progress" role="status">
              <RefreshCw size={14} className="spinning" />
              {d.progress}
            </div>
          )}
          <Body key={d.demo ? 'sample' : d.scope} />
          <footer className="credits">
            <span>
              {d.demo
                ? '模擬資料 · 僅供操作體驗'
                : '新臺幣 · ' + (d.consent ? '證交所、櫃買中心與 FinMind' : '證交所、櫃買中心')}
            </span>
            <button onClick={() => open({ type: 'info' })}>計算與來源</button>
            <a href="./privacy.html" target="_blank" rel="noreferrer">
              隱私說明
            </a>
          </footer>
        </main>
      </div>
      {modal && <DialogBox key={modal.type} m={modal} />}
      {d.review && <ReviewDialog review={d.review} />}
      {d.message && (
        <div role="status" className="toast">
          <Check size={16} />
          <span>{d.message}</span>
          <button aria-label="關閉訊息" onClick={() => d.notify('')}>
            <X size={16} />
          </button>
        </div>
      )}
    </UIContext.Provider>
  )
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="splash">
        <h2>暫時無法顯示帳本</h2>
        <p>請先重新整理。保留瀏覽器資料，以免本機紀錄遺失。</p>
        <button className="btn primary" onClick={() => location.reload()}>
          重新整理
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <App />
  </Boundary>,
)
