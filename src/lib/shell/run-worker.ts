import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import type { QuickJSContext, QuickJSRuntime } from 'quickjs-emscripten-core'

const memoryLimitBytes = 32 * 1024 * 1024
const executionLimitMs = 5_000
const outputLimitBytes = 32 * 1024
const truncateNotice = '\n[output truncated]\n'
const outputContentLimitBytes = outputLimitBytes - new TextEncoder().encode(truncateNotice).byteLength
const encoder = new TextEncoder()

type RunRequest = {
  type: 'run'
  source: string
  filename: string
}

type WorkerRequest = RunRequest

let outputBytes = 0
let outputTruncated = false
let quickJS: Awaited<ReturnType<typeof newQuickJSWASMModuleFromVariant>>

function emitOutput(level: 'log' | 'info' | 'warn' | 'error', text: string) {
  if (outputTruncated) return
  const remaining = outputContentLimitBytes - outputBytes
  if (remaining <= 0) {
    const notice = truncateNotice.slice(0, outputLimitBytes - outputBytes)
    if (notice) self.postMessage({ type: 'output', level: 'warn', text: notice })
    outputTruncated = true
    return
  }

  const limitedText = text.slice(0, outputContentLimitBytes)
  let low = 0
  let high = limitedText.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (encoder.encode(limitedText.slice(0, middle)).byteLength <= remaining) low = middle
    else high = middle - 1
  }
  const output = limitedText.slice(0, low)
  outputBytes += encoder.encode(output).byteLength
  self.postMessage({ type: 'output', level, text: output })
  if (output.length < text.length) {
    const notice = truncateNotice.slice(0, outputLimitBytes - outputBytes)
    outputBytes += encoder.encode(notice).byteLength
    if (notice) self.postMessage({ type: 'output', level: 'warn', text: notice })
    outputTruncated = true
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  if (request.type !== 'run') return

  let runtime: QuickJSRuntime | undefined
  let context: QuickJSContext | undefined

  try {
    runtime = quickJS.newRuntime()
    runtime.setMemoryLimit(memoryLimitBytes)
    runtime.setMaxStackSize(1024 * 1024)
    const deadline = performance.now() + executionLimitMs
    runtime.setInterruptHandler(() => performance.now() >= deadline)
    context = runtime.newContext()

    const hostConsole = context.newFunction('__hostConsole', (levelHandle, textHandle) => {
      const level = context?.getString(levelHandle)
      const text = context?.getString(textHandle)
      if (
        (level === 'log' || level === 'info' || level === 'warn' || level === 'error') &&
        text !== undefined
      ) {
        emitOutput(level, `${text}\n`)
      }
      return context?.undefined
    })
    context.setProp(context.global, '__hostConsole', hostConsole)
    hostConsole.dispose()

    const prelude = `
      (() => {
        const emit = globalThis.__hostConsole;
        delete globalThis.__hostConsole;
        const format = value => {
          if (typeof value === "string") return value;
          try {
            const serialized = JSON.stringify(value);
            return serialized === undefined ? String(value) : serialized;
          } catch {
            return String(value);
          }
        };
        Object.defineProperty(globalThis, "console", {
        value: Object.freeze({
          log: (...args) => emit("log", args.map(format).join(" ")),
          info: (...args) => emit("info", args.map(format).join(" ")),
          warn: (...args) => emit("warn", args.map(format).join(" ")),
          error: (...args) => emit("error", args.map(format).join(" "))
        }),
        configurable: false,
        writable: false
        });
        Object.defineProperty(globalThis, "workspace", {
          value: Object.freeze({ fileName: ${JSON.stringify(request.filename)} }),
          configurable: false,
          writable: false
        });
      })();
    `
    const preludeResult = context.evalCode(prelude, request.filename)
    if (preludeResult.error) {
      const message = context.dump(preludeResult.error)
      preludeResult.error.dispose()
      emitOutput('error', `Could not initialize script helpers: ${String(message)}\n`)
      self.postMessage({ type: 'error' })
      return
    }
    preludeResult.value.dispose()

    self.postMessage({ type: 'started' })
    const result = context.evalCode(request.source, request.filename)
    if (result.error) {
      const error = context.dump(result.error)
      result.error.dispose()
      const errorValue = typeof error === 'object' && error !== null
        ? error as { name?: unknown; message?: unknown; stack?: unknown }
        : undefined
      const message = typeof errorValue?.message === 'string'
        ? errorValue.message
        : String(error)
      const stack = typeof errorValue?.stack === 'string' ? errorValue.stack : ''
      const escapedFilename = request.filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const line = stack.match(new RegExp(`${escapedFilename}:(\\d+)(?::\\d+)?`))?.[1]
      const errorMessage = performance.now() >= deadline
        ? `Execution timed out after ${executionLimitMs / 1000} seconds.`
        : `${typeof errorValue?.name === 'string' ? `${errorValue.name}: ` : ''}${message}${line ? ` (line ${line})` : ''}`
      emitOutput('error', `${errorMessage}\n`)
      self.postMessage({ type: 'error' })
    } else {
      result.value.dispose()
      self.postMessage({ type: 'done' })
    }
  } catch (error) {
    emitOutput('error', `${error instanceof Error ? error.message : 'JavaScript execution failed.'}\n`)
    self.postMessage({ type: 'error' })
  } finally {
    context?.dispose()
    runtime?.dispose()
  }
}

void newQuickJSWASMModuleFromVariant(RELEASE_SYNC)
  .then((module) => {
    quickJS = module
    self.postMessage({ type: 'ready' })
  })
  .catch((error: unknown) => {
    emitOutput(
      'error',
      `${error instanceof Error ? `QuickJS could not initialize: ${error.message}` : 'QuickJS could not initialize.'}\n`,
    )
    self.postMessage({ type: 'error' })
  })
