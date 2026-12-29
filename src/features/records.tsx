import { useMemo, useState } from 'react'
import {
  ArrowDownUp,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  FileInput,
  Layers3,
  PencilLine,
  Plus,
} from 'lucide-react'
import { amount, kindLabels, priceLabel, sortTrades, type Trade, type Action } from '../domain/model'
import { cost } from '../domain/finance'
import type { Income } from '../domain/engine'
import { Cash, Chip, Empty, Notes, Panel, SelectCode, Stock, useApp } from './common'

function More({ count, show }: { count: number; show: () => void }) {
  return count > 0 ? (
    <button type="button" className="link more" onClick={show}>
      再顯示 {Math.min(100, count)} 筆，共剩 {count} 筆
    </button>
  ) : null
}
export function TradeList({ rows }: { rows: Trade[] }) {
  const { desk: d, open, hidden } = useApp()
  const [limit, extend] = useState(100)
  const trades = useMemo(() => [...rows].sort((a, b) => sortTrades(b, a)), [rows])
  if (!rows.length) return <Empty title="沒有符合條件的交易" text="請調整篩選條件或新增交易。" />
  return (
    <div className="records">
      {trades.slice(0, limit).map((t) => {
        const c = cost(t)
        return (
          <button
            className="record trade"
            key={t.id}
            disabled={d.demo}
            onClick={() => open({ type: 'trade', trade: t })}
          >
            <div className="recMain">
              <Stock code={t.code} small />
              <Chip side={t.side} />
            </div>
            <div className="recBody">
              <b>{hidden ? '••••' : amount(t.qty) + ' 股 × ' + amount(t.price, 6)}</b>
              <small>
                {t.day} · 第 {t.order} 筆{t.regular ? ' · 定期定額' : ''}
              </small>
              {t.memo && !hidden && <small className="wrap">{t.memo}</small>}
            </div>
            <div className="recValue">
              <b>
                <Cash value={c.cash} unit />
              </b>
              <small>
                費 {hidden ? '••' : amount(c.fee, 2)}
                {t.side === 'sell' && ' · 稅 ' + (hidden ? '••' : amount(c.tax, 2))}
                {c.estimated ? '（估）' : ''}
              </small>
            </div>
            {!d.demo && <PencilLine className="editIcon" size={16} />}
          </button>
        )
      })}
      <More count={trades.length - limit} show={() => extend((n) => n + 100)} />
    </div>
  )
}
function Year({
  years,
  value,
  onChange,
  text,
}: {
  years: string[]
  value: string
  onChange: (s: string) => void
  text: string
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={text}>
      <option value="">{text}</option>
      {[...new Set(years)]
        .sort()
        .reverse()
        .map((y) => (
          <option key={y} value={y}>
            {y} 年
          </option>
        ))}
    </select>
  )
}
export function Transactions() {
  const { desk: d, trade, open } = useApp()
  const [code, choose] = useState(''),
    [year, select] = useState(''),
    [side, change] = useState('')
  const rows = d.trades.filter(
    (t) => (!code || t.code === code) && t.day.startsWith(year) && (!side || side === t.side),
  )
  const paid = rows.reduce((s, t) => s + (t.side === 'buy' ? -cost(t).cash : 0), 0),
    received = rows.reduce((s, t) => s + (t.side === 'sell' ? cost(t).cash : 0), 0)
  return (
    <>
      <div className="toolbar">
        <SelectCode value={code} all="所有標的" change={choose} />
        <Year
          years={d.trades.map((t) => t.day.slice(0, 4))}
          value={year}
          onChange={select}
          text="交易年度"
        />
        <div className="switch">
          {[
            ['', '全部'],
            ['buy', '買進'],
            ['sell', '賣出'],
          ].map(([v, n]) => (
            <button key={v} aria-pressed={side === v} onClick={() => change(v)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <Panel
        title={'交易明細 · ' + rows.length + ' 筆'}
        action={
          !d.demo && (
            <button className="link" onClick={() => open({ type: 'import' })}>
              <FileInput size={16} />
              批次匯入
            </button>
          )
        }
      >
        {d.trades.length ? (
          <>
            <div className="metrics">
              <div className="metric">
                <small>買進支出（含費）</small>
                <b>
                  <Cash value={paid} unit />
                </b>
              </div>
              <div className="metric">
                <small>賣出淨收入</small>
                <b>
                  <Cash value={received} unit />
                </b>
              </div>
              <div className="metric">
                <small>手續費及交易稅</small>
                <b>
                  <Cash value={rows.reduce((s, t) => s + cost(t).fee + cost(t).tax, 0)} unit />
                </b>
              </div>
            </div>
            <TradeList rows={rows} />
          </>
        ) : (
          <Empty title="開始記錄第一筆交易" text="手動新增，或一次匯入券商匯出的表格。">
            <button className="btn primary" onClick={() => trade()}>
              <Plus size={16} />
              新增交易
            </button>
          </Empty>
        )}
      </Panel>
    </>
  )
}
const sortDay = (a: Action) => (a.kind === 'split' ? a.day : (a.pay ?? a.day))
export function IncomeList({ rows }: { rows: Income[] }) {
  const { desk: d, open, hidden } = useApp()
  const [limit, extend] = useState(100)
  const sorted = [...rows]
    .filter((e) => !e.action.ignore)
    .sort(
      (a, b) =>
        sortDay(b.action).localeCompare(sortDay(a.action)) || a.action.id.localeCompare(b.action.id),
    )
  if (!sorted.length)
    return <Empty title="此範圍沒有股利或分割紀錄" text="若資料有缺漏，可更新行情或手動補登。" />
  return (
    <div className="records">
      {sorted.slice(0, limit).map((i) => {
        const a = i.action,
          cash = a.kind === 'cash',
          split = a.kind === 'split'
        const flag = i.issue
          ? '待核對'
          : i.pending
            ? '待發放'
            : i.manual
              ? '已修正'
              : split
                ? '已換發'
                : '依公告推算'
        const details = split
          ? a.rate
            ? (a.denominator ?? 1) + ' → ' + a.rate
            : '比例待補'
          : amount(a.rate, 10) + (cash ? ' 元／股' : ' 股／股')
        const Icon = cash ? CircleDollarSign : split ? ArrowDownUp : Layers3
        return (
          <button
            className="record income"
            key={a.id}
            disabled={d.demo}
            onClick={() => open({ type: 'event', income: i, code: a.code })}
          >
            <div className="recMain">
              <span className={'iconTile ' + (cash ? 'gold' : split ? '' : 'violet')}>
                <Icon size={19} />
              </span>
              <div>
                <b>
                  {a.code} · {kindLabels[a.kind]}
                </b>
                <small>
                  {split ? '生效' : cash ? '除息' : '除權'} {a.day}
                </small>
              </div>
            </div>
            <div className="recBody">
              <b>
                {hidden ? '••••' : amount(i.eligible) + ' 股'} · {details}
              </b>
              <small>
                {split ? '分割後股數' : (cash ? '入帳 ' : '撥入 ') + (a.pay ?? '日期待補')} ·{' '}
                {i.manual ? '手動' : (a.origin ?? '公告')}
              </small>
              {i.issue && <small className="attention wrap">{i.issue}</small>}
              {!!a.oddCash && (
                <small>
                  畸零折現 <Cash value={a.oddCash} unit />
                </small>
              )}
            </div>
            <div className="recValue">
              <b>
                {!a.rate ? (
                  '—'
                ) : (
                  <>
                    <Cash value={i.amount} unit={cash} />
                    {!cash && ' 股'}
                  </>
                )}
              </b>
              <small className={i.pending || i.issue ? 'attention' : 'ok'}>{flag}</small>
            </div>
            {!d.demo && <PencilLine className="editIcon" size={16} />}
          </button>
        )
      })}
      <More count={sorted.length - limit} show={() => extend((n) => n + 100)} />
    </div>
  )
}
export function IncomePage() {
  const { desk: d, open, trade } = useApp()
  const [code, choose] = useState(''),
    [year, select] = useState(''),
    [state, filter] = useState('全部'),
    [kind, setKind] = useState('')
  const all = d.items.flatMap((l) => l.events).filter((i) => !i.action.ignore)
  const events = all.filter(
    ({ action: a }) =>
      (!code || a.code === code) &&
      (!kind || kind === a.kind) &&
      (!year || (a.kind === 'split' ? a.day : a.pay)?.startsWith(year)),
  )
  const rows = events.filter(
    (i) =>
      state === '全部' ||
      (state === '待發放' && i.pending) ||
      (state === '待核對' && i.issue) ||
      (state === '已修正' && i.manual) ||
      (state === '推算' && !i.manual && i.paid && !i.issue),
  )
  const manual = d.actions
    .filter(
      (a) => (!code || a.code === code) && (!kind || kind === a.kind) && sortDay(a).startsWith(year),
    )
    .sort((a, b) => b.day.localeCompare(a.day))
  const count = (k: string, paid: boolean) =>
    events.reduce(
      (s, e) => s + (e.action.kind === k && e.paid === paid && e.action.pay ? e.amount : 0),
      0,
    )
  if (!d.items.length)
    return (
      <Empty title="新增交易後，開始追蹤股利" text="啟用歷史查詢即可依持股自動計算。">
        <button className="btn primary" onClick={() => trade()}>
          <Plus size={16} />
          新增交易
        </button>
      </Empty>
    )
  return (
    <>
      <Notes report={d.report} />
      <div className="toolbar">
        <SelectCode value={code} all="所有標的" change={choose} />
        <Year
          years={all.flatMap((i) =>
            i.action.pay || i.action.kind === 'split' ? [sortDay(i.action).slice(0, 4)] : [],
          )}
          text="入帳年度"
          value={year}
          onChange={select}
        />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="股利類別">
          <option value="">所有類別</option>
          <option value="cash">現金配息</option>
          <option value="stock">股票股利</option>
          <option value="split">分割與反分割</option>
        </select>
      </div>
      <Panel
        title={year ? year + ' 年股利' : '股利總覽'}
        description="依實際或預計入帳日歸年，分割依生效日。"
        action={
          !d.demo && (
            <button
              className="btn ghost"
              onClick={() => open({ type: 'event', code: code || undefined })}
            >
              <Plus size={16} />
              補登
            </button>
          )
        }
      >
        <div className="metrics">
          <div className="metric">
            <small>已入帳股息</small>
            <b>
              <Cash unit value={count('cash', true)} />
            </b>
          </div>
          <div className="metric">
            <small>待發放股息</small>
            <b>
              <Cash unit value={count('cash', false)} />
            </b>
          </div>
          <div className="metric">
            <small>已撥入配股</small>
            <b>
              <Cash value={count('stock', true)} /> 股
            </b>
          </div>
          <div className="metric">
            <small>待撥入配股</small>
            <b>
              <Cash
                value={events
                  .filter((i) => i.action.kind === 'stock' && i.pending)
                  .reduce((s, i) => s + i.amount, 0)}
              />{' '}
              股
            </b>
          </div>
        </div>
        <div className="filterTabs">
          {['全部', '待發放', '推算', '已修正', '待核對'].map((s) => (
            <button key={s} aria-pressed={state === s} onClick={() => filter(s)}>
              {s}
            </button>
          ))}
        </div>
        <IncomeList rows={rows} />
        {!d.demo && (
          <p className="minor">
            點選紀錄可修正實收金額、股數與入帳日。未確認日期的股利只列在「入帳年度」未篩選的清單內。
          </p>
        )}
      </Panel>
      {!d.demo && (
        <Panel
          title="手動修正與補登"
          description="包含手動收盤價、興櫃日均價和已排除的事件。"
          action={
            <button
              className="link"
              onClick={() => open({ type: 'event', code: code || undefined, kind: 'price' })}
            >
              <CalendarDays size={15} />
              補登{code ? priceLabel(d.ctx, code) : '行情'}
            </button>
          }
        >
          {manual.length ? (
            manual.map((a) => (
              <button
                className="settingRow"
                key={a.id}
                onClick={() => open({ type: 'event', event: a })}
              >
                <span>
                  <b>
                    {a.code} ·{' '}
                    {a.kind === 'price' ? priceLabel(d.ctx, a.code, a.day) : kindLabels[a.kind]}
                  </b>
                  <small>
                    {a.day} {a.ignore ? '已排除' : ' · ' + amount(a.rate, 8)}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))
          ) : (
            <p className="minor">目前沒有符合條件的修正。</p>
          )}
        </Panel>
      )}
    </>
  )
}
