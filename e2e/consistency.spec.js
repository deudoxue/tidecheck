import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const fetched = Date.parse('2026-11-15T08:41:23Z')
const timestamp = '2026-11-15 08:41 UTC'
const title = 'Solana · DeFi · 24H'
const marketCredit = 'Powered by CoinGecko API https://www.coingecko.com/en/api/'
const chainCredit = 'On-chain data provided by GeckoTerminal'

function asset(id, symbol, change, reserve, sector = 'DeFi') {
  return {
    id, symbol, name: symbol, sector, reserve, mint: id, price: 100 + change, volume: 1e5,
    updated: '2026-11-15T08:39:10Z', '24H': change, '7D': -5, prices: Array(168).fill(100),
  }
}

async function market(page, pro = false) {
  const tokens = [
    asset('raydium', 'RAY', 16, 3e6), asset('kamino', 'KMNO', 4, 1e6),
    asset('jupiter-exchange-solana', 'JUP', -8, 5e5), asset('meteora', 'MET', 2, 5e5),
    asset('orca', 'ORCA', 0, 1e6), asset('jito-governance-token', 'JTO', 12, null),
    asset('bonk', 'BONK', 90, 20e6, 'Memes'),
  ]
  const sol = asset('solana', 'SOL', 2, null, 'L1')
  tokens[0]['7D'] = -3
  if (pro) tokens[0].onchainPrice = 115
  const data = { tokens, sol, size: tokens.length, fetched, pro, source: pro ? 'analyst' : 'public' }
  const overview = ({ prices, ...quote }) => ({
    ...quote, samples: { '24H': prices.slice(-24, -1), '7D': prices.filter((_, i) => i % 4 === 3 && i < 167) },
  })
  await page.clock.setFixedTime(new Date(fetched + 1000))
  await page.route('**/api/market', route => route.fulfill({ json: {
    ...data, sol: overview(sol), tokens: tokens.map(overview),
  } }))
  await page.route('**/api/market?part=hourly', route => route.fulfill({ json: data }))
  await page.route('**/api/liquidity', route => route.fulfill({ json: { fetched, pools: {} } }))
}

test('onchain sell pressure across UTC midnight stays distinct from a live pool price', async ({ page }) => {
  await market(page, true)
  await page.route('**/api/stream?id=raydium', route => route.fulfill({
    contentType: 'text/event-stream', body: 'data: {"state":"disabled"}\n\n',
  }))
  await page.route('**/api/chain?id=raydium', route => route.fulfill({ json: {
    fetched, holders: null,
    trades: {
      buys: 1, sells: 2, bought: 40, sold: 150, recent: [],
      first: Date.parse('2026-11-14T23:57:01Z'), last: Date.parse('2026-11-15T00:03:12Z'),
    },
  } }))
  await page.goto('/')
  await page.locator('.explorer tbody tr').filter({ hasText: 'RAY' }).locator('td').nth(2).click()
  const flow = page.getByRole('region', { name: 'Onchain activity' })
  await expect(flow).toContainText('$110.00 net sells')
  await expect(flow).toContainText('2026-11-14 23:57:01 – 2026-11-15 00:03:12 UTC')
  await expect(flow).toContainText('Holder ranking unavailable')
  await expect(flow).toContainText('Stream offline')
  await expect(flow).toContainText('DEX snapshot')
  await expect(flow).toContainText('$115.00')
  await expect(flow.getByText('Live', { exact: true })).toHaveCount(0)
  await expect(flow.getByText('Recent swaps')).toHaveCount(0)
})

test('relative winners can lose USD; table filters intersect without changing the basket', async ({ page }) => {
  await market(page)
  await page.goto('/')
  const table = page.getByRole('region', { name: 'Token prices and returns' })
  const chart = page.getByRole('slider', { name: /7D returns/ })
  await expect(chart).toHaveAttribute('aria-valuetext', /SOL -5\.00%/)
  await button(page, 'Beat SOL').click()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table.locator('tbody')).toContainText('RAY')
  await expect(table.locator('tbody')).toContainText('-3.00%')
  await button(page, 'Gainers').click()
  await expect(button(page, 'Clear filters')).toBeVisible()
  await button(page, '24H').click()
  await expect(table.locator('tbody tr')).toHaveCount(5)
  await button(page, 'Losers').click()
  await button(page, 'Charts').click()
  await expect(page.getByRole('slider', { name: /24H returns/ })).not.toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table.locator('tbody')).toContainText('JUP')
  await page.getByRole('searchbox', { name: 'Search tokens' }).fill('RAY')
  await button(page, 'Clear filters').click()
  await expect(table.locator('tbody tr')).toHaveCount(7)
  await button(page, 'Charts').click()
  await expect(page.getByRole('img', { name: '57% beat SOL' })).toBeVisible()
})

