import { Decimal } from 'decimal.js'
export function decimal(value: string) {
  const result = new Decimal(value)
  if (!result.isFinite()) throw new RangeError('Expected finite decimal')
  return result
}

// Sum validated values of one unit without changing Decimal's global configuration.
// Callers enforce their approved scale, input size and currency before aggregation.
export function exactTotal(values: readonly string[]): string {
  let whole = 1,
    fraction = 0
  for (const value of values) {
    if (typeof value !== 'string' || !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value))
      throw new RangeError('Expected a plain decimal string')
    const point = value.indexOf('.')
    whole = Math.max(whole, point === -1 ? value.length : point)
    if (point !== -1) fraction = Math.max(fraction, value.length - point - 1)
  }
  // Even the sum of all absolute values fits with these extra carry digits.
  const Sum = Decimal.clone({ precision: whole + fraction + String(values.length).length })
  let total = new Sum(0)
  for (const value of values) total = total.plus(value)
  if (!total.isFinite()) throw new RangeError('Total outside decimal range')
  return total.toFixed()
}
