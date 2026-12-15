import { lazy, Suspense, createPortal, useEffect, useLayoutEffect, useRef, useState } from 'preact/compat'
import { Bell, Search, X } from 'lucide-preact'
import { alertLabel, alertValue, checkAlerts } from './alerts.js'
import './commands.css'

const DialogContents = lazy(() => import('./CommandDialogs.jsx'))
const alertKey = 'tideAlerts'
const keyHint = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'
const shortcutsKey = 'tideShortcuts'
const shortcuts = [
  ['/', 'search', 'Search tokens'],
  ['W', 'watchlist', 'Watchlist'],
  ['O', 'overview', 'Market overview'],
  ['A', 'alerts', 'Manage alerts'],
  ['R', 'report', 'Research Studio'],
  ['D', 'density', 'Table density'],
  ['T', 'theme', 'Toggle color theme'],
  ['M', 'method', 'Methodology'],
  ['1', 'period', '24H'],
  ['2', 'period', '7D'],
  ['3', 'period', '30D'],
  ['4', 'period', '90D'],
]

function loadKeys() {
  try {
    return localStorage.getItem(shortcutsKey) !== 'off'
  } catch {
    return true
  }
}

function loadRules() {
  try {
    const saved = JSON.parse(localStorage.getItem(alertKey) || '[]')
    return saved.filter((rule) =>
      rule?.id && ['price', 'change', 'breadth'].includes(rule.metric) && Number.isFinite(rule.level) &&
      (!rule.hit || (Number.isFinite(rule.hit.value) && Number.isFinite(rule.hit.time))),
    )
  } catch {
    return []
  }
}

function CommandDialog({ mode, close, ...props }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return createPortal(
    <dialog className="tc-dialog" ref={ref} aria-label={mode === 'alerts' ? 'Market alerts' : 'Command palette'}
      onCancel={close} onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <Suspense fallback={<div className="tc-loading" role="status">Loading…</div>}>
        <DialogContents mode={mode} close={close} {...props} />
      </Suspense>
    </dialog>, document.body,
  )
}

export function CommandCenter({ data, stats, view, tab, dense, run }) {
  const [mode, setMode] = useState(null)
  const [rules, setRules] = useState(loadRules)
  const [unsaved, setUnsaved] = useState(false)
  const [keys, setKeys] = useState(loadKeys)
  const previous = useRef(new Map())

  function save(next) {
    setRules(next)
    try {
      localStorage.setItem(alertKey, JSON.stringify(next))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }
  useEffect(() => {
    function sync(event) {
      if (event.key === alertKey || event.key === null) setRules(loadRules())
      if (event.key === shortcutsKey || event.key === null) setKeys(loadKeys())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  useEffect(() => {
    if (!rules.length) {
      previous.current.clear()
      return
    }
    const result = checkAlerts(rules, previous.current, { data, stats, view })
    previous.current = result.readings
    if (result.rules !== rules) save(result.rules)
  }, [rules, data, stats, view])

  const unread = rules.filter((rule) => rule.hit?.unread)
  function dismiss() {
    if (unread.length) save(rules.map((r) => r.hit?.unread ? { ...r, hit: { ...r.hit, unread: false } } : r))
  }
  function close() {
    if (mode === 'alerts') dismiss()
    setMode(null)
  }
  function choose(action, value) {
    if (action === 'alerts') return setMode('alerts')
    setMode(null)
    if (action === 'keys') {
      setKeys(!keys)
      try {
        localStorage.setItem(shortcutsKey, keys ? 'off' : 'on')
      } catch {
        // The accessibility preference still applies for this session.
      }
    } else run(action, value)
  }
  function hotkey(event) {
    if (mode || event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey) return
    const { target, ctrlKey, metaKey } = event
    if (target.isContentEditable || target.closest?.('input,textarea,select,[role="textbox"],[role="combobox"]')) return
    const key = event.key.toUpperCase()
    const palette = ctrlKey !== metaKey && key === 'K'
    const shortcut = keys && !ctrlKey && !metaKey && shortcuts.find(([k]) => k === key)
    if ((!palette && !shortcut) || document.querySelector('dialog[open], [aria-modal="true"]')) return
    if (palette) {
      event.preventDefault()
      setMode('palette')
      return
    }
    const [, action, label] = shortcut
    if (!stats && (action === 'report' || action === 'search')) return
    event.preventDefault()
    choose(action, action === 'period' ? label : undefined)
  }
  useLayoutEffect(() => {
    document.addEventListener('keydown', hotkey)
    return () => document.removeEventListener('keydown', hotkey)
  }, [hotkey])

  return (
    <>
      <div className="tc-command-tools">
        <button className="icon tc-launch" aria-label={`Quick search ${keyHint} · Open command palette`} aria-haspopup="dialog"
          title={`Command palette (${keyHint})`} aria-keyshortcuts="Control+K Meta+K" onClick={() => setMode('palette')}>
          <Search aria-hidden="true" /><span>Quick search</span><kbd>{keyHint}</kbd>
        </button>
        <button className="icon tc-bell" aria-label={unread.length ? `Market alerts, ${unread.length} new` : 'Market alerts'}
          title={keys ? 'Market alerts (A)' : 'Market alerts'} aria-haspopup="dialog" onClick={() => setMode('alerts')}>
          <Bell />{unread.length > 0 && <i aria-hidden="true" />}
        </button>
      </div>
      {mode && <CommandDialog key={mode} mode={mode} close={close} choose={choose} keys={keys} shortcuts={shortcuts}
        data={data} stats={stats} view={view} tab={tab} dense={dense} rules={rules} save={save} unsaved={unsaved} />}
      {createPortal(
        <div role="status" className="tc-updates">
          {unread.length > 0 && mode !== 'alerts' && (
            <div className="tc-toast">
              <Bell />
              <button onClick={() => setMode('alerts')}>
                <strong>{unread.length === 1 ? alertLabel(unread[0]) : `${unread.length} alerts triggered`}</strong>
                <span>{unread.length === 1 && `Reached ${alertValue(unread[0].metric, unread[0].hit.value)} · `}Review alerts</span>
              </button>
              <button className="icon" aria-label="Dismiss alert notification" onClick={dismiss}><X /></button>
            </div>
          )}
        </div>, document.body,
      )}
    </>
  )
}
