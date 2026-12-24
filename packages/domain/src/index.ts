import { Decimal } from 'decimal.js'
export function decimal(value: string) {
  const result = new Decimal(value)
  if (!result.isFinite()) throw new RangeError('Expected finite decimal')
  return result
}
