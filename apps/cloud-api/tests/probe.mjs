import { unstable_dev } from 'wrangler'
import assert from 'node:assert/strict'
const worker = await unstable_dev('tests/mfa-worker.ts', {
  local: true,
  experimental: { disableExperimentalWarning: true },
})
try {
  const response = await worker.fetch()
  assert.equal(await response.text(), 'ok')
  console.log('Worker MFA probe passed')
} finally {
  await worker.stop()
}
