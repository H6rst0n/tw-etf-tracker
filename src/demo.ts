import {
  type Trade,
  type Book,
  type Context,
  type Action,
  defaultFees,
  EMPTY_MARKET,
  eventKey,
  shift,
  days,
} from './domain/model'
// Synthetic and read-only. No sample event is written to the user's ledger or sync queue.
export function sample() {
  const today = '2026-12-29',
    first = '2023-01-04'
  const ctx: Context = {
    today,
    consent: true,
    demo: true,
    history: {},
    market: { ...EMPTY_MARKET, quotes: {}, twse: today, tpex: today },
  }
  const book: Book = { format: 1, records: [] }
  const examples: [string, string, number, number, number, number, number][] = [
    ['0050', '元大台灣50', 120, 74.35, 2000, 2, 2.15],
    ['00878', '國泰永續高股息', 17, 24.68, 6000, 4, 0.47],
    ['2330', '台積電', 480, 1230, 80, 4, 4.2],
    ['2886', '兆豐金', 33, 39.5, 2000, 1, 1.8],
    ['00679B', '元大美債20年', 32, 27.65, 3000, 4, 0.28],
  ]
  examples.forEach(([code, name, initial, final, qty, freq, cash], i) => {
    ctx.market.quotes[code] = {
      code,
      name,
      price: final,
      day: today,
      exchange: i === 4 ? '上櫃' : '上市',
    }
    const actions: Action[] = [],
      prices: Record<string, number> = {}
    const point = (d: string) => {
      const t = days(first, d) / days(first, today)
      const end = code === '0050' ? final * 4 : final
      const price =
        initial +
        (end - initial) * (t + 0.09 * Math.sin(t * 12)) +
        initial *
          Math.sin(t * Math.PI) *
          (0.099 * Math.sin(t * 25 + i * 0.4) +
            0.04 * Math.sin(t * 60 + i) +
            0.018 * Math.sin(t * 245) +
            0.009 * Math.cos(650 * t) +
            0.008 * Math.sin(2000 * t))
      return +(price / (code === '0050' && d >= '2025-06-18' ? 4 : 1)).toFixed(2)
    }
    for (let day = first; day <= today; day = shift(day, 1))
      if (![0, 6].includes(new Date(day).getUTCDay())) prices[day] = point(day)
    prices[today] = final
    const transaction = (day: string, n: number, order: number) => {
      const key = 'sample-' + i + '-' + order
      const data: Trade = {
        id: key,
        type: 'trade',
        code,
        day,
        side: n < 0 ? 'sell' : 'buy',
        qty: Math.abs(n),
        price: point(day),
        order,
        fixed: defaultFees,
      }
      book.records.push({ id: key, v: key, parents: [], at: 0, data })
    }
    transaction(shift(first, i * 28), qty, 1)
    transaction(shift('2024-03-05', i * 21), Math.round(qty * 0.5), 2)
    if (i === 0 || i === 3) transaction(shift('2026-02-02', i * 14), -500, 3)
    for (let y = 2023; y <= 2026; y++)
      for (let k = 0; k < freq; k++) {
        const month = (freq === 1 ? 8 : (k * 12) / freq + (i % 2 ? 2 : 1)).toString().padStart(2, '0')
        const day = y + '-' + month + '-12',
          pay = shift(day, 26)
        actions.push({
          id: eventKey(code, 'cash', day),
          type: 'event',
          kind: 'cash',
          day,
          code,
          pay,
          origin: '示範',
          rate: +(
            (cash * (0.85 + (y - 2023) * 0.08)) /
            (code === '0050' && day >= '2025-06-18' ? 4 : 1)
          ).toFixed(3),
        })
      }
    if (i === 3)
      actions.push({
        id: eventKey(code, 'stock', '2025-08-12'),
        code,
        type: 'event',
        kind: 'stock',
        day: '2025-08-12',
        pay: '2025-09-15',
        rate: 0.05,
        origin: '示範',
      })
    ctx.history[code] = { code, start: first, actions, prices, errors: [], at: 0 }
  })
  return { book, ctx }
}
