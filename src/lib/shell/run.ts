import type { ShellContext } from './commands'

const executionTimeoutMs = 5_000

type WorkerMessage =
  | { type: 'ready' }
  | { type: 'output'; level: 'log' | 'info' | 'warn' | 'error'; text: string }
  | { type: 'done' }
  | { type: 'error' }

export function executeJavaScript(
  filename: string,
  source: string,
  context: ShellContext,
): Promise<void> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./run-worker.ts', import.meta.url), { type: 'module' })
    let timer: ReturnType<typeof setTimeout> | undefined
    let finished = false

    const finish = (message?: string) => {
      if (finished) return
      finished = true
      if (timer) clearTimeout(timer)
      worker.terminate()
      if (message) {
        context.stderr(`run: ${message}\n`)
        context.reportConsole('error', `run ${filename}: ${message}`)
      }
      resolve()
    }

    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data
      if (message.type === 'ready') {
        timer = setTimeout(() => {
          finish(`execution timed out after ${executionTimeoutMs / 1000} seconds`)
        }, executionTimeoutMs)
        worker.postMessage({ type: 'run', source, filename })
      } else if (message.type === 'output') {
        if (message.level === 'error') {
          context.stderr(message.text)
        } else {
          context.stdout(message.text)
        }
        context.reportConsole(message.level, message.text.trimEnd())
      } else if (message.type === 'error') {
        finish()
      } else if (message.type === 'done') {
        context.stdout(`Finished ${filename}.\n`)
        finish()
      }
    }
    worker.onerror = (event) => {
      event.preventDefault()
      finish(event.message || 'worker failed.')
    }
    worker.onmessageerror = () => finish('could not read the worker response.')
  })
}
