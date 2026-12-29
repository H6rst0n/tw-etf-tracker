import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Coins,
  Eye,
  EyeOff,
  Layers3,
  Plus,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { type Ledger, balances, performance, yearly, earliest, type Report } from '../domain/engine'
import {
  amount,
  dollars,
  percent,
  days,
  shift,
  yearAfter,
  tone,
  validDay,
  isEmerging,
  priceLabel,
} from '../domain/model'
import {
  Cash,
  Empty,
  Help,
  Modal,
  Notes,
  Panel,
  Rate,
  SelectCode,
  Signed,
  Stock,
  useApp,
} from './common'
import { IncomeList, TradeList } from './records'

type Point = { date: string; value: number }
function series(items: Ledger[], from: string, to: string, mode: 'profit' | 'value'): Point[] {
  const span = days(from, to)
  if (span < 1) return []
  const result: Point[] = []
  const count = Math.min(145, span)
  for (let i = 0; i <= count; i++) {
    const date = shift(from, Math.round((i * span) / count))
    let value = 0,
      complete = true
    for (const l of items) {
      if (l.start > date) continue
      const b = balances(l, date)
      if (b.value == null) {
        complete = false
        break
      }
      value += b.value
      if (mode === 'profit')
        for (const m of l.moves) {
          if (m.date > date) break
          value += m.money
        }
    }
    if (complete) result.push({ date, value })
  }
  return result
}
export function Trend({
  items,
  from,
  to,
  mode,
  variant = 'light',
}: {
  items: Ledger[]
  from: string
  to: string
  mode: 'profit' | 'value'
  variant?: 'hero' | 'light'
}) {
  const data = useMemo(() => series(items, from, to, mode), [items, from, to, mode])
  const { hidden } = useApp(),
    [hover, select] = useState<number | null>(null)
  const current = hover == null ? undefined : data[Math.min(data.length - 1, hover)]
  if (data.length < 2 || days(data[0].date, data.at(-1)!.date) < 1)
    return (
      <div className="nochart">
        {items.length ? '累積兩個有效估值日後顯示走勢' : '記下第一筆交易，開始追蹤投資變化。'}
      </div>
    )
  const min = Math.min(...data.map((p) => p.value)),
    max = Math.max(...data.map((p) => p.value)),
    span = Math.max(1, max - min)
  const width = 720,
    height = 148
  const range = Math.max(1, days(data[0].date, data.at(-1)!.date))
  const x = (p: Point) => (days(data[0].date, p.date) / range) * width
  const y = (p: Point) =>
    min === max ? height / 2 : height - 9 - ((p.value - min) / span) * (height - 20)
  const path = data.map((p, i) => (i ? 'L' : 'M') + x(p).toFixed(1) + ' ' + y(p).toFixed(1)).join(' ')
  const gid = 'trend-' + variant
  return (
    <div
      className={'trend ' + variant}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect(),
          t = ((e.clientX - rect.left) / rect.width) * width
        const near = data.reduce(
          (best, p, i) => (Math.abs(x(p) - t) < Math.abs(x(data[best]) - t) ? i : best),
          0,
        )
        select(near)
      }}
      onPointerLeave={() => select(null)}
    >
      <svg
        viewBox={'0 0 ' + width + ' ' + height}
        preserveAspectRatio="none"
        aria-label={mode === 'value' ? '持股市值走勢' : '累積總損益走勢'}
        role="img"
      >
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".32" />
            <stop offset="100%" stopColor="currentColor" stopOpacity=".005" />
          </linearGradient>
        </defs>
        {[0.1, 0.5, 0.9].map((n) => (
          <line
            key={n}
            x1="0"
            x2={width}
            y1={height * n}
            y2={height * n}
            stroke="currentColor"
            opacity=".18"
            strokeDasharray="3,6"
          />
        ))}
        <path
          d={path + ' L' + width + ' ' + height + ' L0 ' + height + ' Z'}
          fill={'url(#' + gid + ')'}
        />
        <path
          d={path}
          stroke="currentColor"
          vectorEffect="non-scaling-stroke"
          strokeWidth="2.3"
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {current && (
          <line x1={x(current)} x2={x(current)} y1="0" y2={height} stroke="currentColor" opacity=".7" />
        )}
      </svg>
      <i
        className="lastdot"
        style={{
          left: (x(current ?? data.at(-1)!) * 100) / width + '%',
          top: (y(current ?? data.at(-1)!) * 100) / height + '%',
        }}
      />
      {current && (
        <span
          className="float"
          style={{ left: 'clamp(60px, ' + (x(current) / width) * 100 + '%, calc(100% - 60px))' }}
        >
          {current.date.replaceAll('-', '/')}
          <b>{hidden ? '••••' : dollars(current.value)}</b>
        </span>
      )}
      <div className="axis">
        <span>{data[0].date.replaceAll('-', '/')}</span>
        <span>{data.at(-1)!.date.replaceAll('-', '/')}</span>
      </div>
    </div>
  )
}
export function Overview() {
  const { desk: d, open, go, hidden, trade } = useApp()
  const r = d.report,
    today = d.ctx.today,
    first = d.first
  const [history, setHistory] = useState(0),
    [expanded, expand] = useState(false)
  if (!d.items.length)
    return (
      <section className="intro card">
        <div className="introart">
          <svg width="170" height="128" viewBox="0 0 170 128" aria-hidden>
            <rect
              x="12"
              y="32"
              width="138"
              height="87"
              rx="14"
              fill="#246557"
              transform="rotate(-9 81 75)"
            />
            <rect x="25" y="21" width="129" height="89" rx="13" fill="#ecf9ee" stroke="#b8d9c0" />
            <path
              d="M40 88L64 69L79 76L115 43"
              stroke="#1a6958"
              strokeWidth="5"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M100 43H116V59"
              stroke="#1a6958"
              strokeWidth="5"
              fill="none"
              strokeLinecap="round"
            />
            <circle cx="134" cy="80" r="25" fill="#f2bf68" stroke="#fff7de" strokeWidth="3" />
            <path
              d="M141 71H130C122 71 122 80 130 80H137C144 80 144 89 137 89H126M134 66V94"
              fill="none"
              stroke="#694618"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <h2>從第一筆買進開始</h2>
        <p>
          記下交易，或一次匯入過去的存股紀錄。
          <br />
          啟用歷史查詢後，系統會依持股期間整理股息。
        </p>
        <div className="inline center">
          <button className="btn primary" onClick={() => trade()}>
            <Plus size={17} />
            新增交易
          </button>
          <button className="btn ghost" onClick={() => open({ type: 'import' })}>
            批次匯入
          </button>
        </div>
        <button className="link" onClick={() => d.showDemo()}>
          先看示範帳本 <ArrowRight size={15} />
        </button>
      </section>
    )
  const annual = yearAfter(r.first) <= r.last
  const start = history ? shift(today, -history) : first
  const received = r.rows.reduce(
    (sum, row) =>
      sum +
      row.ledger.moves.reduce(
        (s, m) =>
          m.income?.action.kind === 'cash' && m.date.startsWith(today.slice(0, 4)) ? s + m.money : s,
        0,
      ),
    0,
  )
  const pending = d.items
    .flatMap((l) => l.events)
    .filter((e) => e.pending && e.action.kind === 'cash' && !e.action.ignore)
  const chartOk = !r.incomplete
  const showChart = earliest(d.items, today)
  return (
    <>
      <Notes report={r} />
      <div className="heroGrid">
        <section className={'hero ' + (expanded ? 'expanded' : '')}>
          <div className="between">
            <span className="heroLabel">
              <Wallet size={16} /> 持股總市值 <small>TWD</small>
            </span>
            <Visibility />
          </div>
          <div className="balance">
            <Cash value={r.value} unit />
          </div>
          <div className="heroStats">
            <div>
              <small>累積總損益</small>
              <strong>
                {hidden
                  ? '••••'
                  : r.profit == null
                    ? '待核對'
                    : (r.profit >= 0 ? '+' : '−') + '$' + amount(Math.abs(r.profit))}
              </strong>
            </div>
            <div>
              <small>期間報酬率</small>
              <strong>{hidden ? '••••' : percent(r.period)}</strong>
            </div>
            {annual && (
              <div>
                <small>年化報酬率</small>
                <strong>{hidden ? '••••' : percent(r.annual)}</strong>
              </div>
            )}
          </div>
          <button className="mobileTrend" onClick={() => expand(!expanded)} aria-expanded={expanded}>
            <TrendingUp size={15} />
            {expanded ? '收起走勢' : '持股市值走勢'}
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          <div className="between charthead">
            <span>持股市值走勢</span>
            <div className="miniTabs">
              {[
                [90, '3 個月'],
                [365, '1 年'],
                [0, '全部'],
              ].map(([n, name]) => (
                <button key={n} onClick={() => setHistory(+n)} aria-pressed={history === n}>
                  {name}
                </button>
              ))}
            </div>
          </div>
          {chartOk ? (
            <Trend
              items={d.items}
              from={start > showChart ? start : showChart}
              to={today}
              mode="value"
              variant="hero"
            />
          ) : (
            <div className="nochart">資料核對完成後顯示走勢</div>
          )}
        </section>
        <section className="card splitCard">
          <div className="between">
            <h2>收益明細</h2>
            <Help />
          </div>
          <button
            className="yieldRow"
            aria-label="查看價差損益明細"
            onClick={() => open({ type: 'gains' })}
          >
            <span className="iconTile">
              <TrendingUp size={19} />
            </span>
            <div>
              <h3>
                價差損益 <ChevronRight size={13} />
              </h3>
              <small>已實現及未實現</small>
            </div>
            <b>
              <Signed value={r.gain} unit />
            </b>
          </button>
          <button className="yieldRow" onClick={() => go('income')}>
            <span className="iconTile gold">
              <Coins size={19} />
            </span>
            <div>
              <h3>
                累積現金股息 <ChevronRight size={13} />
              </h3>
              <small>按入帳日統計</small>
            </div>
            <b>
              <Cash value={r.cash} unit />
            </b>
          </button>
          <button className="yieldRow" onClick={() => go('income')}>
            <span className="iconTile violet">
              <Layers3 size={19} />
            </span>
            <div>
              <h3>
                累積配股 <ChevronRight size={13} />
              </h3>
              <small>已計入持股數量</small>
            </div>
            <b>
              <Cash value={r.shares} /> 股
            </b>
          </button>
          <button className="payout" onClick={() => go('income')}>
            <span>
              今年已領{' '}
              <b>
                <Cash value={received} unit />
              </b>
            </span>
            <span>
              {pending.length ? pending.length + ' 筆待發放' : '查看股利'}
              <ChevronRight size={16} />
            </span>
          </button>
        </section>
      </div>
      <Holdings />
    </>
  )
}
export function GainDetail() {
  const { desk: d, open, close, go } = useApp()
  const r = d.report
  return (
    <Modal title="價差損益明細" sub="整體投資組合" close={close} wide>
      <div className="stack">
        <Notes report={r} />
        <div className="metrics">
          <Mini label="已實現價差">
            <Signed unit value={r.incomplete ? null : r.realized} />
          </Mini>
          <Mini label="未實現價差">
            <Signed unit value={r.incomplete ? null : r.floating} />
          </Mini>
          <Mini label="剩餘持股成本">
            <Cash
              unit
              value={r.incomplete ? null : r.rows.reduce((total, row) => total + row.end.basis, 0)}
            />
          </Mini>
        </div>
        <div className="receipt">
          <div>
            價差合計
            <b>
              <Signed unit value={r.gain} />
            </b>
          </div>
          <div>
            已入帳現金股息
            <b>
              <Cash unit value={r.cash} />
            </b>
          </div>
          <div className="total">
            累積總損益
            <b>
              <Signed unit value={r.profit} />
            </b>
          </div>
        </div>
        <p className="minor">
          賣出時以扣除費稅後的淨收入計算已實現價差。配股價值已反映在股數與平均成本，無須另加一次。
        </p>
        {!r.incomplete && (
          <>
            <h3>含息總損益走勢</h3>
            <Trend items={d.items} from={d.first} to={d.ctx.today} mode="profit" />
          </>
        )}
        <h3>各檔價差（含已清倉）</h3>
        {r.rows.map((row) => (
          <button
            className="valuation"
            key={row.code}
            onClick={() => open({ type: 'detail', code: row.code })}
          >
            <strong>{row.code}</strong>
            <span>
              <small>已實現</small>
              <Signed value={row.broken ? null : row.realized} />
            </span>
            <span>
              <small>未實現</small>
              <Signed value={row.broken ? null : row.floating} />
            </span>
          </button>
        ))}
        <button className="btn ghost" onClick={() => go('performance')}>
          查看期間績效 <ArrowRight size={16} />
        </button>
      </div>
    </Modal>
  )
}
function Visibility() {
  const { hidden } = useApp()
  return (
    <button
      type="button"
      className="reveal"
      aria-label={hidden ? '顯示金額' : '隱藏金額'}
      onClick={() => window.dispatchEvent(new Event('toggle-mask'))}
    >
      {hidden ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  )
}
export function Holdings() {
  const { desk: d, open } = useApp()
  const [metric, pick] = useState(0),
    [closed, showClosed] = useState(false)
  const [sort, setSort] = useState(1),
    [reverse, flip] = useState(false)
  const data = d.report.rows.map((row) => ({
    ...row,
    single: performance([row.ledger], { from: row.ledger.start, to: d.ctx.today }),
  }))
  const rows = data.filter((r) => (closed ? r.end.qty === 0 : r.end.qty > 0))
  const nums = (r: (typeof data)[number]) => [
    r.profit,
    r.end.value,
    r.cash,
    r.end.qty,
    r.end.avg,
    r.end.quote?.close,
    r.single.annual,
    r.realized,
    r.floating,
  ]
  rows.sort((a, b) => ((nums(b)[sort] ?? -Infinity) - (nums(a)[sort] ?? -Infinity)) * (reverse ? -1 : 1))
  const headers: [number, string][] = [
    [3, '股數'],
    [4, '平均成本'],
    [5, rows.some((r) => isEmerging(d.ctx, r.code)) ? '估值單價' : '收盤價'],
    [1, '持股市值'],
    [7, '已實現'],
    [8, '未實現'],
    [2, '現金股息'],
    [0, '總損益'],
    [6, '年化報酬'],
  ]
  const showAnnual = rows.some((r) => yearAfter(r.single.first) <= r.single.last)
  if (!showAnnual) headers.pop()
  const chosen = (r: (typeof data)[number]) =>
    metric === 0 ? (
      <Signed unit value={r.profit} />
    ) : (
      <Cash unit value={metric === 1 ? r.end.value : r.cash} />
    )
  return (
    <Panel
      cls="holding"
      title={closed ? '已清倉' : '我的持股'}
      action={
        <div className="inline">
          <span className="count">{rows.length} 檔</span>
          {data.some((r) => r.end.qty === 0) && (
            <button className="link" onClick={() => showClosed(!closed)}>
              {closed ? '回到持股' : '已清倉'}
            </button>
          )}
        </div>
      }
    >
      {!rows.length ? (
        <Empty title="目前沒有持股" text="已賣出標的仍保留過去的股利與損益。" />
      ) : (
        <>
          <div className="phoneRows">
            <div className="metricTabs">
              {['總損益', '持股市值', '累積股息'].map((s, i) => (
                <button key={s} aria-pressed={metric === i} onClick={() => pick(i)}>
                  {s}
                </button>
              ))}
            </div>
            {rows.map((r) => (
              <button
                key={r.code}
                className="stockLine"
                onClick={() => open({ type: 'detail', code: r.code })}
              >
                <Stock code={r.code} />
                <b>{chosen(r)}</b>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
          <div className="tablebox deskRows">
            <table className="holdingsTable">
              <thead>
                <tr>
                  <th>標的</th>
                  {headers.map(([i, label]) => (
                    <th key={i}>
                      <button
                        onClick={() => {
                          flip(sort === i ? !reverse : false)
                          setSort(i)
                        }}
                      >
                        {label}
                        {sort === i ? (
                          reverse ? (
                            <ChevronUp size={12} />
                          ) : (
                            <ChevronDown size={12} />
                          )
                        ) : null}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.code}
                    className="selectable"
                    onClick={() => open({ type: 'detail', code: r.code })}
                  >
                    <td>
                      <button className="plain" aria-label={'查看 ' + r.code}>
                        <Stock code={r.code} />
                      </button>
                    </td>
                    <td>
                      <Cash value={r.end.qty} />
                    </td>
                    <td>
                      <Cash value={r.end.avg} digits={2} />
                    </td>
                    <td>
                      <Cash value={r.end.quote?.close} digits={2} />
                    </td>
                    <td>
                      <Cash value={r.end.value} />
                    </td>
                    <td>
                      <Signed value={r.broken ? null : r.realized} />
                    </td>
                    <td>
                      <Signed value={r.broken ? null : r.floating} />
                    </td>
                    <td>
                      <Cash value={r.cash} />
                    </td>
                    <td>
                      <b>
                        <Signed value={r.profit} />
                      </b>
                    </td>
                    {showAnnual && (
                      <td>
                        <Rate value={r.single.annual} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  )
}
function Mini({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="metric">
      <small>{label}</small>
      <b>{children}</b>
    </div>
  )
}
function Stats({ r }: { r: Report }) {
  const annual = yearAfter(r.first) <= r.last
  return (
    <div className="metrics">
      <Mini label="期間總損益">
        <Signed value={r.profit} unit />
      </Mini>
      <Mini label="期間報酬率">
        <Rate value={r.period} />
      </Mini>
      {annual && (
        <Mini label="年化報酬率">
          <Rate value={r.annual} />
        </Mini>
      )}
      <Mini label="期間股息">
        <Cash value={r.cash} unit />
      </Mini>
    </div>
  )
}
function Calculation({ r, from, to }: { r: Report; from: string; to: string }) {
  const [cap, more] = useState(100)
  const movements = r.rows
    .flatMap((x) =>
      x.ledger.moves.filter((m) => m.date >= from && m.date <= to).map((m) => ({ ...m, code: x.code })),
    )
    .sort((a, b) => a.date.localeCompare(b.date))
  return (
    <details className="extras computation">
      <summary>
        查看計算明細與估值日 <ChevronDown size={16} />
      </summary>
      <div className="stack">
        <p>期末市值 − 期初市值 ＋ 賣出淨收入 ＋ 入帳股息 ＋ 畸零折現 − 買進含費支出</p>
        <div className="receipt">
          <div>
            期初持股市值
            <b>
              <Cash unit value={r.openValue} />
            </b>
          </div>
          <div>
            期末持股市值
            <b>
              <Cash unit value={r.value} />
            </b>
          </div>
          <div>
            賣出淨收入
            <b>
              <Cash unit value={r.sales} />
            </b>
          </div>
          <div>
            現金股息
            <b>
              <Cash unit value={r.cash} />
            </b>
          </div>
          <div>
            畸零折現
            <b>
              <Cash unit value={r.odd} />
            </b>
          </div>
          <div>
            買進含費支出
            <b>
              <Cash unit value={r.buys} />
            </b>
          </div>
          <div className="total">
            期間損益
            <b>
              <Signed value={r.profit} unit />
            </b>
          </div>
        </div>
        <h3>各標的估值日與價格</h3>
        {r.rows
          .filter((x) => x.active)
          .map((x) => (
            <div className="valuation" key={x.code}>
              <b>{x.code}</b>
              <span>
                期初 {x.open.qty ? (x.open.quote?.date ?? '待補') : '無持股'}
                <small>
                  {x.open.qty && x.open.quote
                    ? (x.open.quote.manual ? '手動' : '') +
                      x.open.quote.label +
                      ' ' +
                      amount(x.open.quote.close, 4) +
                      ' 元 · '
                    : ''}
                  <Cash value={x.open.value} unit />
                </small>
              </span>
              <span>
                期末 {x.end.qty ? (x.end.quote?.date ?? '待補') : '無持股'}
                <small>
                  {x.end.qty && x.end.quote
                    ? (x.end.quote.manual ? '手動' : '') +
                      x.end.quote.label +
                      ' ' +
                      amount(x.end.quote.close, 4) +
                      ' 元 · '
                    : ''}
                  <Cash value={x.end.value} unit />
                </small>
              </span>
            </div>
          ))}
        <p className="minor">
          期初取起日前、期末取迄日或之前最近有效行情。上市及上櫃採收盤價，興櫃採日均價。資金進出依台北日期計入。報酬率合併所有標的重算。
        </p>
        <h3>期間內的資金進出 · {movements.length} 筆</h3>
        {movements.slice(0, cap).map((m, i) => (
          <div className="flowline" key={i}>
            <span>
              {m.date} · {m.code}
            </span>
            <span>
              {m.trade
                ? m.trade.side === 'buy'
                  ? '買進'
                  : '賣出'
                : m.income?.action.kind === 'cash'
                  ? '配息'
                  : '畸零折現'}
            </span>
            <b>
              <Signed unit value={m.money} />
            </b>
          </div>
        ))}
        {movements.length > cap && (
          <button className="link" onClick={() => more((n) => n + 100)}>
            再顯示 100 筆
          </button>
        )}
      </div>
    </details>
  )
}
export function Performance() {
  const { desk: d, open } = useApp()
  const [code, filter] = useState(''),
    [period, choose] = useState('全部')
  const [a, setA] = useState(d.first),
    [b, setB] = useState(d.ctx.today)
  const items = useMemo(() => d.items.filter((l) => !code || l.code === code), [d.items, code])
  const to = d.ctx.today,
    first = earliest(items, to)
  const years = useMemo(() => yearly(items, to), [items, to])
  let from =
    period === '自訂'
      ? a
      : period === '今年'
        ? to.slice(0, 4) + '-01-01'
        : period === '近 1 年'
          ? shift(to, -365)
          : first
  const end = period === '自訂' ? b : to
  const valid = validDay(from) && validDay(end) && from <= end && end <= to
  const r = useMemo(
    () => (valid ? performance(items, { from, to: end }) : null),
    [items, from, end, valid],
  )
  const max = Math.max(1, ...years.map((y) => Math.abs(y.report.profit ?? 0)))
  if (!items.length) return <Empty title="尚無可計算的交易" text="加入交易後即可追蹤績效。" />
  return (
    <>
      <div className="toolbar">
        <SelectCode value={code} change={filter} all="整體投資組合" />
        <div className="switch">
          {['全部', '今年', '近 1 年', '自訂'].map((p) => (
            <button key={p} aria-pressed={period === p} onClick={() => choose(p)}>
              {p}
            </button>
          ))}
        </div>
      </div>
      {period === '自訂' && (
        <div className="fields range">
          <label>
            開始日期
            <input value={a} type="date" onChange={(e) => setA(e.target.value)} max={to} />
          </label>
          <label>
            結束日期
            <input value={b} type="date" onChange={(e) => setB(e.target.value)} max={to} />
          </label>
        </div>
      )}
      {!r ? (
        <div className="notice warn">請確認起日不晚於迄日，且日期不能超過今天。</div>
      ) : (
        <>
          <Notes report={r} />
          <Panel title="區間績效" description={from + ' 至 ' + end} action={<Help />}>
            <Stats r={r} />
            {r.rows.some(
              (x) =>
                x.active &&
                (x.open.quote?.label === '興櫃日均價' ||
                  x.end.quote?.label === '興櫃日均價' ||
                  isEmerging(d.ctx, x.code, end)),
            ) && <p className="minor">此區間含興櫃股票，興櫃日均價用於估值，上市及上櫃採收盤價。</p>}
            <div className="inline summaryLine">
              <span>
                價差 <Signed value={r.gain} unit />
              </span>
              <span>
                買進含費 <Cash unit value={r.buys} />
              </span>
              <span>
                賣出淨收入 <Cash unit value={r.sales} />
              </span>
            </div>
            {r.reason ? (
              <p className="minor">報酬率暫不適用 · {r.reason}</p>
            ) : (
              <p className="minor">依實際資金進出計算，未滿一年僅列期間報酬率。</p>
            )}
            <Calculation r={r} from={from} to={end} />
            {!r.incomplete && (
              <>
                <h3 className="graphTitle">持股市值走勢</h3>
                <Trend from={from < first ? first : from} to={end} mode="value" items={items} />
              </>
            )}
          </Panel>
        </>
      )}
      <Panel
        title="歷年績效"
        description="依曆年統計，點選年份可查看該期間"
        action={
          <button className="iconBtn" onClick={() => open({ type: 'info' })} aria-label="了解計算方式">
            <ArrowUpRight size={17} />
          </button>
        }
      >
        {years.map((y) => (
          <button
            className="yearRow"
            key={y.year}
            onClick={() => {
              setA(y.from)
              setB(y.to)
              choose('自訂')
              window.scrollTo(0, 0)
            }}
          >
            <span>
              <strong>{y.year}</strong>
              <small>
                {y.from.slice(5).replace('-', '/')} – {y.to.slice(5).replace('-', '/')}
              </small>
            </span>
            <span className="yearGain">
              價差 <Signed value={y.report.gain} unit />
            </span>
            <span className="yeartrack">
              <i
                className={tone(y.report.profit)}
                style={{ width: (Math.abs(y.report.profit ?? 0) / max) * 100 + '%' }}
              />
            </span>
            <span>
              <Signed value={y.report.profit} unit />
              <small>
                股息 <Cash value={y.report.cash} />
              </small>
            </span>
            <b>
              <Rate value={y.report.period} />
            </b>
            <ChevronRight size={15} />
          </button>
        ))}
      </Panel>
    </>
  )
}
export function Detail({ code }: { code: string }) {
  const { desk: d, close, trade, open } = useApp()
  const l = d.items.find((v) => v.code === code)
  const [tab, switchTo] = useState(0)
  if (!l)
    return (
      <Modal title="此標的已更新" close={close}>
        請返回首頁。
      </Modal>
    )
  const r = performance([l], { from: l.start, to: d.ctx.today }),
    pos = r.rows[0].end
  return (
    <Modal
      title={code + ' ' + (d.ctx.market.quotes[code]?.name ?? '')}
      sub="個股明細"
      wide
      close={close}
    >
      <div className="stack">
        <div className="between">
          <span className="muted">
            {l.start} 起 ·{' '}
            {pos.quote
              ? pos.quote.date + (pos.quote.manual ? ' 手動' : ' ') + pos.quote.label
              : '缺少行情'}
          </span>
          {!d.demo && (
            <button className="link" onClick={() => trade(code)}>
              <Plus size={16} />
              新增交易
            </button>
          )}
        </div>
        <div className="metrics">
          <Mini label="持股數">
            <Cash value={pos.qty} />
          </Mini>
          <Mini label="平均成本">
            <Cash value={pos.avg} digits={4} />
          </Mini>
          <Mini label={pos.quote?.label ?? priceLabel(d.ctx, code)}>
            <Cash value={pos.quote?.close} digits={2} />
          </Mini>
          <Mini label="市值">
            <Cash value={pos.value} unit />
          </Mini>
        </div>
        <Stats r={r} />
        <div className="inline summaryLine">
          <span>
            已實現 <Signed value={r.incomplete ? null : r.realized} />
          </span>
          <span>
            未實現 <Signed value={r.incomplete ? null : r.floating} />
          </span>
          <span>
            累積配股 <Cash value={r.shares} /> 股
          </span>
        </div>
        {!!pos.pending && (
          <div className="notice">
            <span>
              待核對或待撥入 <Cash value={pos.pending} /> 股，已計入帳面股數。可賣{' '}
              <Cash value={Math.max(0, pos.qty - pos.pending)} /> 股。
            </span>
          </div>
        )}
        <Notes report={r} />
        <div className="switch full">
          {['交易', '股利與分割', '歷年績效'].map((s, i) => (
            <button key={s} aria-pressed={tab === i} onClick={() => switchTo(i)}>
              {s}
            </button>
          ))}
        </div>
        {tab === 0 ? (
          <TradeList rows={l.transactions} />
        ) : tab === 1 ? (
          <IncomeList rows={l.events} />
        ) : (
          yearly([l], d.ctx.today).map((y) => (
            <div className="between" key={y.year}>
              <b>{y.year}</b>
              <Signed value={y.report.profit} unit />
              <Rate value={y.report.period} />
            </div>
          ))
        )}
        {!d.demo && (
          <button className="btn ghost" onClick={() => open({ type: 'event', code })}>
            <Plus size={16} />
            補登股利、分割或{priceLabel(d.ctx, code)}
          </button>
        )}
      </div>
    </Modal>
  )
}
