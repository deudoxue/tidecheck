import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import sharp from 'sharp'
import { joinHistory } from '../lib/calendar.js'
import { pageMetadata, socialCard } from '../lib/social.js'
import { socialGraphic, xImageSource } from '../src/report.js'
import { parseView, research } from '../src/research.js'

const fetched = Date.UTC(2026, 11, 10, 12)
const token = (id, daily, weekly, reserve) => ({
  id, symbol: '</text><image href="https://bad.invalid"/>', sector: id === 'bonk' ? 'Memes' : 'DeFi',
  price: 100, reserve, updated: new Date(fetched).toISOString(), '24H': daily, '7D': weekly,
  samples: { '24H': [100], '7D': [100] },
})
const market = {
  fetched, size: 3, pro: false, sol: token('solana', 2, 4),
  tokens: [token('raydium', 8, -5, 3e6), token('kamino', -4, 3, 1e6), token('bonk', 22, 15, null)],
}
const url = new URL('https://example.org/share.png?period=24H&sector=DeFi&weight=reserve')

function imageSource(link, data) {
  const study = research(data, parseView(link))
  const src = xImageSource({ link, study }, data)
  return decodeURIComponent(src.slice(src.indexOf(',') + 1))
}

test('a shared view advertises one canonical page and one matching preview without reflecting arbitrary URL parts', async () => {
  const shell = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  const request = new URL('https://user:password@example.org//bad.invalid/?embed=1&sector=DeFi&period=24H&weight=reserve&basket=kamino,invalid,raydium,kamino&title=%22%3E%3Cscript%3E#secret')
  const html = pageMetadata(pageMetadata(shell, new URL('https://example.org/?sector=AI')), request)
  const query = '?period=24H&amp;sector=DeFi&amp;weight=reserve&amp;basket=kamino%2Craydium'
  assert.ok(html.includes(`rel="canonical" href="https://example.org/${query}"`))
  assert.ok(html.includes(`property="og:url" content="https://example.org/${query}"`))
  for (const key of ['og:image', 'twitter:image']) {
    assert.ok(html.includes(`"${key}" content="https://example.org/share.png${query}"`))
  }
  assert.equal(html.match(/<title>/g).length, 1)
  assert.equal(html.match(/name="description"/g).length, 1)
  assert.equal(html.match(/property="og:image"/g).length, 1)
  assert.match(html, /twitter:card" content="summary_large_image"/)
  assert.match(html, /<title>Custom basket[^<]*DeFi[^<]*24H[^<]*Tidecheck<\/title>/)
  assert.match(html, /Reserve weight/)
  assert.doesNotMatch(html.replaceAll(query, ''), /kamino|raydium|password|secret|embed=|bad.invalid|invalid|sector=AI/)
  assert.match(html, /rel="preload" href="\/api\/market"/)
  const unsafe = pageMetadata(shell, new URL('https://example.org/?sector=constructor&period=%22%3E%3Cscript%3E&weight=unknown'))
  assert.doesNotMatch(unsafe, /constructor|unknown|%22|<script>/)
  assert.match(unsafe, /<title>Solana · All sectors · 7D/)
  const empty = pageMetadata(shell, new URL('https://example.org/?basket=unrecognized'))
  assert.match(empty, /share\.png\?period=7D&amp;basket="/)
  assert.match(empty, /<title>Custom basket/)
})

test('X artwork uses the effective weighting, filtered breadth, actual quote timestamp and source links', () => {
  const svg = imageSource(url, market)
  assert.match(svg, /DeFi · 24H/)
  assert.match(svg, /1 of 2 tokens beat SOL/)
  assert.match(svg, /Current reserve weight/)
  assert.match(svg, /\+5\.00%/)
  assert.match(svg, /\+2\.00%/)
  assert.match(svg, /2026-12-10 12:00 UTC/)
  assert.match(svg, /Powered by CoinGecko API https:\/\/www\.coingecko\.com\/en\/api\//)
  assert.match(svg, /On-chain data provided by GeckoTerminal https:\/\/www\.geckoterminal\.com/)
  assert.doesNotMatch(svg, /<image|bad\.invalid|undefined/)
  const fallback = imageSource('https://example.org/?sector=Memes&weight=reserve', { ...market, pro: true })
  assert.match(fallback, /Equal weight \(fallback\)/)
  assert.doesNotMatch(fallback, /GeckoTerminal/)
})

test('long windows use daily close dates, report missing returns, and never substitute short-window results', () => {
  const long = new URL('https://example.org/?period=30D&sector=DeFi&basket=raydium,kamino,bonk')
  const view = parseView(long)
  const data = joinHistory(market, {
    end: Date.UTC(2026, 11, 9),
    prices: { solana: Array(31).fill(100), raydium: [...Array(30).fill(100), 87] },
  })
  const svg = imageSource(long, data)
  assert.match(svg, /Daily close 2026-12-09 00:00 UTC/)
  assert.match(svg, /1\/2 selected returns/)
  assert.match(svg, /-13\.00%/)
  const unavailable = socialGraphic(view, research(market, view), market)
  assert.match(unavailable, /DeFi · 30D/)
  assert.match(unavailable, /Figures unavailable/)
  assert.doesNotMatch(unavailable, /%| of \d+ tokens|undefined|NaN/)
})

test('crawlers get 1200 × 630 PNGs for the selected window and for outages', async () => {
  const daily = await socialCard(url, market)
  const weekly = await socialCard(new URL('https://example.org/share.png?sector=DeFi&period=7D'), market)
  const missing = await socialCard(url, null)
  for (const png of [daily, weekly, missing]) {
    const { width, height, format } = await sharp(png).metadata()
    assert.deepEqual([width, height, format], [1200, 630, 'png'])
  }
  assert.ok(!daily.equals(weekly))
  assert.ok(!daily.equals(missing))
})
