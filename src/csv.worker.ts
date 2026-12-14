import { resumeCsv } from './catalog'
import { parseCsv } from './csv'
import { ReadingError } from './reading'

self.onmessage = async ({ data }) => {
  try {
    if (data.file) {
      const bytes = await data.file.arrayBuffer()
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      self.postMessage({ csv: parseCsv(text) })
    } else {
      const preview = await resumeCsv(data.ticket, (done, total) => self.postMessage({ done, total }))
      self.postMessage({ preview })
    }
  } catch (error) {
    self.postMessage({ error: error instanceof ReadingError ? error.message :
      data.file ? 'Couldn’t read this file. Choose a UTF‑8 CSV.' : 'Couldn’t finish checking rows. Free up space and resume.' })
  }
}
