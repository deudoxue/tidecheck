import { download } from './report.js'
import { chainCredit, marketCredit, poolCredit } from './research.js'
import { stamp } from './analytics.js'

function wrap(ctx, text, max) {
  const lines = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > max) {
      lines.push(line)
      line = word
    } else line = next
  }
  lines.push(line)
  return lines
}

export async function saveInsight(finding, { result, fetched, publicMode }) {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 630
  const ctx = canvas.getContext('2d')
  const ink = '#f3f6fb', blue = '#86b6ff', muted = '#bfcbdb'
  const font = (size, weight = 500) => `${weight} ${size}px "Inter Variable", sans-serif`
  function text(value, x, y, size, color, width = 1072, weight) {
    ctx.font = font(size, weight)
    ctx.fillStyle = color
    ctx.fillText(value, x, y, width)
  }
  ctx.fillStyle = '#10151e'
  ctx.fillRect(0, 0, 1200, 630)
  text('Tidecheck', 64, 78, 38, ink, 300, 750)
  ctx.textAlign = 'right'
  text(`Fetched ${stamp(fetched)}`, 1136, 76, 24, muted)
  ctx.textAlign = 'left'
  const { stats } = result
  const sampled = ['rotation', 'hourly'].includes(finding.basis)
  const independent = sampled || finding.basis === 'liquidity'
  const label = finding.basis === 'rotation' ? `${result.custom ? 'Custom basket' : 'Solana'} · All sectors`
    : independent ? result.title.slice(0, result.title.lastIndexOf(' · ')) : result.title
  const basis = sampled ? 'Approximate hourly samples · 24H' : finding.basis === 'liquidity' ? 'Daily Raydium comparison'
    : finding.asOf ? `UTC close ${finding.asOf}` : stats.useReserves ? 'Current reserve weight' : 'Equal weight'
  text(`${label}  /  ${basis}`, 64, 134, 25, blue)
  text(finding.title, 62, 212, 49, ink, 1072, 700)
  let size = 34, lines
  do {
    ctx.font = font(size)
    lines = wrap(ctx, finding.body, 1072)
    if (lines.length * size * 1.32 <= 191 || size <= 21) break
    size--
  } while (true)
  const height = Math.min(1.32 * size, 191 / lines.length)
  lines.forEach((line, i) => text(line, 64, 232 + (i + 1) * height, Math.min(size, height * 0.86), ink))
  ctx.font = font(21)
  wrap(ctx, `${finding.quality} · ${finding.detail}`, 1072).forEach((line, i) => text(line, 64, 459 + i * 26, 21, muted))
  if (!stats.approximate && !independent && !finding.asOf)
    text(`Daily closes through ${stamp(stats.times.at(-1))}`, 64, 493, 19, muted)
  ctx.fillStyle = '#344256'
  ctx.fillRect(64, 513, 1072, 2)
  text(marketCredit, 64, 552, 21, muted, 720)
  if (publicMode && finding.basis !== 'liquidity') text(chainCredit, 64, 592, 21, muted)
  if (finding.basis === 'liquidity') text(poolCredit, 64, 592, 21, muted)
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('PNG unavailable')
  const name = finding.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)
  download(blob, `tidecheck-${name}-${fetched}.png`)
}
