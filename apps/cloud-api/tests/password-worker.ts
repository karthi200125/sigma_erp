import { hashPassword, verifyPassword } from '@saree/db-postgres'
import { passwordDerivation } from '../src/password-service'
import type { Bindings } from '../src/resources'

// Test entry point only. Exercise real workerd fetch and Web Crypto on synthetic data.
export default {
  async fetch(_request: Request, env: Bindings & { TEST_PORT?: string }) {
    let step = 'start'
    try {
      const derive = passwordDerivation(
        env,
        env.TEST_PORT
          ? async (url, init) => {
              step = 'sending'
              if (url !== 'https://test.onrender.com/derive') throw new Error('Unexpected endpoint')
              const response = await fetch('http://127.0.0.1:' + env.TEST_PORT + '/derive', init)
              step = 'status ' + response.status
              return response
            }
          : undefined,
      )
      if (!derive) throw new Error('Missing test bindings')
      const password = 'sigma-erp-compatibility-🧵'
      const stored =
        'pbkdf2-sha256$600000$0123456789abcdef0123456789abcdef$bbd3c62f4da00449220119ae1a572444e91bad2a703c583c37d09ea7b79c9b43'
      const ok =
        (await verifyPassword(password, stored, derive)) &&
        !(await verifyPassword(password + '!', stored, derive)) &&
        !(await verifyPassword(password, null, derive))
      return Response.json({ ok, created: await hashPassword(password, undefined, derive) })
    } catch {
      return new Response(step, { status: 503 })
    }
  },
}
