import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'preact/compat'
import { Bell, Check, Pencil, Search, Trash2, X } from 'lucide-preact'
import { sectors } from '../lib/universe.js'
import { Coin } from './Coin.jsx'
import { stamp } from './analytics.js'
import { alertLabel, alertValue, breadthScope, observation } from './alerts.js'
import './command-dialogs.css'

const tabs = ['Tokens', 'Intelligence', 'Maps', 'Sector rotation', 'Liquidity', 'Discover']
const sectorNames = ['All sectors', ...Object.keys(sectors)]

function options({ shortcuts, keys, data, stats, view, dense, tab }, query) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  const list = []
  function add(group, action, name, { value, key, detail, current, tags = '' } = {}) {
    const text = `${group} ${name} ${detail || ''} ${tags}`.toLowerCase()
    if (terms.every((term) => text.includes(term))) {
      list.push({ group, action, name, value, detail, current, key: keys && key })
    }
  }
  for (const [key, action, name] of shortcuts) {
    if (!stats && (action === 'report' || action === 'search')) continue
    if (action === 'period') {
      add('Period', action, name, { key, value: name, current: view.period === name })
    } else {
      const detail = action === 'density' ? (dense ? 'Use comfortable' : 'Use compact') : ''
      const tags = action === 'report' ? 'share export report' : action === 'alerts' ? 'price change breadth' : ''
      add('Actions', action, name, { key, detail, tags })
    }
  }
  for (const name of tabs) add('Workspace', 'tab', name, { value: name, current: tab === name })
  for (const name of sectorNames) add('Sector', 'sector', name, { value: name, current: view.sector === name })
  add('Keyboard', 'keys', `${keys ? 'Disable' : 'Enable'} single-key shortcuts`)
  for (const t of data?.tokens ?? []) {
    add('Tokens', 'token', t.symbol, { value: t.id, detail: t.name, tags: `${t.id} ${t.mint}` })
  }
  return list
}

function Close({ close }) {
  return <button className="icon" aria-label="Close" onClick={close}><X /></button>
}

function Palette(props) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const results = useMemo(() => options(props, query), [props, query])
  const index = Math.min(cursor, results.length - 1)
  const selected = results[index]
  const active = useRef(null)
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [index, query])

  function keydown(event) {
    if (event.nativeEvent.isComposing || !selected || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Enter') {
      event.preventDefault()
      props.choose(selected.action, selected.value)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const step = event.key === 'ArrowUp' ? -1 : 1
      setCursor((index + step + results.length) % results.length)
    }
  }
  return (
    <div className="tc-palette">
      <div className="tc-search">
        <Search />
        <input autoFocus role="combobox" aria-label="Search commands and tokens" autoComplete="off"
          aria-autocomplete="list" aria-expanded="true" aria-controls="tc-results"
          aria-activedescendant={selected ? `tc-command-${index}` : undefined}
          placeholder="Find commands or tokens" value={query} onKeyDown={keydown}
          onChange={(event) => { setQuery(event.target.value); setCursor(0) }} />
        <Close close={props.close} />
      </div>
      <div id="tc-results" role="listbox" aria-label="Commands">
        {results.map((item, i) => (
          <Fragment key={`${item.action}:${item.value ?? ''}`}>
            {item.group !== results[i - 1]?.group && <div className="tc-group" aria-hidden="true">{item.group}</div>}
            <div role="option" ref={index === i ? active : null} id={`tc-command-${i}`}
              aria-selected={index === i} aria-label={`${item.group}: ${item.name} ${item.detail || ''}${item.current ? ', current' : ''}`}
              onMouseMove={() => setCursor(i)} onMouseDown={(event) => event.preventDefault()}
              onClick={() => props.choose(item.action, item.value)}>
              {item.action === 'token' && <Coin id={item.value} />}
              <span>{item.name}</span>
              {item.detail && <small>{item.detail}</small>}
              {item.current && <Check className="accent" />}
              {item.key && <kbd>{item.key}</kbd>}
            </div>
          </Fragment>
        ))}
      </div>
      {!selected && <p className="tc-none" role="status">No matching commands or tokens.</p>}
      <div className="tc-help"><span>↑ ↓ Navigate</span><span>Enter Select</span><span>Esc Close</span></div>
    </div>
  )
}

