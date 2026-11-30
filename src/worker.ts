/** Read one bounded listener address from a managed Python process. */
import type { SubprocessHandle } from '@deepseek-ai/dsh-subprocess'

/**
 * Wait for the worker's loopback listener or its startup failure.
 * @param worker - process with a piped readiness frame.
 * @param signal - activation cancellation and startup deadline.
 * @returns The assigned port.
 */
export async function readPort(worker: SubprocessHandle, signal: AbortSignal): Promise<number> {
  const output = worker.stdout
  if (!output) throw new Error('digital-human: worker stdout is unavailable')
  signal.throwIfAborted()
  const ready = Promise.withResolvers<number>()
  let data = ''
  const onData = (chunk: Buffer): void => {
    data += chunk.toString('utf8')
    if (data.length > 1024) { ready.reject(new Error('digital-human: invalid readiness frame')); return }
    const newline = data.indexOf('\n')
    if (newline < 0) return
    try {
      const frame: unknown = JSON.parse(data.slice(0, newline))
      if (frame && typeof frame === 'object' && 'port' in frame && typeof frame.port === 'number'
        && Number.isInteger(frame.port) && frame.port > 0 && frame.port <= 65535) {
        ready.resolve(frame.port)
        return
      }
      ready.reject(new Error('digital-human: invalid worker port'))
    } catch (error) {
      ready.reject(error)
    }
  }
  const abort = (): void => ready.reject(signal.reason)
  output.on('data', onData)
  output.on('error', ready.reject)
  signal.addEventListener('abort', abort, { once: true })
  void worker.done.then(() => ready.reject(new Error('digital-human: worker exited during startup')), ready.reject)
  try {
    return await ready.promise
  } finally {
    output.off('data', onData)
    output.off('error', ready.reject)
    signal.removeEventListener('abort', abort)
    output.resume()
  }
}
