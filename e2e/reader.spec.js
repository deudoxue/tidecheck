import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { fileURLToPath } from 'node:url'

const button = (page, name) => page.getByRole('button', { name, exact: true })

test('a slow market has a loading state, an unavailable market keeps the historical guide usable', async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers()
  await page.route('**/api/market', async (route) => {
    await promise
    await route.abort('internetdisconnected')
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  try {
    await expect(page.getByText('Loading Solana markets…')).toBeVisible()
  } finally { resolve() }
  await button(page, 'Browse historical examples').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Not live')
  await button(dialog, 'History').click()
  await expect(dialog).toContainText('Can outperformance still mean a loss?')
  await expect.poll(() => dialog.locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await button(page, 'Privacy policy').click()
  await expect(dialog).toContainText('local storage')
  await button(dialog, 'Terms of use').click()
  await expect(dialog).toContainText('Financial disclaimer')
})

test('narrow screens can read the guide and follow the source with no layout overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route('**/api/market', (route) => route.abort())
  await page.goto('/?tour=1')
  const guide = page.getByRole('dialog')
  await button(guide, 'Onchain').click()
  await expect(guide).toContainText('JUP')
  await expect(guide.getByRole('link', { name: 'CoinGecko API' })).toHaveAttribute('href', 'https://www.coingecko.com/en/api/')
  expect(await guide.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
  await button(guide, 'Close').click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('keyboard samples, a verdict reversal distinct from largest impact and offline recovery', async ({ page, context }) => {
  const fetched = Date.now()
  const asset = (id, symbol, change) => ({
    id, symbol, sector: 'DeFi', price: 100 + change, reserve: 800000, volume: 1200,
    updated: new Date(fetched).toISOString(), prices: Array(168).fill(100), '7D': change, '24H': change,
  })
  const data = {
    size: 3, pro: false, fetched, sol: asset('solana', 'SOL', 0),
    tokens: [asset('raydium', 'RAY', 12), asset('kamino', 'KMNO', 9), asset('jupiter-exchange-solana', 'JUP', -15)],
  }
  let offline = false
  await page.route('**/api/market*', (route) => offline ? route.abort('internetdisconnected') : route.fulfill({ json: data }))
  await page.route('**/api/liquidity', (route) => route.abort())
  await page.goto('/')
  const chart = page.getByRole('slider', { name: /7D returns/ })
  await chart.press('Home')
  await expect(chart).toHaveAttribute('aria-valuenow', '0')
  await chart.press('ArrowRight')
  await expect(chart).toHaveAttribute('aria-valuenow', '1')
  await page.locator('.regime-link').click()
  await expect(page.getByRole('dialog')).toContainText('Classification rules')
  await button(page, 'Close').click()
  const story = button(page, 'Explore today’s story')
  await story.click()
  await expect(page.getByRole('dialog')).toContainText('Removing RAY')
  await expect(button(page, 'Inspect RAY and its pool')).toBeVisible()
  await button(page, 'Close').click()
  offline = true
  await context.setOffline(true)
  await button(page, 'Refresh data').click()
  await expect(page.getByText('Stale data')).toBeVisible()
  await expect(story).toBeDisabled()
  offline = false
  await context.setOffline(false)
  await expect(story).toBeEnabled()
})

test('a failed lazy chunk does not remove the navigation or policy links', async ({ page }) => {
  await page.route('**/api/market', (route) => route.abort())
  await page.route('**/assets/ResearchGuide-*.js', (route) => route.abort())
  await page.goto('/?tour=1')
  await expect(page.getByRole('dialog')).toContainText('Research guide unavailable')
  await button(page.getByRole('dialog'), 'Close').click()
  await button(page, 'Terms of use').click()
  await expect(page.getByRole('dialog')).toContainText('Financial disclaimer')
})

test('only chart embeds may be framed and canonical metadata drops unrecognized parameters', async ({ request, baseURL }) => {
  const page = await request.get('/?sector=DeFi&period=90D&unrelated=secret-marker')
  expect(page.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  const html = await page.text()
  expect(html).toContain('DeFi · 90D')
  expect(html).toContain(`${baseURL}/share.png?period=90D&amp;sector=DeFi`)
  expect(html).not.toContain('secret-marker')
  const embed = await request.get('/?embed=1')
  expect(embed.headers()['content-security-policy']).toContain("frame-ancestors 'self' https:")
  expect(embed.headers()['x-frame-options']).toBeUndefined()
  for (const path of ['/.env', '/.submission/tidecheck.md', '/server.js', '/api/unknown']) {
    expect((await request.get(path)).status()).toBe(404)
  }
  expect((await request.get('/api/market?part=invalid')).status()).toBe(400)
  expect((await request.get('/api/market', { headers: { Origin: 'https://bad.example' } })).status()).toBe(403)
  expect((await request.get('/api/history')).status()).toBe(503)
  const send = (data) => request.post('/api/vitals', { data, headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain' } })
  expect((await send('{"lcp":123}')).status()).toBe(204)
  expect((await send('{"address":"secret"}')).status()).toBe(400)
  expect((await send('0'.repeat(101))).status()).toBe(413)
})

test('the historical example and data source are announced by the virtual screen reader', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Run the assistive technology simulator once')
  await page.route('**/api/market', (route) => route.abort())
  await page.route('**/reader.js', (route) => route.fulfill({ path: fileURLToPath(import.meta.resolve('@guidepup/virtual-screen-reader/browser.js')), contentType: 'text/javascript' }))
  await page.goto('/?tour=1')
  await expect(page.getByText('Did one token carry the week?')).toBeVisible()
  const spoken = await page.getByRole('dialog').evaluate(async (container) => {
    const { virtual } = await import('/reader.js')
    await virtual.start({ container })
    try {
      for (let i = 0; i < 80 && await virtual.lastSpokenPhrase() !== 'end of document'; i++) await virtual.next()
      return (await virtual.spokenPhraseLog()).join('\n')
    } finally { await virtual.stop() }
  })
  expect(spoken).toContain('Did one token carry the week?')
  expect(spoken).toContain('Not live')
  expect(spoken).toContain('CoinGecko API')
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)])).toEqual([])
})
