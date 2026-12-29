import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type Book,
  type Entry,
  type Action,
  type History,
  type Context,
  todayTW,
  blank,
  unpack,
  EMPTY_MARKET,
  id,
} from '../domain/model'
import { ledgers, performance, earliest } from '../domain/engine'
import {
  getSetting,
  setSetting,
  read,
  save,
  quoteCache,
  historyFor,
  stopHistory,
  storeHistoryIfAllowed,
} from './db'
import {
  compare,
  previewBackup,
  resolve,
  parseBook,
  replace,
  signature,
  tradeProblems,
  type Decision,
  type Preview,
} from './book'
import { sample } from '../demo'
import { fetchHistory, getMarket, needsHistory } from '../market/feeds'
import {
  authorize,
  configId,
  localPreview,
  driveEnabled,
  Drive,
  Expired,
  syncDrive,
} from '../sync/drive'

export type Review = {
  preview: Preview
  left: string
  right: string
  keepSeparate?: () => void
  finish: (x: Record<string, Decision> | null) => void
}
type Active = { scope: string; book: Book }
export type SyncState = 'local' | 'offline' | 'expired' | 'busy' | 'ready' | 'failed' | 'pending'
export function useDesk() {
  const [active, setActive] = useState<Active>({ scope: 'local', book: blank() })
  const [ready, setReady] = useState(false),
    [fatal, setFatal] = useState('')
  const [stamp, setStamp] = useState<string[]>([])
  const [demo, setDemo] = useState(false),
    [askHistory, setAskHistory] = useState(false)
  const [consent, enableConsent] = useState<boolean | null>(null)
  const [hist, setHist] = useState<Record<string, History>>({})
  const [market, setMarket] = useState(EMPTY_MARKET)
  const [today, setToday] = useState(todayTW)
  const [progress, setProgress] = useState(''),
    [refresh, rerun] = useState(0)
  const [marketError, setMarketError] = useState('')
  const [review, showReview] = useState<Review | null>(null)
  const [sync, status] = useState<SyncState>('local'),
    [lastSync, setLastSync] = useState(0)
  const [message, note] = useState(''),
    [oauthId, setOauthId] = useState(configId)
  const [bump, tick] = useState(0)
  const reference = useRef(active),
    drive = useRef<Drive | null>(null),
    busy = useRef(false)
  const init = useRef(false),
    lastRefresh = useRef(0)
  const notify = (msg: string) => note(msg)
  const apply = (next: Active) => {
    reference.current = next
    setActive(next)
  }
  const historyCtl = useRef<AbortController | null>(null)
  const privacyChannel = useRef<BroadcastChannel | null>(null)
  const stopQueries = () => {
    historyCtl.current?.abort()
    setHist({})
    setProgress('')
    enableConsent(false)
    setAskHistory(false)
  }
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('tw-etf-tracker:stop-history')
    privacyChannel.current = channel
    // Only accept revocation. Another tab can never grant consent by message.
    channel.onmessage = (event) => {
      if (event.data === 'stop') stopQueries()
    }
    return () => {
      privacyChannel.current = null
      channel.close()
    }
  }, [])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => note(''), 5500)
    return () => clearTimeout(timer)
  }, [message])
  const loadQuotes = async () => {
    try {
      const m = await getMarket()
      setMarket(m)
      setMarketError('')
      await setSetting('quotes', m)
    } catch {
      setMarketError('行情更新失敗，已保留可用資料。')
    }
  }
  useEffect(() => {
    if (init.current) return
    init.current = true
    void (async () => {
      try {
        const scope = await getSetting('active', 'local')
        const book = await read(scope)
        apply({ scope, book })
        const cache = await quoteCache()
        if (cache) setMarket(cache)
        const approved = await getSetting<boolean | null>('consent', null)
        enableConsent(approved)
        if (approved) setHist(await historyFor(unpack(book).codes))
        if (approved == null && unpack(book).codes.length) setAskHistory(true)
        const empty = !book.records.length && scope === 'local'
        setDemo(empty && !(await getSetting('started', false)))
        setOauthId(configId || (localPreview() ? await getSetting('oauthId', '') : ''))
        if (scope !== 'local') {
          setStamp(await getSetting<string[]>('stamp:' + scope, []))
          status(driveEnabled() ? 'expired' : 'local')
          setLastSync(await getSetting('last:' + scope, 0))
        }
        setReady(true)
        void loadQuotes()
      } catch {
        setFatal('無法開啟本機帳本。請允許網站儲存資料，或改用一般瀏覽視窗。')
      }
    })()
  }, [])
  const start = () => {
    setDemo(false)
    void setSetting('started', true)
  }
  const demoModel = useMemo(() => sample(), [])
  const book = demo ? demoModel.book : active.book
  const ctx = useMemo<Context>(
    () => (demo ? demoModel.ctx : { today, consent: !!consent, market, history: hist }),
    [demo, today, consent, market, hist, demoModel],
  )
  const info = useMemo(() => unpack(book), [book])
  const items = useMemo(() => ledgers(book, ctx), [book, ctx])
  const first = earliest(items, ctx.today)
  const report = useMemo(
    () => performance(items, { from: first, to: ctx.today }),
    [items, first, ctx.today],
  )
  const codes = info.codes.join(',')
  const earliestDates = items.map((l) => l.start).join(',')
  const currentScope = active.scope
  useEffect(() => {
    if (!ready || !consent || demo) return
    const ctl = new AbortController()
    historyCtl.current = ctl
    const ids = codes ? codes.split(',') : []
    const starts = earliestDates.split(',')
    const force = refresh > lastRefresh.current
    lastRefresh.current = refresh
    void (async () => {
      const existing = await historyFor(ids)
      if (ctl.signal.aborted) return
      setHist(existing)
      const list = ids.filter((code, i) => force || needsHistory(existing[code], starts[i]))
      let done = 0
      for (const code of list) {
        if (!(await getSetting('consent', false))) {
          if (!ctl.signal.aborted) stopQueries()
          return
        }
        if (ctl.signal.aborted) return
        setProgress('更新 ' + code + ' · ' + ++done + '/' + list.length)
        const h = await fetchHistory(
          code,
          existing[code],
          ctl.signal,
          starts[ids.indexOf(code)],
          market.quotes[code],
        )
        if (ctl.signal.aborted) return
        if (!(await storeHistoryIfAllowed(h))) {
          if (!ctl.signal.aborted) stopQueries()
          return
        }
        if (!ctl.signal.aborted) setHist((prev) => ({ ...prev, [code]: h }))
      }
    })()
      .catch(() => {
        if (!ctl.signal.aborted) notify('歷史資料暫時無法更新，請稍後重試。')
      })
      .finally(() => {
        if (!ctl.signal.aborted) setProgress('')
      })
    return () => {
      ctl.abort()
      setProgress('')
    }
  }, [codes, earliestDates, refresh, ready, consent, demo, today, currentScope, bump])
  async function chooseConsent(value: boolean) {
    if (!value) {
      stopQueries()
      await stopHistory()
      privacyChannel.current?.postMessage('stop')
      return
    }
    await setSetting('consent', value)
    enableConsent(value)
    setAskHistory(false)
  }
  async function commit(next: Book, backup = false, validate = true) {
    if (demo) throw Error('這是獨立示範資料，請先切換至自己的帳本。')
    const a = reference.current
    if (validate) {
      const bad = tradeProblems(ledgers(next, ctx)),
        old = tradeProblems(ledgers(a.book, ctx))
      const added = bad.find((w) => !old.some((o) => o.id === w.id && o.msg === w.msg))
      if (added) throw Error(added.msg)
    }
    await save(a.scope, next, a.book, backup)
    apply({ ...a, book: next })
    void setSetting('started', true)
    if (drive.current) status('pending')
    if (consent === null && unpack(next).codes.length) setAskHistory(true)
  }
  const update = async (entries: Entry[], remove: string[] = [], backup = false) =>
    commit(replace(reference.current.book, entries, remove), backup)
  const ask = (preview: Preview, left: string, right: string) =>
    new Promise<Record<string, Decision>>((ok, fail) => {
      showReview({
        preview,
        left,
        right,
        finish: (answer) => {
          showReview(null)
          if (answer) ok(answer)
          else fail(Error('已取消，原帳本保持不變。'))
        },
      })
    })
  async function restore(raw: unknown) {
    const incoming = parseBook(raw),
      a = reference.current
    const p = previewBackup(a.book, incoming),
      choices = await ask(p, '目前帳本', '備份')
    if (a !== reference.current) throw Error('帳本已更新，請重新比對')
    await commit(resolve(p, choices), true, true)
    notify('已匯入備份，原版本已保存在裝置上。')
  }
  async function syncNow(firstConnect = false) {
    const d = drive.current
    if (!d || busy.current) return
    if (!navigator.onLine) {
      status('offline')
      return
    }
    busy.current = true
    status('busy')
    const a = reference.current
    const run = async () => {
      const target = a.scope === d.scope ? a.book : await read(d.scope)
      const local = a.scope === 'local' && a.book.records.some((r) => r.data) ? a.book : undefined
      async function withLocal(cloud: Book, local: Book) {
        if (signature(cloud) === signature(local)) return cloud
        const preview = compare(cloud, local, true)
        return new Promise<Book>((ok, fail) => {
          showReview({
            preview,
            left: 'Google 帳本',
            right: '本機帳本',
            keepSeparate: () => {
              showReview(null)
              ok(cloud)
            },
            finish: (answer) => {
              showReview(null)
              try {
                if (answer) ok(resolve(preview, answer))
                else fail(Error('已取消，原帳本保持不變。'))
              } catch (e) {
                fail(e)
              }
            },
          })
        })
      }
      const check = async () => {
        if (
          reference.current !== a ||
          drive.current !== d ||
          signature(await read(d.scope)) !== signature(target)
        )
          throw Error('帳本已變動，請再次同步。')
      }
      const merged = await syncDrive(
        d,
        target,
        ask,
        firstConnect && a.scope !== d.scope,
        check,
        local,
        withLocal,
        (candidate) => {
          // Reject impossible combinations of simultaneous sales. A brand new device
          // might not have downloaded the corporate actions for those symbols yet.
          if (!target.records.length || signature(candidate) === signature(target)) return
          const before = tradeProblems(ledgers(target, ctx))
          const problem = tradeProblems(ledgers(candidate, ctx)).find(
            (w) =>
              !before.some((prev) => w.id === prev.id && w.msg === prev.msg) &&
              target.records.some(
                (v) => v.data?.type === 'trade' && w.msg.startsWith(v.data.code + ' '),
              ),
          )
          if (problem) throw Error('合併後有交易需要核對，已保留原帳本。' + problem.msg)
        },
      )
      await check()
      await save(d.scope, merged, target, firstConnect || signature(target) !== signature(merged))
      if (drive.current !== d) return
      await setSetting('active', d.scope)
      apply({ scope: d.scope, book: merged })
      const time = Date.now()
      await setSetting('last:' + d.scope, time)
      setLastSync(time)
      await setSetting(
        'stamp:' + d.scope,
        merged.records.map((r) => r.v),
      )
      setStamp(merged.records.map((r) => r.v))
      status('ready')
      if (firstConnect) notify('已連結 Google Drive，原本機帳本仍保留。')
      if (consent == null && unpack(merged).codes.length) setAskHistory(true)
    }
    try {
      if (navigator.locks) await navigator.locks.request('tw-etf-drive:' + d.scope, run)
      else await run()
    } catch (e) {
      if (d !== drive.current) return
      if (e instanceof Expired || firstConnect) {
        d.close()
        drive.current = null
        status(a.scope === 'local' ? 'local' : 'expired')
      } else status(navigator.onLine ? 'failed' : 'offline')
      notify(e instanceof Error ? e.message : '同步失敗，稍後請重試。')
    } finally {
      busy.current = false
    }
  }
  async function connect() {
    if (!driveEnabled() || demo || busy.current || sync === 'busy') return
    const a = reference.current
    status('busy')
    try {
      const session = await authorize(
        oauthId,
        a.scope.startsWith('google-') ? a.scope.slice(7) : undefined,
      )
      if (a.scope !== reference.current.scope) throw Error('帳本已切換，請重新授權')
      drive.current?.close()
      drive.current = new Drive(session)
      await syncNow(true)
    } catch (e) {
      status(a.scope === 'local' ? 'local' : 'expired')
      notify(e instanceof Error ? e.message : 'Google 授權失敗')
    }
  }
  async function disconnect() {
    if (busy.current) throw Error('請等候目前同步完成')
    drive.current?.close()
    drive.current = null
    await setSetting('active', 'local')
    apply({ scope: 'local', book: await read('local') })
    status('local')
    setLastSync(0)
    setStamp([])
  }

  const pending = useMemo(() => {
    const versions = new Set(stamp)
    return currentScope === 'local' ? 0 : active.book.records.filter((r) => !versions.has(r.v)).length
  }, [active.book, currentScope, stamp])
  useEffect(() => {
    if (!drive.current || demo || sync !== 'pending') return
    const timer = setTimeout(() => void syncNow(), 900)
    return () => clearTimeout(timer)
  })
  const latest = useRef(() => {})
  latest.current = () => {
    if (drive.current && !busy.current && !demo && sync !== 'failed') void syncNow()
    setToday(todayTW())
  }
  useEffect(() => {
    if (!ready) return
    let quoteTime = Date.now()
    const run = () => {
      if (document.hidden) return
      latest.current()
      if (Date.now() - quoteTime > 1800000) {
        quoteTime = Date.now()
        void loadQuotes()
        tick((n) => n + 1)
      }
    }
    const online = () => {
      run()
      void loadQuotes()
      tick((n) => n + 1)
    }
    const offline = () => {
      if (drive.current) status('offline')
    }
    const interval = setInterval(run, 90000)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(interval)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', run)
    }
  }, [ready])
  useEffect(() => {
    if (!ready || demo || !consent) return
    const timer = setInterval(() => {
      if (!document.hidden && !progress) tick((n) => n + 1)
    }, 3600000)
    return () => clearInterval(timer)
  }, [ready, demo, consent, progress])
  return {
    ready,
    fatal,
    demo,
    start,
    showDemo: () => setDemo(true),
    book,
    ctx,
    first,
    items,
    report,
    ...info,
    review,
    askHistory,
    consent,
    chooseConsent,
    progress,
    marketError,
    notify,
    message,
    refresh: () => {
      void loadQuotes()
      rerun((n) => n + 1)
    },
    restore,
    commit,
    update,
    connect,
    disconnect,
    sync,
    syncNow,
    pending,
    lastSync,
    scope: active.scope,
    oauthId,
    setOAuth: async (value: string) => {
      if (!localPreview()) return
      await setSetting('oauthId', value)
      setOauthId(value)
    },
    nextOrder: (day: string) =>
      info.trades.reduce((n, t) => (day === t.day ? Math.max(t.order, n) : n), 0) + 1,
    addPrice: (code: string, day: string, rate: number) =>
      update([
        {
          type: 'event',
          kind: 'price',
          id: code + ':price:' + day,
          code,
          day,
          rate,
          origin: '手動',
        } as Action,
      ]),
    newId: id,
  }
}
export type Desk = ReturnType<typeof useDesk>
