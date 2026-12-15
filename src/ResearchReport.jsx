import { useLayoutEffect, useMemo, useRef, useState } from 'preact/compat'
import { Code2, Copy, Download, FileText, History, ImageDown, Images, Link2, PencilLine } from 'lucide-preact'
import { stamp } from './analytics.js'
import { cardTemplates, download, drawGraphic, embedCode, reportCSV, reportMarkdown, saveCard, saveSnapshot, saveXCard, timing, xImageSource } from './report.js'
import { formats, prepareEdition, reviseEdition } from './studio.js'
import { Editor, ReportHistory } from './StudioPanels.jsx'
import './research.css'

const studioTools = [['Edit report', PencilLine], ['Social graphic', Images], ['Report history', History]]

function NewsletterChart({ study, data }) {
  const canvas = useRef(null)
  useLayoutEffect(() => {
    drawGraphic(canvas.current, study, data, true)
  }, [study, data])
  return (
    <figure>
      <canvas ref={canvas} role="img" aria-label={`Basket returns against SOL. ${study.summary}`} />
      <figcaption>
        <span>Newsletter chart · 1200 × 675</span>
        <button className="secondary" onClick={() => saveCard(study, data, canvas.current)}>
          <ImageDown /> Chart PNG
        </button>
      </figcaption>
    </figure>
  )
}

function Preview({ edition, data, copy }) {
  const { preview, posts, format } = edition
  if (posts) {
    return (
      <ol aria-label="X thread posts">
        {posts.map((post, i) => (
          <li key={post}>
            <p>{post}</p>
            <button
              className="secondary"
              aria-label={`Copy post ${i + 1}`}
              onClick={() => copy(post, `Post ${i + 1} copied`)}
            >
              <Copy /> Copy post
            </button>
          </li>
        ))}
      </ol>
    )
  }
  return (
    <article aria-label="Report preview">
      <h3>{preview.headline}</h3>
      <p className="studio-body">{preview.summary}</p>
      {format === 'Newsletter' && <NewsletterChart study={preview} data={data} />}
      {preview.sections.map(([name, body]) => (
        <section key={name}>
          <h4>{name}</h4>
          <p>{body}</p>
        </section>
      ))}
      <p className="report-notes">{preview.notes}</p>
      <div className="report-sources">
        <a href="https://www.coingecko.com/en/api/" target="_blank" rel="noreferrer">Powered by CoinGecko API</a>
        {!data.pro && (
          <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">
            On-chain data provided by GeckoTerminal
          </a>
        )}
        {preview.scan.rows.length > 0 && <a href="https://raydium.io" target="_blank" rel="noreferrer">Pool TVL history: Raydium</a>}
      </div>
    </article>
  )
}

