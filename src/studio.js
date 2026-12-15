import { pct, rate, stamp } from './analytics.js'
import { chainCredit, marketCredit, permalink, poolCredit, reportText, research, withLiquidity } from './research.js'
import { points } from './trends.js'
import { yesterday } from './studioHistory.js'

export const formats = ['Full report', 'Daily recap', 'Weekly note', 'X thread', 'Newsletter']

function rangeFacts(rows) {
  let best = rows[0]
  let worst = rows[0]
  for (const row of rows) {
    if (row.change > best.change) best = row
    if (row.change < worst.change) worst = row
  }
  // The canonical ID is unambiguous and bounded even if a provider sends an oversized symbol.
  const describe = ({ symbol, id, change, edge }) =>
    `${/^[A-Za-z0-9_-]{1,16}$/.test(symbol) ? symbol : id} ${pct(change)} (${points(edge)} pp vs SOL)`
  if (rows.length === 1) return [`${describe(best)}.`]
  if (best === worst) return [`All ${rows.length} tokens returned ${pct(best.change)}.`]
  return [`Highest return: ${describe(best)}.`, `Lowest return: ${describe(worst)}.`]
}

function weeklyPath({ line, benchmark, times }) {
  let low = 0
  let high = 0
  const gap = (i) => line[i] - benchmark[i]
  for (let i = 1; i < line.length; i++) {
    if (gap(i) < gap(low)) low = i
    if (gap(i) > gap(high)) high = i
  }
  if (low === high) return 'The basket matched SOL at every sampled point this week.'
  const reading = (i) => `${points(gap(i))} pp near ${stamp(times[i])}`
  return `The basket’s cumulative return relative to SOL ranged from ${reading(low)} to ${reading(high)}. It ended the week at ${points(line.at(-1) - benchmark.at(-1))} pp.`
}

function coverageNotes({ selected, reserves, stats, scan }, view, data) {
  const total = stats.all.total
  const notes = []
  const source = data.pro ? '' : chainCredit
  function add(text, source = '') {
    notes.push({ text, source })
  }
  if (total < selected) add(`${selected - total}/${selected} lack a window return. They are excluded, not counted as losses.`)
  if (reserves < total) add(`${total - reserves}/${total} lack reserves. They are outside both reserve groups${stats.useReserves ? ' and carry no weight' : ''}.`, source)
  if (stats.useReserves && stats.rows.some((row) => row.reserve === 0))
    add('Reported zero reserves count toward breadth but carry no basket weight.', source)
  if (view.weight === 'Reserve weight' && !stats.useReserves)
    add('No positive reserves available. The basket uses equal weights instead.', source)
  if (stats.endpointsOnly) add('Incomplete price history. Only window endpoints are shown.')
  if (scan.rows.length < scan.total) add(scan.rows.length
    ? `Only ${scan.rows.length}/${scan.total} have matched pool and price history. Other tokens are excluded from the TVL scan.`
    : 'No aligned price and pool history available. This does not imply zero TVL or no divergence.', scan.rows.length ? poolCredit : '')
  return notes
}

const comparison = 'Yesterday → latest · adjacent 24h windows'

// X counts URLs as 23 characters. Charge at least that much for short
// user-supplied links, even if the platform does not recognize the URL.
function postWeight(text) {
  let weight = 0
  for (const char of text) weight += char.charCodeAt(0) < 128 ? 1 : 2
  for (const [link] of text.matchAll(/(?:https?:\/\/|www\.)\S+/gi)) weight += Math.max(0, 23 - link.length)
  return weight
}

function threadTopics({ regime, stats, scan, fragility }, data, prior, coverage) {
  const { line, benchmark, all, small, large, rows, useReserves } = stats
  const topics = []
  function add(name, source, ...facts) {
    topics.push({ name, source, facts })
  }

  const reserves = data.pro ? '' : chainCredit
  const basis = stats.approximate ? `USD quotes fetched ${stamp(data.fetched)}` : `USD closes through ${stamp(stats.times.at(-1))}`
  add(null, useReserves && reserves,
    `${all.wins}/${all.total} beat SOL. ${basis}.`,
    `${useReserves ? 'Current reserve weights' : 'Equal weights'}: basket ${pct(line.at(-1))} vs SOL ${pct(benchmark.at(-1))}.`,
  )
  add(comparison, useReserves && reserves, 'Prior 24h → latest 24h.', ...prior)
  if (regime) {
    // Keep the proxy and its caveat together, even with two source links.
    if (regime.usesReserves) {
      add(regime.title, reserves, `${regime.title}. The basket fell. Tokens with $1M+ in reserves fared better on average. Not proof of flows.`)
    } else {
      const [lead, ...evidence] = regime.body.split(/(?<=\.) /)
      add(regime.title, useReserves && reserves, `${regime.title}. ${lead}`, ...evidence)
    }
  }

  if (fragility.score != null) {
    add(fragility.title, reserves, `Rally Fragility Index: ${fragility.score}/100. Omit one factor: ${fragility.low}–${fragility.high}. Not a probability.`)
  }
  const groups = []
  if (small.total) groups.push(`Below $1M: ${small.wins}/${small.total} (${rate(small)}).`)
  if (large.total) groups.push(`$1M or more: ${large.wins}/${large.total} (${rate(large)}).`)
  const missing = rows.length - small.total - large.total
  if (missing) groups.push(`No reserves data: ${missing}/${rows.length}.`)
  if (missing < rows.length) add('Reserve breakdown', reserves, `Beat SOL by current Solana reserves:\n${groups.join('\n')}`)
  else add('Reserve breakdown', '', `No reserve breakdown: data unavailable for all ${rows.length} tokens.`)

  add('Return range', '', ...rangeFacts(rows))
  if (scan.rows.length) {
    add('Pool check', poolCredit,
      `${scan.window}: ${scan.rows.length}/${scan.total} tokens compared.`,
      `Est. price up, TVL down: ${scan.up}; price down, TVL up: ${scan.down}. TVL is not net flow.`,
    )
  } else add('Pool check', '', scan.summary)
  for (const { source, text } of coverage) add(null, source, text)
  return topics
}

