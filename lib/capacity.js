// Per process; independent of per-IP, upstream frame and connection budgets.
export const streamLimit = Number(process.env.TIDECHECK_STREAM_LIMIT ?? 24)
if (!Number.isInteger(streamLimit) || streamLimit < 1 || streamLimit > 128)
  throw new Error('Invalid TIDECHECK_STREAM_LIMIT (expected 1–128)')