test('saved column and card preferences survive reload without changing figures or exports', async ({ page }) => {
  await market(page)
  await page.goto('/')
  await button(page, 'Columns').click()
  await page.getByRole('checkbox', { name: 'Price', exact: true }).uncheck()
  await button(page, 'Columns').click()
  await button(page, 'Card view').click()
  await page.reload()
  await expect(button(page, 'Table view')).toBeVisible()
  await button(page, 'Table view').click()
  await expect(page.getByRole('columnheader', { name: 'Price' })).toHaveCount(0)
  await button(page, 'Quick preview RAY').click()
  await expect(page.getByRole('region', { name: 'RAY preview' })).toContainText('RAY')
  await button(page, 'Close preview').click()
  await button(page, 'Research Studio').click()
  await button(page, 'Edit report').click()
  await page.getByLabel('Headline', {exact:true}).fill('Who beat SOL?')
  await page.getByLabel('Body', {exact:true}).fill('One winner lost dollars.')
  const report = page.getByRole('dialog')
  await expect(report.getByRole('heading', { name: 'Who beat SOL?' })).toBeVisible()
  const markdown = (await download(page, 'Markdown')).toString()
  expect(markdown).toContain('Who beat SOL?')
  expect(markdown).toContain('One winner lost dollars.')
  expect(markdown).toContain('CoinGecko API')
  const csv = (await download(page, 'CSV')).toString()
  expect(csv).toContain('RAY')
  expect(csv).toContain('116')
  await button(page, 'Report history').click()
  await button(page, 'Save to history').click()
  await button(page, 'Close').click()
  await page.reload()
  await button(page, 'Research Studio').click()
  await button(page, 'Report history').click()
  await expect(button(page, 'Delete report')).toBeVisible()
  await button(page, 'Delete report').click()
  await expect(button(page, 'Delete report')).toHaveCount(0)
})

test('a stalled API read times out, then a manual retry can recover', async ({ page }) => {
  await page.clock.install({ time: new Date(fetched) })
  const { promise: pending, resolve: started } = Promise.withResolvers()
  const { promise, resolve } = Promise.withResolvers()
  await page.route('**/api/market', async route => {
    started()
    await promise
    await route.abort()
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await pending
  try {
    // Firefox can begin preloading before Preact has installed the request deadline.
    await expect(page.getByText('Loading Solana markets…')).toBeVisible()
    await page.clock.runFor(250)
    await page.clock.fastForward(19_000)
    await expect(button(page, 'Browse historical examples')).toBeVisible()
  } finally { resolve() }
  await market(page)
  await button(page, 'Retry').click()
  await expect(page.getByRole('region', { name: 'Token prices and returns' })).toContainText('RAY')
})

async function download(page, name) {
  const pending = page.waitForEvent('download')
  await button(page.getByRole('dialog'), name).click()
  return readFile(await (await pending).path())
}

// Canvas has no text DOM. Observe real glyphs changing pixels, without replacing
// the renderer or the encoder. Associate the readings with their own artwork.
function observeArtwork() {
  const painted = window.painted = new Map()
  const { fillText } = CanvasRenderingContext2D.prototype
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...args) {
    const { canvas } = this
    const { width, actualBoundingBoxAscent: ascent } = this.measureText(text)
    const left = this.textAlign === 'right' ? x - width : x
    const pixels = () => this.getImageData(left, y - ascent, Math.ceil(width), Math.ceil(ascent)).data
    if (!width || !ascent) return fillText.call(this, text, x, y, ...args)
    const before = pixels()
    fillText.call(this, text, x, y, ...args)
    if (!painted.has(canvas)) painted.set(canvas, [])
    if (pixels().some((v, i) => v !== before[i])) painted.get(canvas).push(text)
  }
}

// Decode each download and compare pixels, not PNG compression, alt text or a
// browser-specific screenshot. For the X preview, read the actual SVG labels.
async function checkArtwork(page, name, preview, facts) {
  if (preview) await expect(preview).toBeVisible()
  const png = await download(page, name)
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  const result = await page.evaluate(async ({ url, preview }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    function pixels(source) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(source, 0, 0)
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data
    }
    const expected = pixels(image)
    const source = preview ?? [...window.painted.keys()].at(-1)
    let labels
    if (source instanceof HTMLImageElement) {
      await source.decode()
      const svg = decodeURIComponent(source.src.slice(source.src.indexOf(',') + 1))
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      labels = [...doc.querySelectorAll('text')].map(node => node.textContent)
    } else labels = window.painted.get(source)
    return {
      matches: pixels(source).every((value, i) => value === expected[i]),
      labels: labels.join('\n').replace(/ +/g, ' '),
    }
  }, { url: `data:image/png;base64,${png.toString('base64')}`, preview: preview && await preview.elementHandle() })
  expect(result.matches, name).toBe(true)
  for (const fact of [title, timestamp, '3 of 6 tokens beat SOL', marketCredit, chainCredit, ...facts])
    expect(result.labels, name).toContain(fact)
}

