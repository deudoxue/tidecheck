import { pct, rate, stamp, usd } from './analytics.js'
import { chainCredit, marketCredit, parseView, poolCredit } from './research.js'
import { points } from './trends.js'

export function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function escape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

export function embedCode(link) {
  const url = new URL(link)
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Expected a web permalink')
  url.searchParams.set('embed', '1')
  return `<iframe src="${escape(url.href)}" title="Tidecheck: basket vs SOL" width="100%" height="520" style="border:0" loading="lazy"></iframe>`
}

function csvCell(value) {
  if (value == null) return ''
  if (typeof value === 'number') return String(value)
  // Quote every text cell, including embedded record separators. Spreadsheets
  // can evaluate even quoted text as a formula after trimming whitespace.
  let text = String(value).replaceAll('\0', '')
  if (/^[\s\p{Cf}]*[=+\-@＝＋－＠\t\r\n]/u.test(text)) text = "'" + text
  return `"${text.replaceAll('"', '""')}"`
}

export function reportCSV({ study, period, text }, data) {
  const { rows, benchmark, totalReserve, useReserves, times, approximate } = study.stats
  const table = [['Fetched UTC', 'Period', 'Return basis', 'Selected', 'Covered', 'ID', 'Symbol', 'Sector',
    'Quote updated UTC', 'Quote USD', 'Return %', 'SOL %', 'vs SOL pp', 'Reserves USD', 'Weight %',
    'Market source', 'Reserve source', 'Report (first row only)']]
  const fetched = new Date(data.fetched).toISOString()
  const basis = approximate ? 'Window quotes' : `Daily closes to ${stamp(times.at(-1))}`
  for (const row of rows) {
    const weight = useReserves ? (row.reserve ?? 0) / totalReserve : 1 / rows.length
    table.push([fetched, period, basis, study.selected, rows.length, row.id, row.symbol, row.sector,
      row.updated, row.price, row.change, benchmark.at(-1), row.edge, row.reserve, weight * 100,
      marketCredit, data.pro ? marketCredit : chainCredit, row === rows[0] ? text : ''])
  }
  return table.map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

// Allow our own headings and trusted links only. Keep user and provider text
// literal, even when pasted into a Markdown renderer that permits raw HTML.
function literal(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_{}[\]()#!|~]/g, '\\$&').replace(/^[ \t]*([+-]|\d+\.)(?=\s)/gm, '\\$1')
    .replace(/\r\n?|\n/g, '  \n')
}

export function reportMarkdown({ preview, posts, link, format }, data) {
  const { title, headline, quality, summary, sections, notes } = preview
  const lines = [`# ${literal(headline)}`, `Tidecheck · ${literal(title)} · ${stamp(data.fetched)} · ${quality}`]
  if (posts) {
    for (const post of posts) lines.push(literal(post))
  } else {
    lines.push(literal(summary))
    for (const [name, body] of sections) lines.push(`## ${literal(name)}`, literal(body))
  }
  lines.push('## Method and coverage', literal(notes))
  const url = new URL(link)
  if (['http:', 'https:'].includes(url.protocol)) lines.push(`Live selection: <${url.href}>`)
  lines.push('## Sources', marketCredit)
  if (!data.pro) lines.push(chainCredit)
  if (preview.scan.rows.length) lines.push(poolCredit)
  return (format === 'Newsletter' ? `Subject: Tidecheck | ${literal(title)}\n\n` : '') + lines.join('\n\n') + '\n'
}

export function timing({ times, approximate, endpointsOnly }) {
  if (endpointsOnly) return 'Window returns only. No intermediate history is plotted.'
  return approximate
    ? 'Approximate hourly samples with quoted window returns.'
    : `Daily closes through ${stamp(times.at(-1))}, not live quotes.`
}

export const cardTemplates = ['Breadth', 'Performance', 'Reserve split']

// The same self-contained drawing is rasterized by sharp for crawlers and by
// the browser for Studio, where the figures must stay pinned to the edition.
export function socialGraphic(view, study, data, template = cardTemplates[0]) {
  const ink = '#f8f8fc'
  const muted = '#b6bfce'
  const blue = '#83b1ff'
  const mint = '#58ddba'
  const text = (value, x, y, size, color = ink, weight = 400, anchor = 'start') =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${escape(value)}</text>`
  const title = study?.title ?? `${view.basket ? 'Custom basket' : 'Solana'} · ${view.sector} · ${view.period}`
  const headline = study?.customHeadline?.replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ').toWellFormed()
  const subtitle = headline
    ? `${text(title, 60, 133, 22, muted)}${text(headline, 60, 175, Math.min(32, 1070 / headline.length), blue, 700)}`
    : text(title, 60, 158, 30, blue, 700)
  let body
  if (study) {
    const { all, useReserves, line, benchmark, approximate, times } = study.stats
    const date = approximate ? `Quotes fetched ${stamp(data.fetched)}` : `Daily close ${stamp(times.at(-1))}`
    const weight = useReserves
      ? 'Current reserve weight'
      : view.weight === 'Reserve weight' ? 'Equal weight (fallback)' : 'Equal weight'
    const change = (n) => Math.abs(n) < 1e6 ? pct(n) : `${n > 0 ? '+' : ''}${n.toExponential(2)}%`
    const coverage = `${all.total}/${study.selected} selected returns · ${study.reserves}/${all.total} reserve readings`
    const breadth = `${all.wins} of ${all.total} ${all.total === 1 ? 'token' : 'tokens'} beat SOL`
    const basket = line.at(-1), sol = benchmark.at(-1)
    const lead = basket - sol
    let content
    if (template === 'Performance') {
      content = `
      ${text('BASKET VS SOL  /  PERCENTAGE POINTS', 60, 241, 21, muted, 700)}
      ${text(`${change(lead).slice(0, -1)} pp`, 56, 343, Math.abs(lead) >= 10000 ? 72 : 92, lead < 0 ? '#ffadad' : mint, 700)}
      <path d="M667 214V372" stroke="#364153" stroke-width="2"/>
      ${text(weight, 708, 247, 23, muted)}
      ${text(change(basket), 1140, 247, 34, blue, 700, 'end')}
      ${text('SOL · USD', 708, 304, 23, muted)}
      ${text(change(sol), 1140, 304, 34, '#f5bb67', 700, 'end')}
      ${text(breadth, 708, 361, 23, ink)}
      ${text(rate(all), 1140, 361, 27, mint, 700, 'end')}
      ${study.omitRegime ? '' : text(study.regime.title, 60, 412, 30, ink, 700)}`
    } else if (template === 'Reserve split') {
      content = text('BEAT SOL  /  CURRENT SOLANA RESERVES', 60, 232, 21, muted, 700)
      for (const [index, group] of [study.stats.small, study.stats.large].entries()) {
        const x = 60 + index * 565
        const color = index ? mint : blue
        content += text(index ? '$1M or more' : 'Below $1M', x, 279, 26)
        content += text(rate(group), x, 348, 64, color, 700)
        content += text(group.total ? `${group.wins} of ${group.total} beat SOL` : 'No observations', x + 510, 345, 24, muted, 400, 'end')
        content += `<rect x="${x}" y="373" width="510" height="12" rx="6" fill="#333f53"/>`
        if (group.total) content += `<rect x="${x}" y="373" width="${510 * group.wins / group.total}" height="12" rx="6" fill="${color}"/>`
      }
      content += text(`${breadth} overall  ·  ${weight} ${change(basket)}  ·  SOL ${change(sol)}`, 60, 430, 24)
    } else content = `
      ${text(breadth, 57, 252, 62, ink, 700)}
      ${text(rate(all), 1140, 252, 62, mint, 700, 'end')}
      <rect x="60" y="279" width="1080" height="15" rx="7" fill="#333f53"/>
      <rect x="60" y="279" width="${1080 * all.wins / all.total}" height="15" rx="7" fill="${mint}"/>
      ${text(study.omitRegime ? 'Gap vs SOL' : 'Market regime', 60, 357, 23, muted)}
      ${text(study.omitRegime ? `${points(lead)} pp` : study.regime.title, 60, 406, 30, ink, 700)}
      ${text(weight, 550, 357, 23, muted)}
      ${text(change(line.at(-1)), 550, 406, 36, blue, 700)}
      ${text('SOL · USD', 902, 357, 23, muted)}
      ${text(change(benchmark.at(-1)), 902, 406, 36, '#f5bb67', 700)}`
    body = `
      ${text(date, 1140, 82, 24, muted, 400, 'end')}
      ${content}
      ${text(study.quality, 60, 474, 22, ink, 700)}
      ${text(coverage, 1140, 474, 21, muted, 400, 'end')}`
  } else {
    body = `
      ${text(view.weight, 1140, 82, 24, muted, 400, 'end')}
      ${text('How many tokens beat SOL?', 57, 263, 59, ink, 700)}
      ${text('Compare market breadth, basket returns and SOL.', 60, 346, 34, blue)}
      ${text('Figures unavailable for this selection.', 60, 439, 27, muted)}`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="Arial, sans-serif">
    <rect width="1200" height="630" fill="#10151e"/>
    <g transform="translate(60 44) scale(1.4)">
      <rect width="36" height="36" rx="9" fill="#3778ed"/>
      <path d="M5 16C16 16 18 6 31 9M5 22C16 22 19 12 31 15M5 28C16 28 19 18 31 21" fill="none" stroke="#fff" stroke-width="3.4"/>
    </g>
    ${text('Tidecheck', 127, 82, 38, ink, 700)}
    ${subtitle}
    ${body}
    <path d="M60 510H1140" stroke="#364153" stroke-width="2"/>
    ${text(marketCredit, 60, 552, 21, muted)}
    ${data && !data.pro ? text(chainCredit, 60, 585, 21, muted) : ''}
  </svg>`
}

export function xImageSource({ link, study, preview }, data, template) {
  const card = preview ? { ...preview, title: study.title } : study
  const svg = socialGraphic(parseView(link), card, data, template)
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export async function saveXCard(source, fetched) {
  const image = new Image()
  image.src = source
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d').drawImage(image, 0, 0)
  const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!png) throw new Error('PNG encoding failed')
  download(png, `tidecheck-x-${fetched}.png`)
}

// Both print and social layouts plot every aligned observation from the active edition.
export function drawGraphic(canvas, { stats, title, quality, customHeadline, selected, reserves }, data, newsletter) {
  const { line, benchmark, small, large, all, useReserves, times, approximate } = stats
  canvas.width = 1200
  canvas.height = 675
  const ctx = canvas.getContext('2d')
  const ink = newsletter ? '#151e2e' : '#f8f8fc'
  const muted = newsletter ? '#536279' : '#afb4c0'
  const accent = newsletter ? '#245ecc' : '#72a4ff'
  const benchmarkColor = newsletter ? '#ad6500' : '#f5bb67'
  function text(value, x, y, size, width, color = ink, weight = 550) {
    ctx.font = `${weight} ${size}px "Inter Variable", sans-serif`
    ctx.fillStyle = color
    ctx.fillText(value, x, y, width)
  }
  ctx.fillStyle = newsletter ? '#ffffff' : '#10151e'
  ctx.fillRect(0, 0, 1200, 675)
  text('Tidecheck', 58, 73, 36, 194, accent, 720)
  text(title, 268, 71, 26, 550)
  text(stamp(data.fetched), 845, 70, 23, 300, muted)
  if (customHeadline) text(customHeadline, 58, 121, 30, 1088, ink, 680)
  text(`${all.wins} of ${all.total} ${all.total === 1 ? 'token' : 'tokens'} beat SOL`, 56, customHeadline ? 176 : 161, customHeadline ? 42 : 58, 1088, ink, 720)
  text(`${useReserves ? 'Reserve' : 'Equal'} weight  ${pct(line.at(-1))}`, 58, 227, 25, 392, accent)
  text(`SOL  ${pct(benchmark.at(-1))}`, 470, 227, 25, 250, benchmarkColor)
  text(`${quality} · ${all.total}/${selected} returns · ${reserves}/${all.total} reserves`, 58, 255, 19, 630, muted)
  const min = stats.endpointsOnly ? Math.min(0, line.at(-1), benchmark.at(-1)) : Math.min(...line, ...benchmark)
  const max = stats.endpointsOnly ? Math.max(0, line.at(-1), benchmark.at(-1)) : Math.max(...line, ...benchmark)
  const width = newsletter ? 936 : 630
  const y = (v) => max === min ? 390 : 510 - (240 * (v - min)) / (max - min)
  const start = times[0]
  const end = times.at(-1)
  const x = (i) => 58 + (width * (times[i] - start)) / (end - start)
  ctx.fillStyle = newsletter ? '#b9c2cf' : '#595e69'
  ctx.fillRect(58, y(0), width, 1)
  if (newsletter) {
    if (max > 0) text(pct(max), 1010, y(max) + 7, 21, 144, muted)
    if (min < 0) text(pct(min), 1010, y(min) + 7, 21, 144, muted)
    if (max === min || (y(0) > 296 && y(0) < 484)) text('0%', 1010, y(0) + 7, 21, 144, muted)
  }
  for (const [values, color] of [[benchmark, benchmarkColor], [line, accent]]) {
    if (stats.endpointsOnly) {
      ctx.fillStyle = color
      for (const i of [0, values.length - 1]) {
        ctx.beginPath()
        ctx.arc(x(i), y(values[i]), color === accent ? 5 : 9, 0, 2 * Math.PI)
        ctx.fill()
      }
    } else {
      ctx.beginPath()
      values.forEach((v, i) => ctx.lineTo(x(i), y(v)))
      ctx.strokeStyle = color
      ctx.lineJoin = 'round'
      ctx.lineWidth = 4
      ctx.stroke()
    }
  }
  const date = (t) => `${approximate ? '≈ ' : ''}${stamp(t)}`
  text(date(start), 58, 554, 19, 286, muted)
  ctx.textAlign = 'right'
  text(date(end), 58 + width, 554, 19, 286, muted)
  ctx.textAlign = 'left'
  if (!newsletter) {
    text('BY SOLANA TOKEN RESERVES', 778, 227, 21, 368, muted)
    for (const [i, group] of [large, small].entries()) {
      text(i ? 'Below $1M' : '$1M or more', 778, 307 + i * 136, 25, 368)
      text(rate(group), 778, 368 + i * 136, 52, 158, '#48d9ad', 700)
      text(group.total ? `${group.wins} / ${group.total} beat SOL` : 'No observations', 960, 365 + i * 136, 22, 195, muted)
    }
  }
  text(stats.endpointsOnly ? 'Endpoints only · Intermediate history unavailable · USD'
    : approximate ? 'Approximate hourly samples · USD' : 'Daily closes · 00:00 UTC · USD', 58, 599, 19, 664, muted)
  text(marketCredit, 58, 635, 20, 650, muted)
  if (!data.pro) {
    text('On-chain data provided by GeckoTerminal', 725, 599, 20, 425, muted)
    text('https://www.geckoterminal.com', 725, 635, 20, 425, muted)
  }
}

export function saveCard(study, data, newsletterCanvas) {
  const canvas = newsletterCanvas ?? document.createElement('canvas')
  if (!newsletterCanvas) drawGraphic(canvas, study, data, false)
  const name = `tidecheck-${newsletterCanvas ? 'newsletter-' : ''}${data.fetched}.png`
  canvas.toBlob((blob) => download(blob, name))
}

export function snapshotHTML({ study: source, preview: study = source, period, posts }, data, image) {
  const { title, headline, summary, sections, notes, stats } = study
  const { rows, totalReserve, useReserves } = stats
  const figures = rows.map((row) => {
    const share = useReserves ? (row.reserve ?? 0) / totalReserve : 1 / rows.length
    return `<tr><th scope="row">${escape(row.symbol)}<small>${escape(row.id)}</small></th>
      <td>${escape(row.sector)}</td><td>${usd(row.price)}</td><td>${pct(row.change)}</td>
      <td>${points(row.edge)}</td><td>${usd(row.reserve)}</td><td>${(share * 100).toFixed(2)}%</td></tr>`
  }).join('')
  const body = posts ? `<h2>X thread</h2>${posts.map((post) => `<p>${escape(post)}</p>`).join('')}`
    : sections.map(([name, text]) => `<h2>${escape(name)}</h2><p>${escape(text)}</p>`).join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tidecheck | ${escape(title)} | ${stamp(data.fetched)}</title>
<style>
body{max-width:960px;margin:auto;padding:clamp(16px,4vw,44px);font:16px/1.55 system-ui,sans-serif;color:#24324a;background:white;overflow-wrap:anywhere}
h1,h2{line-height:1.2;color:#111e32}h1{font-size:2em}h2{font-size:1.1em;margin:1.7em 0 .4em}p{margin:.4em 0;white-space:pre-wrap}
img{display:block;width:100%;margin:1em 0;border:1px solid #dce2eb;box-sizing:border-box}div{overflow:auto}
table{border-collapse:collapse;width:100%;font-size:.87em;font-variant-numeric:tabular-nums}th,td{padding:.55em;text-align:right;white-space:nowrap;border-bottom:1px solid #dce2eb}th:first-child{text-align:left}
small{display:block;font-weight:400;color:#536279}footer{margin-top:2em;font-size:.9em;color:#536279}a{color:#245ecc}
@media print{body{padding:0;font-size:11pt}table{font-size:8pt}div{overflow:visible}tr,img{break-inside:avoid}}
</style></head><body>
<header><b>Tidecheck · Offline snapshot</b><p>${escape(title)} · Fetched <time datetime="${new Date(data.fetched).toISOString()}">${stamp(data.fetched)}</time></p></header>
<h1>${escape(headline)}</h1><p>${escape(summary)}</p>
<img src="${escape(image)}" alt="${escape(summary)}">
${body}
<h2>Selected tokens · ${rows.length}</h2>
<p>Quote and reserve values are the latest USD figures at retrieval. Excess return is measured in percentage points against SOL.</p>
<div tabindex="0" role="region" aria-label="Selected token figures"><table>
<thead><tr><th>Token / CoinGecko ID</th><th>Sector</th><th>Quote</th><th>${escape(period)} return</th><th>vs SOL (pp)</th><th>Reserves</th><th>Weight</th></tr></thead>
<tbody>${figures}</tbody></table></div>
<h2>Method and limitations</h2>
<p>${timing(stats)} The chart starts at zero. Basket returns use ${useReserves ? 'current token reserve shares, with zero weight for missing reserves' : 'equal token weights'}. Breadth counts tokens with returns strictly above SOL, regardless of weight.</p>
<p>${escape(study.quality)} · ${escape(notes)}</p>
<footer><a href="https://www.coingecko.com/en/api/">Powered by CoinGecko API</a>
${data.pro ? '' : ' · On-chain data provided by <a href="https://www.geckoterminal.com">GeckoTerminal</a>'}
${study.scan.rows.length ? ' · Pool TVL history: <a href="https://raydium.io">Raydium</a>' : ''}</footer>
</body></html>`
}

export function saveSnapshot(edition, data) {
  const canvas = document.createElement('canvas')
  drawGraphic(canvas, edition.preview ?? edition.study, data, true)
  const html = snapshotHTML(edition, data, canvas.toDataURL('image/png'))
  const timestamp = new Date(data.fetched).toISOString().replaceAll(':', '-')
  download(new Blob([html], { type: 'text/html;charset=utf-8' }), `tidecheck-${edition.period}-${timestamp}.html`)
}
