import assert from 'node:assert/strict'
import { test } from 'node:test'
import { day, joinHistory } from '../lib/calendar.js'
import { universe } from '../lib/universe.js'
import { drawGraphic, embedCode, reportCSV, reportMarkdown, snapshotHTML, xImageSource } from '../src/report.js'
import { parseView, permalink, research, withLiquidity } from '../src/research.js'
import { prepareEdition, reviseEdition } from '../src/studio.js'
import { compareReadings, reading, readReports, saveReading, writeReports, yesterday } from '../src/studioHistory.js'

const end = Date.UTC(2026, 11, 10)
const fetched = end + 12 * 3_600_000
const token = (id, symbol, sector, daily, weekly, reserve) => ({
  id, symbol, sector, reserve, mint: id, price: 100, updated: new Date(fetched).toISOString(),
  prices: Array(168).fill(100), '24H': daily, '7D': weekly,
})
const data = joinHistory({
  tokens: [
    token('raydium', 'RAY', 'DeFi', 8, -5, 3e6),
    token('kamino', 'KMNO', 'DeFi', -4, 3, 1e6),
    token('bonk', 'BONK', 'Memes', 22, -88, 1e5),
  ],
  sol: token('solana', 'SOL', 'L1', 2, 1), size: 3, fetched, pro: false,
}, {
  end,
  prices: { solana: Array(31).fill(100), raydium: [...Array(30).fill(100), 108], kamino: Array(31).fill(100) },
})
const liquidity = { pools: { raydium: { quote: 'SOL', line: [
  { time: (end - day) / 1000, liquidity: 1e6 }, { time: end / 1000, liquidity: 9e5 },
] } } }
const selection = { period: '30D', basket: ['raydium', 'bonk', 'kamino'], sector: 'DeFi', weight: 'Reserve weight' }
function props(view = selection, market = data) {
  const link = permalink('https://example.org/', view)
  return { data: market, view, link, liquidity, result: withLiquidity(research(market, view), liquidity) }
}

test('fixed editions change return window, chart, link and embed together, retaining partial pool coverage', () => {
  const input = props()
  const daily = prepareEdition(input, 'Daily recap')
  const weekly = prepareEdition(input, 'Weekly note')
  assert.equal(daily.study.stats.line.at(-1), 5)
  assert.equal(weekly.study.stats.line.at(-1), -3)
  assert.match(daily.text, /\+5\.00%/)
  assert.match(weekly.text, /-3\.00%/)
  assert.match(daily.text, /1\/2 compared/)
  assert.match(weekly.text, /1\/2 compared/)
  assert.deepEqual(parseView(daily.link), { ...selection, period: '24H' })
  const src = embedCode(weekly.link).match(/src="([^"]+)"/)[1].replaceAll('&amp;', '&')
  assert.deepEqual(parseView(src), { ...selection, period: '7D' })
  assert.equal(new URL(src).searchParams.get('embed'), '1')
  assert.equal(prepareEdition({ ...input, loading: true }, 'Daily recap').text, '')
  assert.match(prepareEdition(input, 'Newsletter').text, /^Subject: .*30D/)
})

function checkPosts(posts) {
  for (const [i, post] of posts.entries()) {
    const weighted = post.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).replace(/[^\x00-\x7f]/gu, 'xx')
    assert.ok(weighted.length <= 280, post)
    assert.ok(post.startsWith(`${i + 1}/${posts.length} `))
    assert.match(post, /\nPowered by CoinGecko API https:\/\/www\.coingecko\.com\/en\/api\/(?:\n|$)/)
    assert.match(post.split('\nPowered by')[0], /\n.+\.$/s)
  }
}

test('thread fits X without splitting a large basket URL or dropping coverage, UTC cutoff or credits', () => {
  const input = props({ ...selection, basket: universe.map(({ id }) => id) })
  const { text, posts } = prepareEdition(input, 'X thread')
  checkPosts(posts)
  assert.match(posts.find((post) => post.includes('1/2 tokens compared')), /Pool TVL: Raydium https:\/\/raydium\.io/)
  assert.match(posts.find((post) => post.includes('Current reserve weights')), /GeckoTerminal/)
  assert.match(posts.find((post) => post.includes('current Solana reserves')), /GeckoTerminal/)
  assert.doesNotMatch(posts.find((post) => post.includes('Highest return')), /GeckoTerminal|raydium\.io/)
  assert.match(text, /2026-12-10 00:00 UTC/)
  assert.match(text, /1\/2 tokens compared/)
  assert.match(text, /GeckoTerminal/)
  assert.doesNotMatch(text, /basket=/)
})

