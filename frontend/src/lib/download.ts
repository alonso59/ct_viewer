export type CsvRows = (string | number | null | undefined)[][]

/** CSV text, one line per row; a cell with a quote, comma or line break is quoted */
export function toCsv(rows: CsvRows): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v)
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  return `${rows.map((r) => r.map(cell).join(',')).join('\n')}\n`
}

/** Download a file made in the browser */
export function saveBlob(name: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  // Revoke after the click has started the download (Firefox needs the URL a moment longer)
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
