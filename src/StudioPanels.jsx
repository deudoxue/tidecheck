import { useState } from 'preact/compat'
import { Archive, Download, Trash2 } from 'lucide-preact'
import { stamp } from './analytics.js'
import { download } from './report.js'
import { compareReadings, reading, readReports, reportLimit, saveReading, writeReports } from './studioHistory.js'

export function Editor({ base, draft, change }) {
  const { preview, posts } = base
  const hidden = draft?.hidden ?? []
  function toggle(name) {
    change({ ...draft, hidden: hidden.includes(name) ? hidden.filter((value) => value !== name) : [...hidden, name] })
  }
  return (
    <div className="studio-box">
      <label className="studio-field">
        Headline
        <input maxLength={72} placeholder={posts ? 'Optional opening line' : preview.headline}
          value={draft?.headline ?? (posts ? '' : preview.headline)}
          onInput={(event) => change({ ...draft, headline: event.currentTarget.value })} />
      </label>
      <label className="studio-field">
        Body
        <textarea maxLength={1600} placeholder={posts ? 'Optional opening commentary' : preview.summary}
          value={draft?.body ?? (posts ? '' : preview.summary)}
          onInput={(event) => change({ ...draft, body: event.currentTarget.value })} />
      </label>
      <fieldset>
        <legend>Insight sections</legend>
        <div className="studio-choices">
          {preview.sections.map(([name]) => (
            <label key={name}>
              <input type="checkbox" checked={!hidden.includes(name)} onChange={() => toggle(name)} />
              {name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="studio-tools">
        <p className="share-hint">{posts ? 'Your opening posts precede the figures.' : 'Clear a field to use the generated text.'} Edits apply to this format until you close Studio. Coverage and sources stay attached.</p>
        <button className="secondary" disabled={!draft} onClick={() => change(null)}>Reset edits</button>
      </div>
    </div>
  )
}

function Comparison({ saved, latest }) {
  const { note, rows } = compareReadings(saved, latest)
  return (
    <div className="studio-compare">
      <strong>Saved vs latest</strong>
      {rows && (
        <>
          <p className="report-notes">{saved.daily ? 'UTC closes' : 'Quotes fetched'}: {stamp(saved.asOf)} → {stamp(latest.asOf)}</p>
          <div tabIndex="0" role="region" aria-label="Comparison figures">
            <table aria-label="Saved report compared with latest">
              <thead><tr><th scope="col">Metric</th><th scope="col">Saved</th><th scope="col">Latest</th><th scope="col">Change</th></tr></thead>
              <tbody>
                {rows.map(([name, before, now, delta]) => (
                  <tr key={name}><th scope="row">{name}</th><td>{before}</td><td>{now}</td><td>{delta}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="report-notes">{note}</p>
    </div>
  )
}

function loadReports() {
  try {
    return { entries: readReports(localStorage) }
  } catch {
    return { entries: [], message: 'Cannot read report history. Check browser storage permissions or clear this history.' }
  }
}

export function ReportHistory({ edition, data }) {
  const [{ entries, message }, update] = useState(loadReports)
  const [index, select] = useState(0)
  const saved = entries[index]
  function modify(action) {
    if (action === 'clear' && !confirm('Delete all saved reports on this device?')) return
    try {
      // Re-read before writing to retain reports saved in other tabs.
      let next = action === 'clear' ? [] : readReports(localStorage)
      if (action === 'save') next = [saveReading(edition, data), ...next].slice(0, reportLimit)
      if (action === 'delete') next = next.filter((entry) => entry.saved !== saved.saved || entry.text !== saved.text)
      writeReports(localStorage, next)
      select(0)
      update({ entries: next, message: action === 'save' ? 'Report saved on this device.' : action === 'clear' ? 'History cleared.' : 'Report deleted.' })
    } catch {
      update({ entries, message: 'History unchanged. Check available space and browser storage permissions.' })
    }
  }
  return (
    <div className="studio-box">
      <div className="studio-tools">
        <p className="share-hint">The latest {reportLimit} saved reports stay in this browser, including edits and any shared basket IDs.</p>
        <button className="primary" onClick={() => modify('save')}><Archive /> Save to history</button>
      </div>
      <div role="status">{message}</div>
      {saved ? (
        <>
          <label className="studio-field">
            Saved report
            <select value={index} onChange={(event) => select(Number(event.currentTarget.value))}>
              {entries.map((entry, i) => (
                <option key={`${entry.saved}-${i}`} value={i}>{stamp(entry.saved)} · {entry.format} · {entry.title} · {entry.headline}</option>
              ))}
            </select>
          </label>
          <details key={index}>
            <summary>Review saved text · {saved.headline}</summary>
            <p className="studio-saved" tabIndex="0">{saved.text}</p>
          </details>
          <Comparison saved={saved} latest={reading(edition, data)} />
          <div className="studio-tools">
            <button className="secondary" onClick={() => download(new Blob([saved.text], { type: 'text/plain;charset=utf-8' }), `tidecheck-saved-${saved.saved}.txt`)}>
              <Download /> Saved TXT
            </button>
            <button className="secondary" onClick={() => modify('delete')}><Trash2 /> Delete report</button>
          </div>
        </>
      ) : !message && <p>No reports saved yet. Save this edition to review it against a later reading.</p>}
      {(entries.length > 0 || message) && <button className="studio-clear" onClick={() => modify('clear')}>Clear history</button>}
    </div>
  )
}