test('each edition interprets its own window once, including the offline report', () => {
  const tokens = universe.slice(0, 6).map(({ id, sector }, i) =>
    token(id, id, sector, 3, i < 3 ? -1 : -6, i < 3 ? 2e6 : 1e5))
  const input = props({ ...selection, period: '7D', basket: null, sector: 'All sectors', weight: 'Equal weight' },
    { ...data, tokens, size: tokens.length })
  for (const format of ['Daily recap', 'Weekly note', 'Newsletter', 'Full report']) {
    const edition = prepareEdition(input, format)
    const title = format === 'Daily recap' ? 'Broad-based rally' : 'Defensive rotation (proxy)'
    assert.equal(edition.text.split(title).length, 2, format)
    assert.ok(edition.text.includes(edition.study.regime.body))
    assert.match(edition.text, /Powered by CoinGecko API https:\/\/www\.coingecko\.com\/en\/api\//)
    const snapshot = snapshotHTML(edition, input.data, 'data:image/png;base64,AA==')
    assert.equal(snapshot.split(`<h2>${title}</h2>`).length, 2, format)
  }
  const { posts } = prepareEdition(input, 'X thread')
  checkPosts(posts)
  const proxy = posts.find((post) => post.includes('Defensive rotation (proxy)'))
  assert.match(proxy, /Not proof of flows/)
  assert.match(proxy, /GeckoTerminal/)
  assert.doesNotMatch(posts.find((post) => post.includes('Equal weights')), /GeckoTerminal/)
})

test('long return figures and unsafe provider symbols stay in complete, properly sourced posts', () => {
  const tokens = universe.map(({ id, sector }, i) =>
    token(id, i ? 'not.a.link' : '超'.repeat(500), sector, i ? 1 : 1e20, 2, i < 20 ? 3e6 : i < 40 ? 1e4 : null))
  const view = { ...selection, period: '24H', sector: 'All sectors', basket: universe.map(({ id }) => id) }
  for (const pro of [false, true]) {
    const input = props(view, { ...data, tokens, size: tokens.length, pro })
    const { posts, text } = prepareEdition({ ...input, result: withLiquidity(input.result, null) }, 'X thread')
    checkPosts(posts)
    assert.match(text, /Concentrated rally/)
    assert.match(text, /Highest return: jupiter-exchange-solana \+100000000000000000000\.00%/)
    assert.match(text, /No reserves data: 20\/60/)
    assert.doesNotMatch(text, /超|not\.a\.link|raydium\.io/)
    if (pro) assert.doesNotMatch(text, /GeckoTerminal/)
    else assert.match(posts.find((post) => post.includes('Concentrated rally')), /GeckoTerminal/)
  }
})

test('offline snapshot escapes provider text, labels closes and includes only selected figures', () => {
  const tokens = data.tokens.map((t) => t.id === 'kamino' ? { ...t, symbol: '</td><script>alert(1)</script>' } : t)
  const input = props(selection, { ...data, tokens })
  const edition = prepareEdition(input, 'Full report')
  const html = snapshotHTML(edition, input.data, 'data:image/png;base64,AA==')
  assert.doesNotMatch(html, /<script|<small>bonk<\/small>/i)
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /<small>kamino<\/small>/)
  assert.match(html, /<td>75\.00%<\/td>/)
  assert.match(html, /2026-12-10 00:00 UTC/)
  assert.match(html, /2026-12-10 12:00 UTC/)
  assert.match(html, /href="https:\/\/www\.coingecko\.com\/en\/api\/">Powered by CoinGecko API/)
  assert.match(html, /href="https:\/\/www\.geckoterminal\.com">GeckoTerminal/)
  assert.match(html, /href="https:\/\/raydium\.io">Raydium/)
  assert.throws(() => embedCode('javascript:alert(1)'))
})