function thread(title, topics) {
  const posts = []
  for (const { source, facts } of topics) {
    const footer = `\n${marketCredit}${source ? `\n${source}` : ''}`
    const limit = 280 - 8 - postWeight(`${title}\n${footer.replace(/https:\/\/\S+/g, 'x'.repeat(23))}`)
    let body = ''
    function flush() {
      posts.push(`${title}\n${body.trimEnd()}${footer}`)
      body = ''
    }
    for (const fact of facts) {
      if (body && postWeight(body) + 1 + postWeight(fact) > limit) flush()
      if (postWeight(fact) <= limit) {
        body += body ? ` ${fact}` : fact
        continue
      }
      // A long editorial paragraph can span several independently credited posts.
      let cost = 0
      for (const word of fact.split(/(\s+)/)) {
        const length = postWeight(word)
        if (cost && cost + length > limit) {
          flush()
          cost = 0
        }
        if (!cost && !word.trim()) continue
        if (length <= limit || /^https?:\/\/\S+$/i.test(word)) {
          body += word
          cost += length
          continue
        }
        for (const char of word) {
          const size = char.charCodeAt(0) < 128 ? 1 : 2
          if (cost + size > limit) {
            flush()
            cost = 0
          }
          body += char
          cost += size
        }
      }
    }
    if (body) flush()
  }
  return posts.map((post, i) => `${i + 1}/${posts.length} ${post}`)
}

export function reviseEdition(base, data, { headline, body, hidden = [] } = {}) {
  const { preview, format, link, topics } = base
  const customHeadline = headline?.trim()
  const summary = body?.trim()
  const includeFigures = !topics && (customHeadline || summary)
  const sections = hidden.length || includeFigures ? preview.sections.filter(([name]) => !hidden.includes(name)) : preview.sections
  if (includeFigures) {
    const { all, line, benchmark, useReserves } = preview.stats
    sections.unshift(['Return figures', `${all.wins}/${all.total} beat SOL. ${useReserves ? 'Current reserve' : 'Equal'} weight: basket ${pct(line.at(-1))} vs SOL ${pct(benchmark.at(-1))}.`])
  }
  const edited = {
    ...preview,
    customHeadline,
    omitRegime: hidden.includes(preview.regime?.title),
    headline: customHeadline || preview.headline,
    summary: summary || preview.summary,
    sections,
  }
  let posts = null
  if (topics) {
    const selected = topics.filter(({ name }) => !name || !hidden.includes(name))
    if (customHeadline || summary) selected.unshift({
      source: data.pro ? '' : chainCredit,
      facts: [customHeadline, summary].filter(Boolean),
    })
    posts = thread(preview.title, selected)
  }
  const subject = format === 'Newsletter' ? 'Subject: ' : ''
  const text = posts ? posts.join('\n\n') : subject + reportText(edited, data, link)
  return { ...base, preview: edited, text, posts }
}

export function prepareEdition({ result, data, link, view, liquidity, loading }, format) {
  const daily = format === 'Daily recap'
  const weekly = format === 'Weekly note'
  const period = daily ? '24H' : weekly ? '7D' : view.period
  let study = result
  if (daily || weekly) {
    const selection = { ...view, period }
    study = withLiquidity(research(data, selection), liquidity, loading)
    link = permalink(link, selection)
  }
  if (loading) return { study, preview: study, format, period, link, text: '', posts: null }
  const { sections, stats, title, scan } = study
  let preview = study
  const score = study.fragility.score == null ? [] : [[study.fragility.title, `${study.fragility.body} ${study.fragility.detail}.`]]
  if (daily) {
    preview = {
      ...study,
      title: `Daily market recap · ${title}`,
      sections: [
        ...(study.regime ? [sections[0]] : []),
        ...score,
        ['Today’s range', rangeFacts(stats.rows).join(' ')],
        ['Sector momentum · sampled 24h', study.model.rotationSummary],
        ['Pool check', scan.summary],
      ],
    }
  } else if (weekly) {
    preview = {
      ...study,
      title: `Weekly research note · ${title}`,
      sections: stats.endpointsOnly ? sections : [['The week vs SOL · hourly samples', weeklyPath(stats)], ...sections],
    }
  } else if (format === 'Newsletter') {
    const lead = study.insights.find(({ body }) => body !== study.summary && body !== study.regime?.body)
    preview = {
      ...study,
      sections: [
        ...(study.regime ? [sections[0]] : []),
        ...score,
        ...(lead ? [[lead.title, lead.body]] : []),
        ['Across the basket', rangeFacts(stats.rows).join(' ')],
        ['Liquidity watch', scan.summary],
      ],
    }
  }
  const notes = coverageNotes(study, view, data)
  const coverage = notes.map(({ text }) => text)
  const prior = yesterday(study, data.sol)
  const topics = format === 'X thread' ? threadTopics(study, data, prior, notes) : null
  preview = {
    ...preview,
    notes: [preview.notes, ...coverage].join(' '),
    sections: topics
      ? topics.filter(({ name }) => name).map(({ name, facts }) => [name, facts.join(' ')])
      : [[comparison, prior.join(' ')], ...preview.sections],
  }
  return reviseEdition({ study, preview, format, period, link, topics, coverage }, data)
}