function AlertEditor({ rule, context, submit, cancel }) {
  const { data, view } = context
  const [metric, setMetric] = useState(rule?.metric ?? 'price')
  const [target, setTarget] = useState(rule?.token ?? '')
  const [up, setUp] = useState(rule?.up ?? true)
  const [level, setLevel] = useState(rule?.level ?? '')
  const input = useRef(null)
  useLayoutEffect(() => {
    if (rule) input.current.focus()
  }, [rule])
  const tokens = data?.tokens ?? []
  const token = target || tokens[0]?.id || ''
  const coin = token === 'solana' ? data?.sol : tokens.find((t) => t.id === token)
  const breadth = metric === 'breadth'
  const scope = breadth ? rule?.scope ?? breadthScope(view) : null
  const symbol = coin?.symbol ?? (token === rule?.token ? rule.symbol : null)
  const draft = breadth ? { metric, scope } : { metric, token, symbol }
  const sample = observation(draft, context)
  const threshold = Number(level)
  const valid = level !== '' && Number.isFinite(threshold) && (
    breadth ? threshold >= 0 && threshold <= 100 && threshold !== (up ? 0 : 100)
      : metric === 'price' ? threshold > 0 : threshold >= -100
  )
  const met = valid && sample && (up ? sample.value >= threshold : sample.value <= threshold)
  function save(event) {
    event.preventDefault()
    submit({ ...draft, id: rule?.id ?? crypto.randomUUID(), up, level: threshold })
    setLevel('')
  }
  return (
    <form className="tc-editor" onSubmit={save}>
      <h3>{rule ? 'Edit alert' : 'New alert'}</h3>
      <label>Metric
        <select value={metric} onChange={(e) => { setMetric(e.target.value); setLevel('') }}>
          <option value="price">Token price</option>
          <option value="change">24h change</option>
          <option value="breadth">Basket breadth</option>
        </select>
      </label>
      {breadth ? (
        <div className="tc-scope">Tokens beating SOL<span>{scope}</span></div>
      ) : (
        <label>Token
          <select value={token} onChange={(e) => setTarget(e.target.value)}>
            {!coin && <option value={token} disabled>{rule?.symbol ?? 'Awaiting prices'}</option>}
            {data?.sol && <option value="solana">SOL · Solana</option>}
            {tokens.map((t) => <option value={t.id} key={t.id}>{t.symbol} · {t.name}</option>)}
          </select>
        </label>
      )}
      <label>Condition
        <select value={up ? 'up' : 'down'} onChange={(e) => setUp(e.target.value === 'up')}>
          <option value="up">Rises to ≥</option>
          <option value="down">Falls to ≤</option>
        </select>
      </label>
      <label>Threshold ({metric === 'price' ? 'USD' : '%'})
        <input type="number" step="any" required ref={input} value={level} aria-describedby="tc-sample"
          placeholder={metric === 'price' ? 'USD price' : 'Percentage'} onChange={(e) => setLevel(e.target.value)} />
      </label>
      <p id="tc-sample" role="status">
        {sample ? `Current: ${alertValue(metric, sample.value)}` : 'Waiting for fresh data in this selection.'}
        {met && ` Already met. Must move ${up ? 'below' : 'above'} first.`}
        {level !== '' && !valid && (breadth ? ' Use a reachable threshold from 0% to 100%.'
          : metric === 'price' ? ' Enter a positive price.' : ' Change cannot be below −100%.')}
      </p>
      <div className="controls">
        {rule && <button className="secondary" type="button" onClick={cancel}>Cancel</button>}
        <button className="primary" disabled={!valid || (!sample && !rule) || (!breadth && !draft.symbol)}>
          {rule ? 'Save alert' : 'Create alert'}
        </button>
      </div>
    </form>
  )
}

function Alerts({ data, stats, view, rules, save, unsaved, close }) {
  const [editing, setEditing] = useState(null)
  const rule = rules.find((r) => r.id === editing)
  const context = { data, stats, view }
  const cancel = () => setEditing(null)
  function submit(next) {
    save(rule ? rules.map((r) => r === rule ? next : r) : [next, ...rules])
    cancel()
  }
  return (
    <div className="tc-alerts">
      <div className="between"><h2><Bell /> Market alerts</h2><Close close={close} /></div>
      <p>Alerts fire once when a fresh update crosses your threshold. Keep this tab open and active. Breadth is checked only in the saved view.</p>
      {unsaved && <p role="alert" className="red">Storage unavailable. Changes last only for this session.</p>}
      <AlertEditor key={rule?.id ?? 'new'} rule={rule} context={context} submit={submit} cancel={cancel} />
      <h3>Alerts on this device · {rules.length}</h3>
      <div aria-live="polite">
        {!rules.length && <p>No alerts yet.</p>}
        {rules.map((r) => {
          const label = alertLabel(r)
          const sample = !r.hit && observation(r, context)
          return (
            <div className="tc-rule" key={r.id}>
              <div>
                <strong>{label}</strong>
                {r.scope && <p>{r.scope}</p>}
                {r.hit ? <p className="benchmark">Triggered at {alertValue(r.metric, r.hit.value)} · {stamp(r.hit.time)}</p>
                  : sample ? <p>Armed · Current {alertValue(r.metric, sample.value)}</p>
                    : <p>{r.scope && r.scope !== breadthScope(view) ? 'Paused · Open this selection to resume' : 'Waiting for fresh data'}</p>}
              </div>
              <div className="controls">
                {r.hit && <button className="secondary" aria-label={`Rearm ${label}`}
                  onClick={() => save(rules.map((item) => item === r ? { ...r, hit: null } : item))}>Rearm</button>}
                <button className="icon" aria-label={`Edit ${label}`} onClick={() => setEditing(r.id)}><Pencil /></button>
                <button className="icon" aria-label={`Delete ${label}`} onClick={() => save(rules.filter((item) => item !== r))}><Trash2 /></button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function CommandDialogs(props) {
  return props.mode === 'palette' ? <Palette {...props} /> : <Alerts {...props} />
}