test('selected sections and literal edits travel together without activating sheet formulas or Markdown', () => {
  const symbol = ' \t=HYPERLINK("link","bad")'
  const tokens = data.tokens.map((token) => token.id === 'kamino' ? { ...token, symbol, reserve: null } : token)
  const input = props(selection, { ...data, tokens })
  const base = prepareEdition(input, 'Full report')
  const edited = reviseEdition(base, input.data, {
    headline: 'A <script> headline', body: 'First line\n![bad](javascript:bad)\n<img src="bad">', hidden: ['Participation'],
  })
  assert.ok(base.text.includes('Participation'))
  assert.ok(!edited.preview.sections.some(([name]) => name === 'Participation'))
  const csv = reportCSV(edited, input.data)
  const md = reportMarkdown(edited, input.data)
  const html = snapshotHTML(edited, input.data, 'data:image/png;base64,AA==')
  for (const output of [edited.text, csv, md, html]) {
    assert.match(output, /First line/)
    assert.doesNotMatch(output, /Participation/)
    assert.match(output, /Powered by CoinGecko API/)
    assert.match(output, /GeckoTerminal/)
    assert.match(output, /lack reserves/)
  }
  assert.ok(csv.includes(`\"' \t=HYPERLINK(\"\"link\"\",\"\"bad\"\")\"`))
  assert.ok(csv.includes(',100,0,0,0,,0,'))
  assert.doesNotMatch(md, /<script>|<img|!\[bad\]/)
  assert.match(md, /# A &lt;script&gt; headline/)
  assert.doesNotMatch(html, /<script>|<img src="bad">/)
})

test('long editorial copy stays in a credited X thread, and each card shows the same escaped headline', () => {
  const base = prepareEdition(props(), 'X thread')
  const edited = reviseEdition(base, data, {
    headline: 'Risk <reward> & SOL.', body: '市場'.repeat(310) + ' finish.', hidden: ['Return range'],
  })
  assert.match(edited.text, /Risk <reward> & SOL\./)
  assert.match(edited.text, /finish\./)
  assert.doesNotMatch(edited.text, /Highest return/)
  for (const post of edited.posts) {
    assert.ok(post.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).replace(/[^\x00-\x7f]/gu, 'xx').length <= 280)
    assert.match(post, /Powered by CoinGecko API/)
  }
  for (const [name, evidence] of [['Performance', '+6.00 pp'], ['Reserve split', 'Below $1M']]) {
    const svg = decodeURIComponent(xImageSource(edited, data, name))
    assert.ok(svg.includes(evidence))
    assert.ok(svg.includes('Risk &lt;reward&gt; &amp; SOL.'))
    assert.match(svg, /2\/2 selected returns/)
    assert.match(svg, /Daily close 2026-12-10 00:00 UTC/)
    assert.doesNotMatch(svg, /NaN|undefined/)
  }
})

test('yesterday and latest use only the same matched samples, not quoted returns or unknown histories', () => {
  const study = prepareEdition(props(), 'Daily recap').study
  const prices = Array(49).fill(100)
  prices[24] = 80
  prices[48] = 120
  const rows = [{ ...study.stats.rows[0], prices }, { ...study.stats.rows[1], prices: null }]
  const selected = { ...study, stats: { ...study.stats, rows } }
  const facts = yesterday(selected, data.sol).join(' ')
  assert.match(facts, /Matched 1\/2/)
  assert.match(facts, /0\/1 → 1\/1 \(\+100.00 pp\)/)
  assert.match(facts, /-20.00% → \+50.00% \(\+70.00 pp\)/)
  assert.match(facts, /Breadth rose.*relative to SOL improved/)
  assert.match(yesterday(selected, { prices: null }).join(' '), /unavailable/)
})

test('endpoint-only editions never plot or describe intermediate weekly performance', () => {
  const edition = prepareEdition(props(), 'Weekly note')
  const stats = { ...edition.study.stats, endpointsOnly: true }
  const labels = []
  const markers = []
  const canvas = { getContext: () => ({
    fillRect() {}, fillText: (text) => labels.push(text), beginPath() {}, arc: (x) => markers.push(x), fill() {},
    lineTo: () => assert.fail('should not interpolate between endpoints'),
  }) }
  drawGraphic(canvas, { ...edition.study, stats }, data, true)
  assert.deepEqual(markers, [58, 994, 58, 994])
  assert.ok(labels.some((label) => label.includes('Endpoints only')))
})

test('saved text is immutable, comparison matches canonical selection and omits deltas when coverage changes', () => {
  const edition = prepareEdition(props(), 'Full report')
  let raw
  const store = { getItem: () => raw, setItem: (_, value) => { raw = value }, removeItem: () => { raw = null } }
  const first = saveReading(reviseEdition(edition, data, { headline: 'Keep this version' }), data, fetched + 1)
  writeReports(store, [first])
  const [saved] = readReports(store)
  assert.match(saved.text, /Keep this version/)
  assert.ok(!raw.includes('\"prices\"'))
  const reverse = prepareEdition(props({ ...selection, basket: [...selection.basket].reverse() }), 'Full report')
  const latest = { ...reading(reverse, data), basket: 2, asOf: end + day }
  const delta = (now) => compareReadings(saved, now).rows.find(([key]) => key === 'Basket').at(-1)
  assert.equal(delta(latest), '-4.00 pp')
  assert.equal(delta({ ...latest, members: 'raydium' }), '—')
  assert.equal(delta({ ...latest, weighted: false }), '—')
  assert.equal(compareReadings(saved, reading(prepareEdition(props(), 'Weekly note'), data)).rows, undefined)
  raw = JSON.stringify([null, { ...saved, asOf: 'not a date' }, saved])
  assert.deepEqual(readReports(store), [saved])
  writeReports(store, [])
  assert.deepEqual(readReports(store), [])
})
