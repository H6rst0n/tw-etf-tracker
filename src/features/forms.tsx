import { useMemo, useState, useRef, type FormEvent } from 'react'
import { ChevronDown, Download, FileSpreadsheet, Trash2, UploadCloud } from 'lucide-react'
import {
  type Action,
  type Kind,
  type Trade,
  type Fees,
  amount,
  dollars,
  validCode,
  todayTW,
  eventKey,
  kindLabels,
  priceLabel,
  isEmerging,
  defaultFees,
} from '../domain/model'
import { cost } from '../domain/finance'
import { position, type Income } from '../domain/engine'
import { fingerprint, label, validFees } from '../storage/book'
import { parseTable, convert, template, readSheet, type Incoming } from '../storage/import'
import { Actions, Modal, SymbolInput, useApp, useJob, ErrorText } from './common'

const maybe = (v: string) => (v.trim() === '' ? undefined : Number(v))
function LocalReminder() {
  const { desk: d } = useApp()
  return !d.trades.length && d.scope === 'local' ? (
    <small>僅儲存在這個瀏覽器。換裝置或清除網站資料前，請到「設定與資料」下載備份。</small>
  ) : null
}
function Impact({
  entry,
  previous,
  remove = false,
}: {
  entry: Trade
  previous?: Trade
  remove?: boolean
}) {
  const { desk: d } = useApp()
  const start = previous && previous.day < entry.day ? previous.day : entry.day
  const codes = new Set([entry.code, previous?.code])
  const later = d.trades.filter((t) => codes.has(t.code) && t.id !== entry.id && t.day >= start)
  const events = d.items
    .filter((l) => codes.has(l.code))
    .flatMap((l) =>
      l.raw.filter(
        (a) => a.day > start && a.day <= d.ctx.today && !d.actions.some((m) => m.id === a.id),
      ),
    )
  const edits = d.actions.filter(
    (a) => codes.has(a.code) && a.kind !== 'price' && !a.ignore && a.day > start,
  )
  const changes = [...new Map([...events, ...edits].map((a) => [a.id, a])).values()]
  if (!start || (!later.length && !changes.length)) return null
  return (
    <details className="extras impact" open={remove}>
      <summary>
        {remove ? '移除' : '儲存'}後將重算 {later.length} 筆交易與 {changes.length} 筆事件{' '}
        <ChevronDown size={15} />
      </summary>
      <div className="impactList">
        {later.map((t) => (
          <p key={t.id}>{label(t)}</p>
        ))}
        {changes.map((a) => (
          <p key={a.id}>{label(a)}</p>
        ))}
      </div>
    </details>
  )
}
export function TransactionForm({ initial, code: seed }: { initial?: Trade; code?: string }) {
  const { desk: d, close, open } = useApp()
  const [code, setCode] = useState(initial?.code ?? seed ?? ''),
    [day, setDay] = useState(initial?.day ?? todayTW())
  const [side, setSide] = useState<'buy' | 'sell'>(initial?.side ?? 'buy')
  const [qty, setQty] = useState(initial?.qty.toString() ?? ''),
    [price, setPrice] = useState(initial?.price.toString() ?? '')
  const [fee, setFee] = useState(initial?.fee?.toString() ?? ''),
    [tax, setTax] = useState(initial?.tax?.toString() ?? '')
  const [order, setOrder] = useState(initial?.order.toString() ?? ''),
    [regular, setRegular] = useState(initial?.regular ?? false),
    [memo, setMemo] = useState(initial?.memo ?? '')
  const { run, error, saving } = useJob()
  const entry: Trade = {
    type: 'trade',
    id: initial?.id ?? 'new',
    day,
    code,
    qty: +qty,
    price: +price,
    side,
    fee: maybe(fee),
    tax: side === 'sell' ? maybe(tax) : 0,
    regular: side === 'buy' && regular,
    fixed: initial?.fixed ?? d.fees,
    order: maybe(order) ?? d.nextOrder(day),
    memo,
  }
  const calculated = cost(entry)
  const duplicate = d.trades.some((t) => t.id !== entry.id && fingerprint(t) === fingerprint(entry))
  const [confirmed, confirm] = useState('')
  const ledger = d.items.find((l) => l.code === code)
  const holding = ledger ? position(ledger, day) : null
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      if (duplicate && confirmed !== fingerprint(entry)) {
        confirm(fingerprint(entry))
        return
      }
      if (!initial) entry.id = d.newId()
      await d.update([entry], [], !!initial)
      close()
      d.notify(initial ? '交易已更新，相關績效已重算' : '已儲存 ' + code + ' 的交易')
    })
  }
  return (
    <Modal title={initial ? '編輯交易' : '新增交易'} sub="我的帳本" close={close}>
      <form onSubmit={submit} className="stack">
        <div className="switch sides">
          {(['buy', 'sell'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)}>
              {s === 'buy' ? '買進' : '賣出'}
            </button>
          ))}
        </div>
        <div className="fields">
          <SymbolInput value={code} set={setCode} />
          <label>
            交易日期
            <input
              type="date"
              max={todayTW()}
              min="1900-01-01"
              required
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <label>
            成交股數
            <input
              type="number"
              required
              inputMode="numeric"
              min={1}
              max={1e9}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="含零股"
            />
          </label>
          <label>
            成交單價
            <input
              type="number"
              inputMode="decimal"
              required
              step="any"
              min={0.000001}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="每股價格"
            />
          </label>
        </div>
        {side === 'buy' ? (
          <label className="check">
            <input type="checkbox" checked={regular} onChange={(e) => setRegular(e.target.checked)} />
            定期定額買進
          </label>
        ) : (
          holding && (
            <div className="between muted">
              當日帳面持股 {amount(holding.qty)} 股
              {!initial && (
                <button
                  className="link"
                  type="button"
                  onClick={() => setQty(String(Math.max(0, holding.qty - holding.pending)))}
                >
                  帶入可賣股數
                </button>
              )}
            </div>
          )
        )}
        {isEmerging(d.ctx, code, day || d.ctx.today) && validCode(code) && (
          <small>興櫃以成交日均價估值。記帳時請填自己的實際成交單價。</small>
        )}
        {validCode(code) && !d.ctx.market.quotes[code] && (
          <small>最新清單沒有此代號。請確認為新臺幣 ETF 或普通股，可於股利頁補登歷史價格。</small>
        )}
        <details className="extras">
          <summary>
            費用、同日順序與備註 <ChevronDown size={16} />
          </summary>
          <div className="fields">
            <label>
              手續費
              <input
                inputMode="decimal"
                type="number"
                step="any"
                min="0"
                placeholder={'估算 ' + calculated.fee}
                value={fee}
                onChange={(e) => setFee(e.target.value)}
              />
            </label>
            {side === 'sell' && (
              <label>
                證券交易稅
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder={'估算 ' + calculated.tax}
                  value={tax}
                  onChange={(e) => setTax(e.target.value)}
                />
              </label>
            )}
            <label>
              同日順序
              <input
                type="number"
                min="1"
                inputMode="numeric"
                value={order}
                placeholder={String(d.nextOrder(day))}
                onChange={(e) => setOrder(e.target.value)}
              />
            </label>
            <label className="full">
              備註
              <input
                maxLength={120}
                placeholder="選填"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
              />
            </label>
          </div>
          <small>留白使用估算，實收 0 元請填 0。特殊優惠、當沖或稅額差異可依券商明細調整。</small>
        </details>
        <div className="receipt">
          <div>
            <span>成交金額</span>
            <b>{dollars(calculated.gross)}</b>
          </div>
          <div>
            <span>手續費{fee === '' ? '（估）' : ''}</span>
            <b>{qty && price ? dollars(calculated.fee) : '—'}</b>
          </div>
          {side === 'sell' && (
            <div>
              <span>證券交易稅{tax === '' ? '（估）' : ''}</span>
              <b>{dollars(calculated.tax)}</b>
            </div>
          )}
          <div className="total">
            <span>{side === 'buy' ? '買進支出' : '賣出淨收入'}</span>
            <b>{qty && price ? dollars(side === 'buy' ? -calculated.cash : calculated.cash) : '—'}</b>
          </div>
        </div>
        <ErrorText text={error} />
        <Impact entry={entry} previous={initial} />
        <LocalReminder />
        {duplicate && (
          <div className="notice warn">
            已有相同日期、股數與單價的同向交易。若為另一筆成交，請再確認一次。
          </div>
        )}
        <Actions
          label={
            saving
              ? '儲存中…'
              : duplicate && confirmed === fingerprint(entry)
                ? '確認為另一筆成交'
                : '儲存交易'
          }
          disabled={saving}
          extra={
            initial ? (
              <button
                type="button"
                className="iconBtn danger push"
                onClick={() => open({ type: 'delete', entry: initial })}
                aria-label="刪除交易"
              >
                <Trash2 size={18} />
              </button>
            ) : null
          }
        />
      </form>
    </Modal>
  )
}
export function EventForm({
  initial,
  income,
  code: seed,
  kind: initKind,
}: {
  initial?: Action
  income?: Income
  code?: string
  kind?: Kind
}) {
  const { desk: d, close, open } = useApp(),
    a = initial ?? income?.action
  const [kind, setKind] = useState<Kind>(a?.kind ?? initKind ?? 'cash')
  const [code, setCode] = useState(a?.code ?? seed ?? d.codes[0] ?? ''),
    [day, setDay] = useState(a?.day ?? '')
  const [rate, setRate] = useState(a?.rate?.toString() ?? ''),
    [denom, setDenom] = useState(a?.denominator?.toString() ?? '1')
  const [pay, setPay] = useState(a?.pay ?? ''),
    [actual, setActual] = useState(a?.actual?.toString() ?? '')
  const [odd, setOdd] = useState(a?.oddCash?.toString() ?? ''),
    [note, setNote] = useState(a?.note ?? '')
  const { run, error, saving, setError } = useJob()
  const isPrice = kind === 'price',
    isSplit = kind === 'split',
    isStock = kind === 'stock'
  const priceText = priceLabel(d.ctx, code, day || d.ctx.today)
  const key = eventKey(code, kind, day)
  const existing = d.actions.find((v) => v.id === key)
  const before = d.items.find((l) => l.code === code)?.raw.find((v) => v.id === key)
  const locked =
    !!a &&
    (a.origin !== '手動' ||
      !!income?.original ||
      !!d.items.find((l) => l.code === a.code)?.raw.find((v) => v.id === a.id))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      if (!d.codes.includes(code)) return setError('請先新增此標的的交易紀錄。')
      if (existing && a?.id !== key) return setError('同日已補登此事件，請從明細編輯。')
      const item: Action = {
        type: 'event',
        kind,
        id: key,
        day,
        code,
        rate: +rate,
        denominator: isSplit ? +denom : undefined,
        actual: isPrice || isSplit ? undefined : maybe(actual),
        pay: isPrice ? undefined : pay || undefined,
        oddCash: isStock || isSplit ? maybe(odd) : undefined,
        origin: '手動',
        note,
      }
      await d.update([item], a && a.id !== key ? [a.id] : [], true)
      close()
      d.notify('已儲存修正並重算持股與績效')
    })
  }
  const ignore = () =>
    void run(async () => {
      if (!a) return
      await d.update(
        [
          {
            type: 'event',
            id: a.id,
            code: a.code,
            day: a.day,
            rate: a.rate,
            kind: a.kind,
            ignore: true,
            origin: '手動',
          },
        ],
        [],
        true,
      )
      close()
      d.notify('已排除該筆事件，可在手動修正中復原')
    })
  return (
    <Modal title={a ? '核對與修正' : '補登歷史資料'} sub="股利與價格" close={close}>
      <form className="stack" onSubmit={submit}>
        <div className="fields">
          <label>
            股票代號
            <select required disabled={locked} value={code} onChange={(e) => setCode(e.target.value)}>
              {d.codes.map((c) => (
                <option key={c} value={c}>
                  {c} {d.ctx.market.quotes[c]?.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            資料類別
            <select
              disabled={!!a}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Kind)
                setRate('')
                setActual('')
                setPay('')
                setOdd('')
              }}
            >
              {Object.entries(kindLabels).map(([k, v]) => (
                <option value={k} key={k}>
                  {k === 'price' ? priceText : v}
                </option>
              ))}
            </select>
          </label>
        </div>
        {before?.source && (
          <a target="_blank" rel="noreferrer" href={before.source}>
            查看交易所分割公告
          </a>
        )}
        {before && (
          <div className="notice">
            來源紀錄　{before.origin} · {before.rate || '比例待確認'}
            {before.denominator ? '/' + before.denominator : ''} {before.pay ? ' · ' + before.pay : ''}
            。修正後仍保留來源資料。
          </div>
        )}
        {income && (
          <div className="receipt">
            <div>
              符合資格 <b>{amount(income.eligible)} 股</b>
            </div>
            <div>
              依紀錄換算{' '}
              <b>
                {amount(income.projected)} {a?.kind === 'cash' ? '元' : '股'}
              </b>
            </div>
          </div>
        )}
        <div className="fields">
          <label>
            {isPrice ? '行情日期' : isSplit ? '生效日' : isStock ? '除權日' : '除息日'}
            <input
              type="date"
              value={day}
              required
              disabled={locked}
              max={todayTW()}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          {!isPrice && (
            <label>
              {isStock ? '股票撥入日' : isSplit ? '折現入帳日' : '股息入帳日'}
              <input
                type="date"
                value={pay}
                min={day}
                required={kind === 'cash' || (isStock && !!odd)}
                onChange={(e) => setPay(e.target.value)}
              />
            </label>
          )}
          {isSplit && (
            <label>
              分割前股數
              <input
                type="number"
                required
                min={1}
                value={denom}
                onChange={(e) => setDenom(e.target.value)}
              />
            </label>
          )}
          <label>
            {isPrice
              ? priceText
              : isSplit
                ? '分割後股數'
                : isStock
                  ? '每 1 股配發股數'
                  : '每股配息（元）'}
            <input
              type="number"
              step="any"
              min="0.0000000001"
              required
              value={rate}
              placeholder={isStock ? '例如 0.1' : '請輸入數值'}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>
          {!isPrice && !isSplit && (
            <label>
              {isStock ? '實收總股數' : '實收總金額'}
              <input
                type="number"
                min={0}
                step={isStock ? '1' : 'any'}
                value={actual}
                placeholder="選填，留白自動算"
                onChange={(e) => setActual(e.target.value)}
              />
            </label>
          )}
          {(isStock || isSplit) && (
            <label>
              畸零股折現（元）
              <input
                type="number"
                min={0}
                step="any"
                value={odd}
                onChange={(e) => setOdd(e.target.value)}
              />
            </label>
          )}
        </div>
        {isPrice && priceText === '興櫃日均價' && (
          <small>
            請填櫃買中心公布的當日加權平均成交價。
            <a
              href="https://www.tpex.org.tw/zh-tw/esb/trading/info/stock-pricing.html"
              target="_blank"
              rel="noreferrer"
            >
              查詢興櫃個股歷史行情
            </a>
          </small>
        )}
        {isStock && <small>例如每千股配 100 股，請填 0.1。待撥股數另列，請依公告填寫撥入日。</small>}
        {isSplit && <small>1 拆 4 填入分割前 1、分割後 4。7 合 1 填入分割前 7、分割後 1。</small>}
        <label>
          核對備註
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
        <ErrorText text={error} />
        <Actions
          label="儲存修正"
          disabled={saving}
          extra={
            existing && a ? (
              <button
                type="button"
                className="link danger push"
                onClick={() => open({ type: 'delete', entry: existing })}
              >
                {before ? '還原來源' : '刪除補登'}
              </button>
            ) : a && before ? (
              <button type="button" className="link danger push" onClick={ignore}>
                排除此筆
              </button>
            ) : null
          }
        />
      </form>
    </Modal>
  )
}
export function ConfirmDelete({ entry }: { entry: Trade | Action }) {
  const { desk: d, close } = useApp(),
    { run, error, saving } = useJob()
  return (
    <Modal title={entry.type === 'trade' ? '刪除這筆交易？' : '移除手動修正？'} close={close}>
      <div className="stack">
        <div className="notice">{label(entry)}</div>
        {entry.type === 'trade' && <Impact entry={entry} remove />}
        <p>
          將從這天開始重算持股、股利和報酬率。啟用同步後，變更也會傳到其他裝置。若有公開公告，將恢復使用來源數值。
        </p>
        <ErrorText text={error} />
        <Actions
          label="確認移除"
          disabled={saving}
          onSave={() =>
            void run(async () => {
              await d.update([], [entry.id], true)
              close()
              d.notify('已移除並重新計算')
            })
          }
        />
      </div>
    </Modal>
  )
}
export function FeeForm() {
  const { desk: d, close } = useApp()
  const [f, set] = useState<Fees>({ ...d.fees }),
    [past, setPast] = useState(false)
  const { run, error, saving } = useJob()
  return (
    <Modal title="交易費率" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            if (!validFees(f)) throw Error('費率請填 0 至 100，最低收費以整數填寫。')
            await d.update(
              [
                { type: 'prefs', id: 'preferences', fees: f },
                ...(past ? d.trades.map((t) => ({ ...t, fixed: f })) : []),
              ],
              [],
              past,
            )
            close()
            d.notify('已儲存費率設定')
          })
        }}
      >
        <p>一般手續費以成交金額的 0.1425% 為估算基準。依券商折扣填寫實付比例，例如六折請填 60。</p>
        <div className="fields">
          {(
            [
              ['discount', '實付比例（%）'],
              ['minimum', '整股最低費用'],
              ['odd', '零股最低費用'],
              ['regular', '定期定額每筆費用'],
            ] as const
          ).map(([key, l]) => (
            <label key={key}>
              {l}
              <input
                type="number"
                min="0"
                required
                max={key === 'discount' ? 100 : 100000}
                step={key === 'discount' ? 0.01 : 1}
                value={f[key]}
                onChange={(e) => set({ ...f, [key]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        <small>賣出證交稅依交易日期和標的估算。估算未自動識別當沖等特殊優惠，請以實際費稅修正。</small>
        <label className="check">
          <input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)} />
          一併重算過往估算費用，保留手填金額
        </label>
        <ErrorText text={error} />
        <Actions
          label="儲存費率"
          disabled={saving}
          extra={
            <button className="link push" type="button" onClick={() => set(defaultFees)}>
              重設
            </button>
          }
        />
      </form>
    </Modal>
  )
}
export function ImportForm() {
  const { desk: d, close } = useApp()
  const [rows, setRows] = useState<Incoming[]>([]),
    [picked, pick] = useState<Set<number>>(new Set()),
    [raw, setRaw] = useState('')
  const [name, setName] = useState(''),
    [limit, setLimit] = useState(150)
  const file = useRef<HTMLInputElement>(null)
  const { run, saving, error } = useJob()
  function preview(table: string[][], name: string) {
    const parsed = convert(table, d.fees, d.ctx.market, d.trades)
    if (!parsed.length) throw Error('請在標題列下方填入交易資料。')
    setName(name)
    setRows(parsed)
    setLimit(150)
    pick(new Set(parsed.filter((r) => !r.error && !r.suspect && !r.hint).map((r) => r.line)))
  }
  const review = useMemo(() => rows.filter((r) => r.suspect || r.hint || r.error), [rows])
  return (
    <Modal title="批次匯入" sub="交易紀錄" wide close={close}>
      <div className="stack">
        <LocalReminder />
        {!rows.length ? (
          <>
            <div className="between">
              <b>下載空白範本</b>
              <div className="inline">
                <button className="btn ghost" onClick={() => template(true)}>
                  <Download size={15} />
                  Excel
                </button>
                <button className="btn ghost" onClick={() => template(false)}>
                  <Download size={15} />
                  CSV
                </button>
              </div>
            </div>
            <input
              ref={file}
              type="file"
              hidden
              accept=".xlsx,.csv,.tsv,.txt"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void run(async () => preview(await readSheet(f), f.name))
              }}
            />
            <button
              className="drop"
              onClick={() => file.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const f = e.dataTransfer.files[0]
                if (f) void run(async () => preview(await readSheet(f), f.name))
              }}
            >
              <FileSpreadsheet size={29} />
              選擇檔案或拖曳至此<small>Excel 第一張工作表、CSV · 每批最多 5,000 筆</small>
            </button>
            <label>
              或直接貼上表格
              <textarea
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                rows={5}
                placeholder={
                  '交易日期\t股票代號\t買賣別\t股數\t成交單價\n2025/01/10\t0050\t買進\t100\t155.5'
                }
              />
            </label>
            <small>
              依序填入日期、代號、買賣別、股數、單價。可另填手續費、交易稅、定期定額、備註與同日順序。資料只在瀏覽器解析。
            </small>
            <button
              className="btn primary"
              disabled={saving || !raw.trim()}
              onClick={() => void run(async () => preview(parseTable(raw), '貼上的表格'))}
            >
              <UploadCloud size={16} />
              預覽貼上資料
            </button>
          </>
        ) : (
          <>
            <div className="between">
              <strong>{name}</strong>
              <button className="link" onClick={() => setRows([])}>
                重新選擇
              </button>
            </div>
            <div className="notice">
              共 {rows.length} 筆，選取 {picked.size} 筆。疑似重複 {rows.filter((r) => r.suspect).length}{' '}
              筆，錯誤 {rows.filter((r) => r.error).length} 筆。共 {review.length}{' '}
              筆需核對，預設略過。相同成交可確認後自行勾選。
            </div>
            <div className="tablebox preview">
              <table>
                <thead>
                  <tr>
                    {['選擇', '原列', '交易日期', '代號', '買賣', '股數', '單價', '核對'].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((r) => (
                    <tr key={r.line}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={'選擇第 ' + r.line + ' 列'}
                          disabled={!!r.error}
                          checked={picked.has(r.line)}
                          onChange={() => {
                            const next = new Set(picked)
                            if (next.has(r.line)) next.delete(r.line)
                            else next.add(r.line)
                            pick(next)
                          }}
                        />
                      </td>
                      <td>{r.line}</td>
                      {r.row ? (
                        <>
                          <td>{r.row.day}</td>
                          <td>{r.row.code}</td>
                          <td>{r.row.side === 'buy' ? '買' : '賣'}</td>
                          <td>{r.row.qty}</td>
                          <td>{r.row.price}</td>
                          <td className="attention">
                            {r.suspect ? '疑似重複 ' : ''}
                            {r.hint || ' '}
                          </td>
                        </>
                      ) : (
                        <td className="attention" colSpan={6}>
                          {r.error}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {limit < rows.length && (
                <button className="link" onClick={() => setLimit((n) => n + 150)}>
                  載入更多
                </button>
              )}
            </div>
            <Actions
              disabled={!picked.size || saving}
              label={'匯入 ' + picked.size + ' 筆'}
              onSave={() =>
                void run(async () => {
                  const entries = rows.flatMap((r) => (r.row && picked.has(r.line) ? [r.row] : []))
                  await d.update(entries, [], true)
                  close()
                  d.notify('已匯入 ' + entries.length + ' 筆交易')
                })
              }
            />
          </>
        )}
        <ErrorText text={error} />
      </div>
    </Modal>
  )
}