export function ResearchReport({ result, data, link, loading, view, liquidity, daily }) {
  const [format, setFormat] = useState(daily ? 'Daily recap' : formats[0])
  const [feedback, setFeedback] = useState(null)
  const [panel, setPanel] = useState(null)
  const [drafts, setDrafts] = useState({})
  const [template, setTemplate] = useState(cardTemplates[0])
  const draft = drafts[format]
  const request = useRef(0)
  const manual = useRef(null)
  const base = useMemo(
    () => prepareEdition({ result, data, link, loading, view, liquidity }, format),
    [result, data, link, loading, view, liquidity, format],
  )
  const edition = useMemo(() => draft && !loading ? reviseEdition(base, data, draft) : base, [base, data, draft, loading])
  const { study, preview, text } = edition
  const showCard = !!edition.posts || panel === 'Social graphic'
  const xPreview = useMemo(
    () => showCard && text ? xImageSource(edition, data, template) : null,
    [showCard, edition, data, template],
  )
  // A permission prompt may outlive a format change or a background data refresh.
  const current = feedback?.edition === edition ? feedback : null
  useLayoutEffect(() => {
    if (current?.value) {
      manual.current.focus()
      manual.current.select()
    }
  }, [current])
  async function copy(value, message) {
    const id = ++request.current
    try {
      await navigator.clipboard.writeText(value)
      if (id === request.current) setFeedback({ edition, message })
    } catch {
      if (id === request.current) setFeedback({ edition, value, message: 'Select the text below and copy it.' })
    }
  }
  async function exportX() {
    const id = ++request.current
    try {
      await saveXCard(xPreview ?? xImageSource(edition, data, template), data.fetched)
    } catch {
      if (id === request.current) setFeedback({ edition, message: 'Could not create the X card. Try the standard PNG instead.' })
    }
  }
  function exportText(value, type, extension) {
    download(new Blob([value], { type: `text/${type};charset=utf-8` }), `tidecheck-${data.fetched}.${extension}`)
  }
  const label = format === 'X thread' ? 'thread' : format === 'Newsletter' ? 'newsletter' : 'report'
  return (
    <div className="research-report">
      <div className="studio-formats" role="group" aria-label="Research format">
        {formats.map((name) => (
          <button key={name} aria-pressed={format === name} onClick={() => setFormat(name)}>
            {name}
          </button>
        ))}
      </div>
      <div className="report-meta">
        <strong>{format === 'Newsletter' ? 'Subject: Tidecheck | ' : ''}{preview.title}</strong>
        <time dateTime={new Date(data.fetched).toISOString()}>{stamp(data.fetched)}</time>
      </div>
      <p className="report-notes"><strong>{study.quality}</strong> · {timing(study.stats)}</p>
      {edition.coverage?.length > 0 && (
        <details className="studio-coverage">
          <summary>Coverage notes · {study.stats.all.total}/{study.selected} returns · {study.reserves}/{study.stats.all.total} reserves · {study.scan.rows.length}/{study.scan.total} pools</summary>
          <p>{edition.coverage.join(' ')}</p>
        </details>
      )}
      {!loading && (
        <>
          <div className="studio-tools" role="group" aria-label="Studio tools">
            {studioTools.map(([name, Icon]) => !(name === 'Social graphic' && edition.posts) && (
              <button className="secondary" key={name} aria-pressed={panel === name} onClick={() => setPanel(panel === name ? null : name)}>
                <Icon /> {name}
              </button>
            ))}
          </div>
          {panel === 'Edit report' && <Editor base={base} draft={draft}
            change={(next) => setDrafts({ ...drafts, [format]: next && { fetched: draft?.fetched ?? data.fetched, ...next } })} />}
          {panel === 'Report history' && <ReportHistory edition={edition} data={data} />}
          {draft && draft.fetched !== data.fetched && <p className="report-notes">Figures refreshed since your edit. Check the wording before sharing.</p>}
          {showCard && (
            <label className="studio-template">
              X card template
              <select value={template} onChange={(event) => setTemplate(event.currentTarget.value)}>
                {cardTemplates.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
          )}
        </>
      )}
      <div className="report-actions">
        <button
          className="primary"
          disabled={!text}
          onClick={() => copy(text, `${label[0].toUpperCase() + label.slice(1)} copied`)}
        >
          <Copy /> Copy {label}
        </button>
        <button className="secondary" onClick={() => copy(edition.link, 'Link copied')}>
          <Link2 /> Copy link
        </button>
        <button className="secondary" onClick={() => copy(embedCode(edition.link), 'Embed code copied')}>
          <Code2 /> Copy embed
        </button>
        <button className="secondary" disabled={!text} onClick={() => saveSnapshot(edition, data)}>
          <Download /> Save snapshot
        </button>
        <button
          className="secondary"
          disabled={!text}
          onClick={() => exportText(text, 'plain', 'txt')}
        >
          <FileText /> TXT
        </button>
        <button className="secondary" disabled={!text} onClick={() => exportText(reportCSV(edition, data), 'csv', 'csv')}>
          <FileText /> CSV
        </button>
        <button className="secondary" disabled={!text} onClick={() => exportText(reportMarkdown(edition, data), 'markdown', 'md')}>
          <FileText /> Markdown
        </button>
        <button className="secondary" disabled={!text} onClick={() => saveCard(preview, data)}>
          <ImageDown /> PNG
        </button>
        <button className="secondary" disabled={!text} onClick={exportX}>
          <ImageDown /> X PNG
        </button>
      </div>
      <p className="share-hint">
        Links and embeds use live data{study.custom ? ' and share your full custom basket' : ''}, not your edits.
        {' '}Snapshots include offline HTML and figures. PNG: 1200 × 675 · X PNG: {template}, 1200 × 630.
        {format === 'X thread' && ' Copy the live link separately to include it in your thread.'}
      </p>
      <div role="status">{current?.message || (loading ? 'Preparing report and checking pool history…' : '')}</div>
      {current?.value && (
        <textarea
          ref={manual}
          aria-label="Copy manually"
          readOnly
          value={current.value}
          onFocus={(e) => e.target.select()}
        />
      )}
      {xPreview && (
        <figure>
          <img src={xPreview} width="1200" height="630" alt={`${template}. ${study.title}. ${preview.headline}. ${study.summary} ${study.quality}.`} />
          <figcaption>X card · {template} · 1200 × 630</figcaption>
        </figure>
      )}
      {!loading && <Preview edition={edition} data={data} copy={copy} />}
    </div>
  )
}