test('filtered dashboard, report, newsletter and thread publish one set of figures and credited artwork', async ({ page }) => {
  await market(page)
  await page.addInitScript(observeArtwork)
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Sector' }).selectOption('DeFi')
  await button(page, '24H').click()
  const chart = page.getByRole('slider', { name: /24H returns/ })
  await expect(chart).toHaveAttribute('aria-valuetext', /Basket \+4\.33%, SOL \+2\.00%/)
  await page.getByRole('combobox', { name: 'Basket weighting' }).selectOption('Reserve weight')
  // $49 of gains per $600 invested; removing RAY leaves $1 per $300.
  await expect(chart).toHaveAttribute('aria-valuetext', /Basket \+8\.17%, SOL \+2\.00%/)
  await expect(page.getByRole('img', { name: '50% beat SOL' })).toBeVisible()
  await expect(button(page, 'Concentrated rally')).toBeVisible()
  await expect(page.getByText(/Removing RAY.*\+0\.33%/)).toBeVisible()
  await expect(page.getByText('SOL 08:39 UTC', { exact: true })).toHaveAttribute('title', /Server retrieval 2026-11-15 08:41 UTC/)
  await button(page, 'Research Studio').click()
  const studio = page.getByRole('dialog')
  const artwork = studio.getByRole('figure').getByRole('img')
  const common = [title, timestamp, '+8.17%', '+2.00%', 'Concentrated rally', marketCredit, chainCredit]
  const chartFacts = ['Reserve weight +8.17%', 'SOL +2.00%']
  for (const format of ['Full report', 'Newsletter', 'X thread']) {
    await button(studio, format).click()
    const text = (await download(page, 'TXT')).toString('utf8')
    for (const fact of common) expect(text, format).toContain(fact)
    if (format === 'X thread') {
      const posts = studio.getByRole('list', { name: 'X thread posts' }).locator('p')
      expect((await posts.allTextContents()).join('\n\n')).toBe(text)
      expect(text).toContain('3/6 beat SOL')
      expect(text).toContain('Below $1M: 0/2 (0%)')
      expect(text).toContain('$1M or more: 2/3 (67%)')
      await checkArtwork(page, 'X PNG', artwork, ['Concentrated rally', '+8.17%', '+2.00%', '50%'])
    } else {
      const headline = '3 of 6 beat SOL over 24h'
      await expect(studio.getByRole('heading', { name: headline })).toBeVisible()
      expect(text).toContain(headline)
      expect(text).toMatch(/Removing RAY.*\+0\.33%/)
      if (format === 'Newsletter') {
        expect(text).toContain('Highest return: RAY +16.00%')
        await checkArtwork(page, 'Chart PNG', artwork, chartFacts)
      } else {
        expect(text).toContain('With equal weights, the basket returned +4.33%')
        await checkArtwork(page, 'PNG', null, [...chartFacts, '2 / 3 beat SOL', '0 / 2 beat SOL'])
      }
    }
  }
})
