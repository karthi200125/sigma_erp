import type { QueryClient } from '@tanstack/react-query'
import { affected } from '@saree/api-contracts/reliability'
export function refresh(client: QueryClient, action: string, defer = false) {
  const resources = affected(action)
  return client.invalidateQueries({
    predicate: (q) => resources.has(String(q.queryKey[0])),
    refetchType: defer ? 'none' : 'active',
  })
}
