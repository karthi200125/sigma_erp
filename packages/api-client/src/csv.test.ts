import { expect, it } from 'vitest'
import { csvCell, directoryCsv } from './csv'

it('quotes separators and multiline values and neutralizes formula prefixes', () => {
  expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"')
  for (const s of ['=1', ' +1', '-1', '@a', '\ttext', '\rtext', '\u200b=1', '\uff1d1'])
    expect(csvCell(s)).toBe('"\'' + s + '"')
})
const row = { id: 'a', text: 'Hello' }
const first = { total: 2, rows: [row] }
it('keeps internal identifiers out of the selected directory fields', async () => {
  const text = await directoryCsv(
    ['Name'],
    1,
    async (page) => (page === 1 ? first : { total: 2, rows: [{ id: 'b', text: '=1' }] }),
    (r) => [r.text],
  )
  expect(text).toBe('\uFEFF"Name"\r\n"Hello"\r\n"\'=1"')
})
it('withholds changed, incomplete and repeated pages', async () => {
  for (const next of [
    first,
    { ...first, total: 1 },
    { ...first, rows: [] },
    { ...first, rows: [{ ...row, id: '' }] },
  ]) {
    await expect(
      directoryCsv(
        ['Name'],
        1,
        async (page) => (page === 1 ? first : next),
        (r) => [r.text],
      ),
    ).rejects.toThrow('CONFLICT')
  }
})
