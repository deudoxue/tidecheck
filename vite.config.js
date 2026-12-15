import { defineConfig, loadEnv } from 'vite'
import market from './api/market.js'
import liquidity from './api/liquidity.js'
import history from './api/history.js'
import candles from './api/candles.js'
import chain from './api/chain.js'
import stream from './api/stream.js'

function localApi(server) {
  const mode = server.config.mode
  if (mode === 'public') delete process.env.COINGECKO_PRO_API_KEY
  else {
    const { COINGECKO_PRO_API_KEY } = loadEnv(mode, process.cwd(), 'COINGECKO_')
    if (COINGECKO_PRO_API_KEY) process.env.COINGECKO_PRO_API_KEY = COINGECKO_PRO_API_KEY
  }
  server.middlewares.use('/api/market', market)
  server.middlewares.use('/api/liquidity', liquidity)
  server.middlewares.use('/api/history', history)
  server.middlewares.use('/api/candles', candles)
  server.middlewares.use('/api/chain', chain)
  server.middlewares.use('/api/stream', stream)
  server.middlewares.use('/api', (_req, res) => res.writeHead(404).end())
}

const jsx = { runtime: 'automatic', importSource: 'preact' }

export default defineConfig({
  server: {
    cors: false,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/.submission/**'] },
  },
  preview: { cors: false },
  envPrefix: [],
  oxc: { jsx },
  optimizeDeps: { rolldownOptions: { transform: { jsx } } },
  plugins: [{ name: 'market-api', configureServer: localApi, configurePreviewServer: localApi }],
})
