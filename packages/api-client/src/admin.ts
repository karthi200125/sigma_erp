import { errorCode, incidentId, presentProblem, problem } from '@saree/api-contracts/reliability'
import { adminPath, result, type List, type Query } from '@saree/api-contracts/admin'
export class AdminError extends Error {
  constructor(
    public status: number,
    code: unknown,
    public incident?: string,
  ) {
    super(errorCode.safeParse(code).data ?? 'UNAVAILABLE')
    this.incident = incidentId.safeParse(incident).data
  }
}
async function send(path: string, data: unknown) {
  const response = await fetch(adminPath + '/' + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Sigma-Admin': '1' },
    body: JSON.stringify(data),
  }).catch(() => {
    throw new AdminError(0, 'OFFLINE')
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok)
    throw new AdminError(
      response.status,
      (body as { code?: unknown } | null)?.code,
      response.headers?.get('X-Sigma-Incident') ?? undefined,
    )
  if (body === null) throw new AdminError(response.status, 'UNAVAILABLE')
  return body
}
let refresh: Promise<unknown> | undefined
export async function adminRequest<T>(
  path: string,
  schema: { parse: (v: unknown) => T },
  data: unknown = {},
): Promise<T> {
  try {
    return schema.parse(await send(path, data))
  } catch (e) {
    if (
      !(e instanceof AdminError) ||
      e.status !== 401 ||
      ['login', 'verify', 'setup', 'logout'].includes(path)
    )
      throw e
    try {
      await (refresh ??= send('refresh', {}).finally(() => {
        refresh = undefined
      }))
      return schema.parse(await send(path, data))
    } catch (err) {
      if (err instanceof AdminError && err.status === 401)
        window.dispatchEvent(new Event('sigma-expired'))
      throw err
    }
  }
}
export function adminList(path: List, filters: Partial<Query>) {
  return adminRequest(path, result, filters)
}

export function adminProblem(error: unknown, operation: 'read' | 'write' = 'write') {
  return presentProblem(
    error instanceof AdminError
      ? problem(error.message, operation, error.incident)
      : problem('UNAVAILABLE', operation),
  )
}

export function transientReadFailure(error: unknown) {
  return error instanceof AdminError && (error.status === 0 || error.status >= 500)
}
