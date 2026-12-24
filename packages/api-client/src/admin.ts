import { adminPath, result, type List, type Query } from '@saree/api-contracts/admin'
export class AdminError extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code)
  }
}
async function send(path: string, data: unknown) {
  const response = await fetch(adminPath + '/' + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Sigma-Admin': '1' },
    body: JSON.stringify(data),
  })
  const body: unknown = await response.json()
  if (!response.ok)
    throw new AdminError(
      response.status,
      String((body as { code?: unknown }).code ?? 'UNAVAILABLE'),
    )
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
