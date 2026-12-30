// Quote every cell. Protect formula prefixes even after spreadsheet normalization.
export function csvCell(text: string) {
  const prefix = /^[\s\p{Cf}]*[=+@-]/u.test(text.normalize('NFKC')) || /^[\t\r\n]/.test(text)
  return '"' + (prefix ? "'" : '') + text.replaceAll('"', '""') + '"'
}

// For small directories only. Detect page drift without claiming snapshot isolation.
export async function directoryCsv<T extends Record<string, unknown>>(
  headers: readonly string[],
  size: number,
  fetchPage: (page: number, size: number) => Promise<{ rows: T[]; total: number }>,
  cells: (row: T) => readonly string[],
) {
  if (!Number.isSafeInteger(size) || size <= 0 || !headers.length) throw Error('INVALID_REQUEST')
  const seen = new Set<string>()
  const lines = [headers.map(csvCell).join(',')]
  let expected: number | undefined
  for (let page = 1; ; page++) {
    const { rows, total } = await fetchPage(page, size)
    expected ??= total
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      total !== expected ||
      rows.length !== Math.min(size, total - seen.size)
    )
      throw Error('CONFLICT')
    for (const row of rows) {
      if (typeof row.id !== 'string' || !row.id || seen.has(row.id)) throw Error('CONFLICT')
      seen.add(row.id)
      const values = cells(row)
      if (values.length !== headers.length) throw Error('INVALID_REQUEST')
      lines.push(values.map(csvCell).join(','))
    }
    if (seen.size === total) return '\uFEFF' + lines.join('\r\n')
  }
}
