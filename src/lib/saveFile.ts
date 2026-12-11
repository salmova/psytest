interface Downloads { save(r: { filename: string; data: Blob }): Promise<unknown> }
declare global { interface Window { claude?: { use(name: 'downloads'): Promise<Downloads | null> } } }

/** На обычном сайте скачивает файл ссылкой, на демо-странице claude.ai через её собственный механизм. */
export async function saveFile(filename: string, data: string | Uint8Array<ArrayBuffer>): Promise<{ text: string; ok: boolean }> {
  const blob = new Blob([data])
  if (window.claude?.use) {
    try {
      const downloads = await window.claude.use('downloads')
      if (!downloads) return { text: 'Здесь скачивание недоступно. Откройте страницу в браузере на компьютере.', ok: false }
      await downloads.save({ filename, data: blob })
      return { text: `Файл ${filename} сохранён.`, ok: true }
    } catch (e) {
      return (e as { code?: string }).code === 'declined' ? { text: 'Скачивание отменено.', ok: true } : { text: 'Не удалось сохранить файл. Попробуйте ещё раз.', ok: false }
    }
  }
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: filename }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return { text: `Файл ${filename} скачивается.`, ok: true }
}
