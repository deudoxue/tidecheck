import sharp from 'sharp'
import { escape, socialGraphic } from '../src/report.js'
import { parseView, permalink, research } from '../src/research.js'

// Only replace presentation tags in the trusted application shell. Preserve
// Vite's scripts, styles and preloads, including the market fetch hint.
const presentation = /<title\b[^>]*>[\s\S]*?<\/title>|<meta\b[^>]*\s(?:name|property)\s*=\s*["'](?:description|(?:og|twitter):[^"']+)["'][^>]*>|<link\b[^>]*\srel\s*=\s*["']canonical["'][^>]*>/gi

export function pageMetadata(html, url) {
  const view = parseView(url)
  const selection = `${view.basket ? 'Custom basket' : 'Solana'} · ${view.sector} · ${view.period}`
  const title = escape(`${selection} vs SOL | Tidecheck`)
  const description = escape(
    `${selection} · ${view.weight}. See how many tokens beat SOL, compare USD returns and explore the market regime behind the move.`,
  )
  const alt = escape(`Tidecheck market breadth and basket returns vs SOL: ${selection}`)
  // Start at the trusted origin, not the request path. Only explicitly shared,
  // validated selections belong in URLs; never project token IDs into copy.
  const canonical = escape(permalink(url.origin, view))
  const image = escape(permalink(new URL('/share.png', url.origin), view))
  const metadata = `<title>${title}</title>
    <meta name="description" content="${description}">
    <link rel="canonical" href="${canonical}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Tidecheck">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:url" content="${canonical}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:type" content="image/png">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${alt}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${image}">
    <meta name="twitter:image:alt" content="${alt}">`
  return html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, (head) =>
    head.replace(presentation, '').replace(/<\/head>/i, () => `${metadata}\n  </head>`),
  )
}

export async function socialCard(url, data) {
  const view = parseView(url)
  const study = data && research(data, view)
  return sharp(Buffer.from(socialGraphic(view, study, data))).png().toBuffer()
}
