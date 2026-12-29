import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleAlert,
  HelpCircle,
  Landmark,
  X,
} from 'lucide-react'
import type { Desk } from '../storage/desk'
import {
  amount,
  dollars,
  percent,
  isEmerging,
  tone,
  type Trade,
  type Action,
  type Code,
  type Kind,
} from '../domain/model'
import type { Income, Report } from '../domain/engine'

export type Page = 'home' | 'trades' | 'income' | 'performance' | 'settings'
export type Dialog =
  | { type: 'consent' }
  | { type: 'trade'; trade?: Trade; code?: string }
  | { type: 'event'; event?: Action; income?: Income; code?: string; kind?: Kind }
  | { type: 'import' }
  | { type: 'detail'; code: string }
  | { type: 'info' }
  | { type: 'delete'; entry: Trade | Action }
  | { type: 'connect' }
  | { type: 'backup' }
  | { type: 'fees' }
  | { type: 'issues'; report?: Report }
  | { type: 'gains' }
export type UI = {
  desk: Desk
  page: Page
  go: (p: Page) => void
  open: (m: Dialog) => void
  close: () => void
  trade: (code?: string) => void
  real: () => void
  hidden: boolean
}
export const UIContext = createContext<UI | null>(null)
export const useApp = () => useContext(UIContext)!
export function Signed({ value, unit = false }: { value: number | null; unit?: boolean }) {
  const { hidden } = useApp()
  return (
    <span className={tone(value) + ' num'}>
      {hidden
        ? '••••'
        : value == null
          ? '—'
          : (value > 0 ? '+' : value < 0 ? '−' : '') + (unit ? '$' : '') + amount(Math.abs(value))}
    </span>
  )
}
export function Cash({
  value,
  unit = false,
  digits = 0,
}: {
  value: number | null | undefined
  unit?: boolean
  digits?: number
}) {
  const { hidden } = useApp()
  return <span className="num">{hidden ? '••••' : unit ? dollars(value) : amount(value, digits)}</span>
}
export function Rate({ value }: { value: number | null }) {
  const { hidden } = useApp()
  return <span className={tone(value) + ' num'}>{hidden ? '••••' : percent(value)}</span>
}
export function symbol(c: string) {
  return 'symbol tone' + (c.split('').reduce((x, k) => x + k.charCodeAt(0), 0) % 6)
}
export function Stock({ code, small = false }: { code: Code; small?: boolean }) {
  const { desk } = useApp()
  return (
    <span className={'stockid ' + (small ? 'compact' : '')}>
      <i className={symbol(code)} aria-hidden>
        {code.startsWith('00') ? code.slice(-2) : code.slice(0, 2)}
      </i>
      <span>
        <strong>
          {code}
          {isEmerging(desk.ctx, code) && <span className="basisTag">興櫃日均價</span>}
        </strong>
        <small>{desk.ctx.market.quotes[code]?.name || '自訂標的'}</small>
      </span>
    </span>
  )
}
export function Empty({
  title,
  text,
  children,
}: {
  title: string
  text?: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <div className="emptyicon">
        <Landmark size={24} />
      </div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {children}
    </div>
  )
}
export function ErrorText({ text }: { text: string }) {
  return text ? (
    <div className="notice warn" role="alert">
      <CircleAlert size={17} />
      <span>{text}</span>
    </div>
  ) : null
}
export function Panel({
  title,
  description,
  action,
  children,
  cls = '',
}: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
  cls?: string
}) {
  return (
    <section className={'card ' + cls}>
      <header className="cardhead">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}
export function DemoTag() {
  const { desk, real } = useApp()
  if (!desk.demo) return null
  return (
    <div className="sampleStrip">
      <span>
        <span className="dot" />
        唯讀示範 <span className="deskOnly">· 以下為模擬數字，與你的帳本分開</span>
      </span>
      <button onClick={real}>
        回到我的帳本 <ChevronRight size={14} />
      </button>
    </div>
  )
}
export function Modal({
  title,
  sub,
  children,
  close,
  wide = false,
}: {
  title: string
  sub?: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !(e.target as HTMLDialogElement).querySelector('form')) close()
      }}
    >
      <div className="modalinner">
        <div className="modaltop">
          <div>
            {sub && <p className="overline">{sub}</p>}
            <h2>{title}</h2>
          </div>
          <button aria-label="關閉" className="iconBtn" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="modalbody">{children}</div>
      </div>
    </dialog>
  )
}
export function Actions({
  label,
  secondary,
  disabled = false,
  onSave,
  extra,
}: {
  label: string
  secondary?: () => void
  disabled?: boolean
  onSave?: () => void
  extra?: ReactNode
}) {
  const { close } = useApp()
  return (
    <footer className="actions">
      {extra}
      <button type="button" className="btn ghost" onClick={secondary ?? close}>
        取消
      </button>
      <button
        type={onSave ? 'button' : 'submit'}
        onClick={onSave}
        disabled={disabled}
        className="btn primary"
      >
        <Check size={16} />
        {label}
      </button>
    </footer>
  )
}
export function useJob() {
  const [error, setError] = useState(''),
    [saving, setBusy] = useState(false)
  return {
    error,
    saving,
    setError,
    run: async (fn: () => Promise<void>) => {
      if (saving) return
      setBusy(true)
      setError('')
      try {
        await fn()
      } catch (e) {
        setError(e instanceof Error ? e.message : '目前無法儲存，請稍後再試')
      } finally {
        setBusy(false)
      }
    },
  }
}
export function SelectCode({
  value,
  change,
  all,
  disabled = false,
}: {
  value: string
  change: (val: string) => void
  all?: string
  disabled?: boolean
}) {
  const { desk } = useApp()
  return (
    <select
      aria-label="篩選標的"
      disabled={disabled}
      value={value}
      onChange={(e) => change(e.target.value)}
    >
      {all && <option value="">{all}</option>}
      {desk.codes.map((k) => (
        <option key={k} value={k}>
          {k} {desk.ctx.market.quotes[k]?.name}
        </option>
      ))}
    </select>
  )
}
export function SymbolInput({
  value,
  set,
  disabled = false,
}: {
  value: string
  set: (code: string) => void
  disabled?: boolean
}) {
  const { desk } = useApp()
  const [focus, show] = useState(false),
    [query, type] = useState('')
  const rows = Object.values(desk.ctx.market.quotes)
  const filtered = rows
    .filter((q) =>
      query
        ? q.code.includes(query.toUpperCase()) || q.name.includes(query)
        : ['0050', '0056', '00878', '2330', '006208', '00919', ...desk.codes].includes(q.code),
    )
    .slice(0, 7)
  const current = desk.ctx.market.quotes[value]
  function pick(code: string) {
    set(code)
    type('')
    show(false)
  }
  return (
    <div className="combo">
      <label>
        股票代號
        <input
          aria-label="股票代號"
          value={query || value}
          disabled={disabled}
          autoComplete="off"
          placeholder="代號或名稱"
          required
          onChange={(e) => {
            const v = e.target.value.trim().toUpperCase()
            type(v)
            set(v)
            show(true)
          }}
          onFocus={(e) => {
            show(true)
            e.target.select()
          }}
          onBlur={() => setTimeout(() => show(false), 140)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtered.length) {
              e.preventDefault()
              pick(filtered[0].code)
            }
          }}
        />
      </label>
      {current && (
        <small>
          {current.name} · {current.exchange}
        </small>
      )}
      {focus && !!filtered.length && (
        <div className="matches">
          {filtered.map((q) => (
            <button
              type="button"
              key={q.code}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(q.code)}
            >
              <b>{q.code}</b> {q.name}
              <small>{q.exchange}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
export function Chip({ side }: { side: 'buy' | 'sell' }) {
  return (
    <span className={'chip ' + side}>
      {side === 'buy' ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
      {side === 'buy' ? '買進' : '賣出'}
    </span>
  )
}
export function Notes({ report }: { report: Report }) {
  const { open } = useApp()
  if (!report.issues.length && !report.notices.length) return null
  const severe = !!report.issues.length
  return (
    <button
      type="button"
      className={'notice full ' + (severe ? 'warn' : '')}
      onClick={() => open({ type: 'issues', report })}
    >
      <AlertCircle size={17} />
      <span>
        {severe ? '部分資料待核對，受影響的報酬率暫不顯示。' : '目前依現有資料估算，請核對行情與股利。'}
        <b> 查看原因</b>
      </span>
      <ChevronRight size={15} />
    </button>
  )
}
export function Help() {
  const { open } = useApp()
  return (
    <button className="iconBtn small" onClick={() => open({ type: 'info' })} aria-label="計算與來源說明">
      <HelpCircle size={16} />
    </button>
  )
}
