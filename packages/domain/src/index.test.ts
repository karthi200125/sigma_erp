import { it, expect } from 'vitest'
import { decimal } from '.'
it('adds base ten values', () => {
  expect(decimal('0.1').plus(decimal('0.2')).toString()).toBe('0.3')
  expect(() => decimal('NaN')).toThrow()
})
