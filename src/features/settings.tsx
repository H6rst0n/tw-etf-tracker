import { useEffect, useState, useRef, type ReactNode } from 'react'
import {
  Archive,
  BookOpen,
  ChevronRight,
  Cloud,
  CloudOff,
  Database,
  Download,
  FileUp,
  HardDrive,
  History,
  LockKeyhole,
  RefreshCw,
  Settings2,
  ShieldCheck,
  WalletCards,
} from 'lucide-react'
import { db } from '../storage/db'
import { label, type Decision } from '../storage/book'
import { download } from '../storage/import'
import {
  fileLimit,
  isLocked,
  lockBackup,
  openBackup,
  plainBackup,
  type LockedFile,
} from '../storage/backup'
import { todayTW, unpack, type Book } from '../domain/model'
import { loadGoogle, configId, validClient, driveEnabled } from '../sync/drive'
import { Actions, ErrorText, Modal, Panel, useApp, useJob } from './common'
import type { Desk, Review } from '../storage/desk'

function stamp(ms: number) {
  return new Date(ms).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })
}
export function syncText(d: Desk) {
  if (d.demo) return '示範帳本'
  switch (d.sync) {
    case 'local':
      return '僅存本機'
    case 'busy':
      return '同步中'
    case 'ready':
      return '已同步'
    case 'expired':
      return '需要重新連線'
    case 'failed':
      return '同步失敗'
    case 'offline':
      return '離線中'
    case 'pending':
      return '等待同步'
  }
}
function Setting({
  icon,
  title,
  desc,
  onClick,
  extra,
}: {
  icon: ReactNode
  title: string
  desc: string
  onClick: () => void
  extra?: ReactNode
}) {
  return (
    <button className="settingRow" onClick={onClick}>
      <span className="iconTile">{icon}</span>
      <span className="grow">
        <b>{title}</b>
        <small>{desc}</small>
      </span>
      {extra}
      <ChevronRight size={16} />
    </button>
  )
}
export function Settings() {
  const { desk: d, open, go, real } = useApp()
  const { error, run } = useJob()
  const [leave, confirm] = useState(false)
  const local = d.scope === 'local'
  return (
    <>
      <Panel title="帳本與儲存">
        {d.demo ? (
          <div className="stack">
            <p>
              目前顯示虛構的示範資料。返回自己的帳本即可調整費率與備份。從其他裝置帶來的 JSON
              備份也可以直接還原。
            </p>
            <div className="inline">
              <button className="btn primary fit" onClick={real}>
                回到我的帳本
              </button>
              <button className="btn ghost fit" onClick={() => open({ type: 'backup' })}>
                還原自己的帳本
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="cloudPanel">
              <span className="iconTile">{local ? <HardDrive size={21} /> : <Cloud size={21} />}</span>
              <div className="grow">
                <h3>
                  {local ? '本機帳本' : 'Google Drive'} · {syncText(d)}
                </h3>
                <p>
                  {local
                    ? '資料保存在這部裝置的瀏覽器，清除網站資料會一併移除。'
                    : (d.lastSync ? '上次成功 ' + stamp(d.lastSync) : '尚未完成同步') +
                      ' · ' +
                      d.pending +
                      ' 筆待同步'}
                </p>
              </div>
              {driveEnabled() ? (
                <button
                  className="btn primary"
                  disabled={d.sync === 'busy'}
                  onClick={() =>
                    local || d.sync === 'expired' ? open({ type: 'connect' }) : void d.syncNow()
                  }
                >
                  {local ? '連結 Google Drive' : d.sync === 'expired' ? '重新連線' : '立即同步'}
                </button>
              ) : (
                <button className="btn primary" onClick={() => open({ type: 'backup' })}>
                  備份帳本
                </button>
              )}
            </div>
            {!driveEnabled() && (
              <small>目前使用本機模式。若要換裝置，先在這裡下載備份，再到另一部裝置還原。</small>
            )}
            {!local &&
              (leave ? (
                <div className="stack">
                  <p>
                    將切回這部裝置原本的本機帳本。這個 Google 帳本和 {d.pending}{' '}
                    筆待傳變更會保留在此瀏覽器，重新連結原帳號就能繼續。
                  </p>
                  <div className="inline">
                    <button className="btn ghost" onClick={() => confirm(false)}>
                      取消
                    </button>
                    <button
                      className="btn primary"
                      onClick={() =>
                        void run(async () => {
                          await d.disconnect()
                          confirm(false)
                        })
                      }
                    >
                      確定切回本機
                    </button>
                  </div>
                </div>
              ) : (
                <button className="link" onClick={() => confirm(true)}>
                  停止同步並切回本機帳本
                </button>
              ))}
            <Setting
              icon={<Archive size={19} />}
              title="備份與還原"
              desc="下載獨立備份，從 JSON 檔或本機舊版本復原。"
              onClick={() => open({ type: 'backup' })}
            />
            <Setting
              icon={<Settings2 size={19} />}
              title="交易費率"
              desc={
                '手續費實付 ' +
                d.fees.discount +
                '% · 整股最低 ' +
                d.fees.minimum +
                ' 元 · 零股最低 ' +
                d.fees.odd +
                ' 元'
              }
              onClick={() => open({ type: 'fees' })}
            />
            <Setting
              icon={<Database size={19} />}
              title="歷史股價與股利"
              desc={
                d.consent
                  ? '已啟用 FinMind 自動查詢，可在此停用及清除快取。'
                  : '尚未啟用，僅依本機紀錄和公開盤後行情計算。'
              }
              onClick={() => open({ type: 'consent' })}
            />
            <ErrorText text={error} />
          </>
        )}
      </Panel>
      <Panel title="行情與使用說明">
        <Setting
          icon={<History size={19} />}
          title="行情狀態與資料缺漏"
          desc={
            d.demo
              ? '示範行情僅供操作體驗。'
              : '上市 ' +
                (d.ctx.market.twse || '待更新') +
                ' · 上櫃 ' +
                (d.ctx.market.tpex || '待更新') +
                ' · 興櫃 ' +
                (d.ctx.market.esb || '待更新')
          }
          onClick={() => open({ type: 'issues' })}
        />
        <Setting
          icon={<BookOpen size={19} />}
          title="計算方式與資料來源"
          desc="成本、股利、費稅與報酬率的計算規則。"
          onClick={() => open({ type: 'info' })}
        />
        {!d.demo && (
          <Setting
            icon={<WalletCards size={19} />}
            title="查看示範帳本"
            desc="體驗一份含交易、股利和分割的虛構帳本。"
            onClick={() => {
              d.showDemo()
              go('home')
            }}
          />
        )}
        <a className="link" href="./privacy.html" target="_blank" rel="noopener noreferrer">
          <ShieldCheck size={16} />
          隱私與資料使用說明
        </a>
      </Panel>
    </>
  )
}
export function ConsentDialog() {
  const { desk: d, close } = useApp(),
    { error, saving, run } = useJob()
  const previous = d.consent
  function choose(value: boolean) {
    void run(async () => {
      await d.chooseConsent(value)
      close()
      d.notify(value ? '已啟用自動查詢' : '已停用歷史查詢，手動資料仍保留。')
    })
  }
  const cancel = () => {
    if (previous == null) choose(false)
    else close()
  }
  return (
    <Modal
      title={previous ? '停用自動查詢？' : '自動查詢歷史股價與股利？'}
      sub="資料使用選擇"
      close={cancel}
    >
      <div className="stack">
        <p>
          允許後，瀏覽器會依股票代號向 FinMind
          查詢歷史行情、股利與分割，並確認是否曾在興櫃交易。以後新增交易和開啟網站時會自動更新。
        </p>
        <div className="notice">
          <ShieldCheck size={18} />
          <span>
            FinMind 可看見股票代號、查詢年份範圍和連線
            IP，可能由此推測你關注的標的。買賣日期、股數、成交價、損益和 Google 帳號不會傳給 FinMind。
          </span>
        </div>
        <p>
          {previous
            ? '停用後會清除這部裝置上的歷史行情快取，保留你的交易與手動修正。'
            : '也可以先手動記帳，日後從「設定與資料」啟用。歷史查詢同意適用於這個瀏覽器的各帳本。'}
        </p>
        <ErrorText text={error} />
        <footer className="actions">
          <button className="btn ghost" disabled={saving} onClick={cancel}>
            {previous ? '取消' : '先不用'}
          </button>
          <button className="btn primary" disabled={saving} onClick={() => choose(!previous)}>
            {previous ? '停用並清除快取' : '同意並自動查詢'}
          </button>
        </footer>
      </div>
    </Modal>
  )
}
export function IssuesDialog({ report }: { report?: Desk['report'] }) {
  const { desk: d, close, open } = useApp()
  const focus = report ?? d.report
  const problems = [...focus.issues, ...focus.notices]
  return (
    <Modal title="行情與待核對項目" close={close}>
      <div className="stack">
        <div className="receipt">
          <div>
            <span>上市收盤</span>
            <b>{d.ctx.market.twse || '尚未取得'}</b>
          </div>
          <div>
            <span>上櫃收盤</span>
            <b>{d.ctx.market.tpex || '尚未取得'}</b>
          </div>
          {!d.demo && (
            <div>
              <span>興櫃日均價</span>
              <b>{d.ctx.market.esb || '尚未取得'}</b>
            </div>
          )}
        </div>
        {!d.demo && <ErrorText text={d.marketError} />}
        {!d.demo && !d.consent && (
          <button className="link" onClick={() => open({ type: 'consent' })}>
            啟用歷史股價與股利自動查詢 <ChevronRight size={14} />
          </button>
        )}
        {d.items
          .filter((l) => !report || report.rows.some((r) => r.code === l.code))
          .map((l) => {
            const related = problems.filter((p) => p.startsWith(l.code + ' '))
            const issue = l.events.find((i) => !i.action.ignore && i.issue)
            const date = d.ctx.history[l.code]?.at
            return (
              <div className="issue" key={l.code}>
                <div className="between">
                  <b>
                    {l.code} · {l.start} 起
                  </b>
                  {!d.demo && (
                    <button
                      className="link"
                      onClick={() =>
                        open({
                          type: 'event',
                          income: issue,
                          code: l.code,
                          kind: related.some((p) => p.includes('行情') || p.includes('收盤價'))
                            ? 'price'
                            : undefined,
                        })
                      }
                    >
                      {issue ? '核對事件' : '補登'}
                    </button>
                  )}
                </div>
                <small>
                  {d.demo ? '模擬資料' : date ? '歷史查詢 ' + stamp(date) : '未查詢歷史資料'} · 估值{' '}
                  {l.prices.at(-1)?.date ?? '待補'}
                </small>
                {related.map((s) => (
                  <p className="attention" key={s}>
                    {s.slice(l.code.length + 1)}
                  </p>
                ))}
              </div>
            )
          })}
        {!problems.length && <p>目前沒有偵測到缺漏，實際配發請以公告和對帳單為準。</p>}
        {!d.demo && (
          <button
            className="btn primary"
            disabled={!!d.progress}
            onClick={() => {
              d.refresh()
              close()
              d.notify('正在重新查詢可用的行情資料')
            }}
          >
            <RefreshCw size={16} />
            {d.progress || '重新查詢'}
          </button>
        )}
      </div>
    </Modal>
  )
}
export function InfoDialog() {
  const { close } = useApp()
  return (
    <Modal title="計算方式與資料來源" close={close}>
      <article className="prose">
        <h3>持股與價差</h3>
        <p>
          以移動平均成本法記帳。買進時把成交金額和費用加進持股成本。賣出淨收入減去賣出股數的平均成本，就是已實現損益。未實現損益是持股市值減去剩餘成本。
        </p>
        <h3>配息、配股和分割</h3>
        <p>
          以除權息日前的持股計算資格。現金依入帳日列計，未修正的金額依每股配發額乘上股數，估至整元。股票股利增加股數，總成本維持不變，價值已反映在市值。分割調整股數及均價，畸零折現單列。
        </p>
        <h3>期間損益</h3>
        <p>
          期末市值減期初市值，再加賣出淨收入、入帳現金股息和畸零折現，扣除含費買進支出。期初採起日前、期末採截止日或之前的最近有效行情。未計交割帳戶中的閒置現金。
        </p>
        <h3>興櫃日均價</h3>
        <p>
          上市及上櫃以收盤價估值。興櫃沒有收盤價，採盤後公布的當日加權平均成交價。查詢歷史時可從下一個興櫃交易日的前日均價回推。遇到轉上市櫃或無法核對的資料，可至「股息與配股」補登。
        </p>
        <h3>年化與期間報酬率</h3>
        <p>
          依各筆資金進出日期用{' '}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://support.microsoft.com/zh-tw/excel/functions/xirr-function"
          >
            XIRR
          </a>{' '}
          計算，以 365
          天年化，依實際天數換回期間報酬。持有未滿一年只顯示期間報酬。無法可靠估值或沒有唯一有效解時顯示「—」。
        </p>
        <h3>行情與股利資料</h3>
        <p>
          臺灣證券交易所{' '}
          <a href="https://data.gov.tw/dataset/11549" target="_blank" rel="noreferrer">
            上市日成交資訊
          </a>{' '}
          與證券櫃檯買賣中心{' '}
          <a href="https://data.gov.tw/dataset/11371" target="_blank" rel="noreferrer">
            上櫃收盤行情
          </a>
          、
          <a href="https://data.gov.tw/dataset/11747" target="_blank" rel="noreferrer">
            興櫃股票當日行情表
          </a>
          ，依{' '}
          <a href="https://data.gov.tw/license" target="_blank" rel="noreferrer">
            政府資料開放授權條款
          </a>{' '}
          整理。歷史資料來自{' '}
          <a href="https://finmind.github.io/" target="_blank" rel="noreferrer">
            FinMind
          </a>
          ，部分分割依交易所公告補充。
        </p>
        <p>
          網站免費供非商業用途，資料可能延遲或有缺漏。費稅與股利為估算值，請以券商明細和發行單位公告核對。本工具僅供個人記帳參考。
        </p>
        <a href="./privacy.html" target="_blank" rel="noreferrer">
          隱私與資料使用說明
        </a>
      </article>
    </Modal>
  )
}
export function ConnectDialog() {
  const { desk: d, close } = useApp(),
    job = useJob()
  const [id, edit] = useState(d.oauthId)
  const [ready, loaded] = useState(false),
    [failed, fail] = useState('')
  const [retry, bump] = useState(0)
  const enabled = validClient(d.oauthId)
  const reconnect = d.scope !== 'local'
  useEffect(() => {
    if (!enabled) return
    let active = true
    loaded(false)
    fail('')
    void loadGoogle()
      .then(() => {
        if (active) loaded(true)
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [d.oauthId, enabled, retry])
  return (
    <Modal title={reconnect ? 'Google Drive 同步暫停' : '連結 Google Drive'} close={close}>
      <div className="stack">
        <div className="notice">
          {reconnect ? <CloudOff size={20} /> : <Cloud size={20} />}
          <span>
            {reconnect
              ? '紀錄已儲存在此裝置，還有 ' +
                d.pending +
                ' 筆待同步。請選擇原本的 Google 帳號，完成授權後會自動補傳。'
              : '使用你自己 Google Drive 的應用程式專用資料夾。只要求辨識帳號及讀寫本工具專用資料的權限。'}
          </span>
        </div>
        {!reconnect && (
          <p>
            第一次連結時會比對資料。遇到重複或有差異的交易，會先請你確認。這部裝置的本機帳本也會保留。
          </p>
        )}
        {enabled && (
          <p>
            網頁開啟、網路和授權正常時自動同步。授權失效後會在站內提醒。按下連線按鈕時才會開啟 Google
            視窗。
          </p>
        )}
        {!enabled && (
          <div className="notice warn">
            這個網站尚未設定 Google 用戶端。你仍可使用本機帳本和備份，無須提供密碼。
          </div>
        )}
        {!configId && !reconnect && (
          <details className="extras">
            <summary>
              自架網站的用戶端設定 <ChevronRight size={16} />
            </summary>
            <div className="stack">
              <small>
                限網站管理者設定公開 Web Client ID。來源為 {location.origin}
                ，此設定僅保存在本瀏覽器。請勿貼入任何私密金鑰。
              </small>
              <label>
                Google 用戶端 ID
                <input
                  value={id}
                  placeholder="…apps.googleusercontent.com"
                  onChange={(e) => edit(e.target.value.trim())}
                />
              </label>
              <button
                className="btn ghost"
                disabled={job.saving || !validClient(id)}
                onClick={() =>
                  void job.run(async () => {
                    await d.setOAuth(id)
                  })
                }
              >
                套用設定
              </button>
            </div>
          </details>
        )}
        <ErrorText text={job.error || failed} />
        <footer className="actions">
          <button className="btn ghost" onClick={close}>
            {reconnect ? '稍後' : '關閉視窗'}
          </button>
          {failed ? (
            <button className="btn primary" onClick={() => bump((n) => n + 1)}>
              重試
            </button>
          ) : (
            enabled && (
              <button
                className="btn primary"
                disabled={!ready || d.sync === 'busy'}
                onClick={() => {
                  close()
                  void d.connect()
                }}
              >
                {!ready ? '載入中…' : reconnect ? '重新連線' : '使用 Google 連線'}
              </button>
            )
          )}
        </footer>
      </div>
    </Modal>
  )
}
export function ReviewDialog({ review: r }: { review: Review }) {
  const [choices, choose] = useState<Record<string, Decision>>({})
  const p = r.preview
  const dismiss = () => r.finish(null)
  const ready = p.conflicts.every((c) => Object.hasOwn(choices, c.key))
  return (
    <Modal
      title={r.right === '備份' ? '還原預覽' : '合併預覽'}
      sub={r.left + ' 與 ' + r.right}
      wide
      close={dismiss}
    >
      <div className="stack">
        <div className="notice">
          原有 {p.before} 筆，新增 {p.add} 筆，版本更新 {p.change} 筆，需核對 {p.conflicts.length}{' '}
          筆。只在確認後寫入，並保留原版本。
        </div>
        {p.conflicts.map((c, i) => (
          <fieldset className="match" key={c.key}>
            <legend>
              {i + 1} · {c.duplicate ? '相似交易，可能為兩次成交' : '同一紀錄的內容不同'}
            </legend>
            {(['local', 'remote', 'both'] as const).map((k) =>
              k === 'both' && !c.duplicate ? null : (
                <label className="check" key={k}>
                  <input
                    type="radio"
                    name={'choice' + i}
                    checked={choices[c.key] === k}
                    onChange={() => choose({ ...choices, [c.key]: k })}
                  />
                  <span>
                    <b>{k === 'both' ? '兩筆都保留' : k === 'local' ? r.left : r.right}</b>
                    {k !== 'both' && <small>{label(c[k].data)}</small>}
                  </span>
                </label>
              ),
            )}
          </fieldset>
        ))}
        {!p.conflicts.length && <p>沒有需要個別選擇的紀錄。保留現有的獨立交易，並依版本合併。</p>}
        {r.keepSeparate && (
          <div className="notice">
            確認合併會將這部裝置的本機紀錄同步到剛選擇的 Google
            帳號。也可以選擇「只開啟雲端帳本」，保留本機紀錄，兩邊分開。
          </div>
        )}
        <Actions
          extra={
            r.keepSeparate ? (
              <button className="link push" onClick={r.keepSeparate}>
                只開啟雲端帳本
              </button>
            ) : null
          }
          label="確認合併"
          disabled={!ready}
          onSave={() => r.finish(choices)}
          secondary={dismiss}
        />
      </div>
    </Modal>
  )
}
export function BackupDialog() {
  const { desk: d, close } = useApp()
  const file = useRef<HTMLInputElement>(null)
  const pass = useRef<HTMLInputElement>(null)
  const twice = useRef<HTMLInputElement>(null)
  const [locked, setLocked] = useState<LockedFile | null>(null)
  const [protect, setProtect] = useState(false)
  const [copies, set] = useState<{ id?: number; at: number; book: Book }[]>([])
  const { run, saving, error, setError } = useJob()
  useEffect(() => {
    void db.copies.where('scope').equals(d.scope).reverse().toArray().then(set)
  }, [d.scope])
  const restore = (value: unknown) =>
    void run(async () => {
      await d.restore(value)
      close()
    })
  if (locked || protect)
    return (
      <Modal title={locked ? '開啟加密備份' : '下載加密備份'} close={close}>
        <form
          className="stack"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              const password = pass.current?.value || ''
              if (locked) {
                const raw = await openBackup(locked, password)
                if (pass.current) pass.current.value = ''
                await d.restore(raw)
                close()
                return
              }
              if (password !== twice.current?.value) throw Error('兩次輸入的備份密碼不同。')
              const value = await lockBackup(d.book, password)
              download(
                '存股日誌-' + todayTW() + '-加密-v1.json',
                JSON.stringify(value),
                'application/json',
              )
              setProtect(false)
              d.notify('已產生加密備份，請分開保管檔案和密碼。')
            })
          }}
        >
          <p>
            {locked
              ? '輸入匯出時設定的密碼，解密後會先顯示合併預覽。'
              : '請使用至少 12 個字元的獨立密碼。這個密碼只保護下載的檔案，瀏覽器內的帳本不會上鎖。'}
          </p>
          <label>
            備份密碼
            <input type="password" ref={pass} required maxLength={256} autoComplete="new-password" />
          </label>
          {!locked && (
            <label>
              再輸入一次
              <input type="password" ref={twice} required maxLength={256} autoComplete="new-password" />
            </label>
          )}
          <small>
            密碼只在裝置上使用，網站不會保存。密碼遺失就無法開啟這份備份。請勿使用
            Google、券商或銀行密碼。
          </small>
          <ErrorText text={error} />
          <footer className="actions">
            <button
              type="button"
              className="btn ghost"
              disabled={saving}
              onClick={() => {
                setLocked(null)
                setProtect(false)
                setError('')
              }}
            >
              返回
            </button>
            <button type="submit" className="btn primary" disabled={saving}>
              {saving ? '處理中…' : locked ? '解密並預覽' : '建立加密備份'}
            </button>
          </footer>
        </form>
      </Modal>
    )
  return (
    <Modal title="備份與還原" close={close}>
      <div className="stack">
        <p>
          JSON 包含目前的交易、費率和手動修正。沒有 Google
          憑證或第三方行情。一般備份可直接讀取，若需透過雲端或其他裝置傳送，建議選擇加密備份。
        </p>
        <button
          className="btn primary"
          disabled={saving}
          onClick={() =>
            void run(async () => {
              download('存股日誌-' + todayTW() + '-v1.json', plainBackup(d.book), 'application/json')
            })
          }
        >
          <Download size={17} />
          下載帳本備份
        </button>
        <button
          className="btn ghost"
          disabled={saving}
          onClick={() => {
            setError('')
            setProtect(true)
          }}
        >
          <LockKeyhole size={17} />
          下載加密備份
        </button>
        <input
          type="file"
          accept=".json"
          ref={file}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f)
              void run(async () => {
                if (f.size > fileLimit) throw Error('備份檔過大，請確認是否為本工具匯出的檔案。')
                let raw
                try {
                  raw = JSON.parse(await f.text())
                } catch {
                  throw Error('無法讀取備份檔，請確認檔案格式。')
                }
                if (isLocked(raw)) {
                  setLocked(raw)
                  return
                }
                if (f.size > 20 * 1024 * 1024) throw Error('一般備份檔需小於 20 MB')
                await d.restore(raw)
                close()
              })
          }}
        />
        <button className="btn ghost" disabled={saving} onClick={() => file.current?.click()}>
          <FileUp size={16} />從 JSON 檔還原
        </button>
        <ErrorText text={error} />
        <h3>本機舊版本</h3>
        <p className="minor">
          保留最近五次異動前的副本。還原時會先比對，讓你選擇不同的版本，仍會保留其他獨立交易。
        </p>
        {copies.length ? (
          copies.map((c) => (
            <button key={c.id} className="settingRow" onClick={() => restore(c.book)}>
              <span className="grow">
                {stamp(c.at)}
                <small>{unpack(c.book).trades.length} 筆交易</small>
              </span>
              <span>預覽</span>
              <ChevronRight size={16} />
            </button>
          ))
        ) : (
          <small>尚無舊版本</small>
        )}
      </div>
    </Modal>
  )
}
