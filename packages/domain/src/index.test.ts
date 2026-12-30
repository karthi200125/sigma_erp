import { it, expect } from 'vitest'
import { decimal, exactTotal } from '.'
it('adds base ten values', () => {
  expect(decimal('0.1').plus(decimal('0.2')).toString()).toBe('0.3')
  expect(() => decimal('NaN')).toThrow()
})

it('sums large and small values without rounding or changing the shared context', () => {
  const before = decimal('1').div(3).toString()
  expect(exactTotal(['999999999999999999999999.99', '0.01'])).toBe('1000000000000000000000000')
  expect(
    exactTotal(['999999999999999999999999', '0.00000000000000000001', '-999999999999999999999999']),
  ).toBe('0.00000000000000000001')
  expect(exactTotal(Array<string>(1000).fill('0.01'))).toBe('10')
  expect(exactTotal([])).toBe('0')
  expect(decimal('1').div(3).toString()).toBe(before)
  for (const value of ['NaN', 'Infinity', '0xff', '1e3', ' 2', '1,000', ''])
    expect(() => exactTotal([value])).toThrow()
})
