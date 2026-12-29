import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fetchHistory, parseMarket } from '../src/market/feeds'
import { createLedger, performance, position } from '../src/domain/engine'
import { defaultFees, todayTW, type Trade } from '../src/domain/model'

// Checks the public feeds without cookies, API keys or user data. Never saves third-party rows.
it.skipIf(!process.env.LIVE_CHECK)(
  'public prices and distributions on both markets',
  async () => {
    const market = parseMarket(JSON.parse(readFileSync('public/market.json', 'utf8')))
    const cases = [
      ['0050', '上市', 4140, 4000],
      ['00679B', '上櫃', 1180, 1000],
      ['2330', '上市', 14000, 1000],
      ['6488', '上櫃', 11000, 1000],
      ['3081', '上櫃', 500, 1000],
    ] as const
    for (const [code, exchange, expected, qty] of cases) {
      const trade: Trade = {
        type: 'trade',
        id: 'trial',
        day: '2025-01-02',
        side: 'buy',
        code,
        price: 10,
        fee: 0,
        tax: 0,
        qty: 1000,
        order: 1,
        fixed: defaultFees,
      }
      const hist = await fetchHistory(code, undefined, new AbortController().signal, trade.day)
      const ledger = createLedger(code, [trade], [], {
        market,
        history: { [code]: hist },
        today: todayTW(),
        consent: true,
      })
      const year = performance([ledger], { from: trade.day, to: '2025-12-31' })
      const n = position(ledger, '2025-12-31').qty
      console.info(
        'Cross-check',
        code,
        market.quotes[code]?.exchange,
        n,
        year.cash,
        year.issues,
        year.notices,
      )
      expect.soft(market.quotes[code]?.exchange).toEqual(exchange)
      expect.soft(year.issues).toEqual([])
      expect.soft(n).toBe(qty)
      expect.soft(year.cash).toBe(expected)
      expect.soft(ledger.prices.length).toBeGreaterThan(200)
      if (code === '3081') expect.soft(position(ledger, '2026-07-15').qty).toBe(1100)
      if (code === '6488' || code === '2330') {
        const a = performance([ledger], { from: '2026-01-01', to: '2026-01-31' })
        expect.soft(a.cash).toBe(code === '6488' ? 2000 : 5000)
      }
    }
  },
  400000,
)
