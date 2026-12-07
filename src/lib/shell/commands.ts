import {
  createFile as createProjectFile,
  createFolder as createProjectFolder,
  listDir as listProjectDir,
  readFile as readProjectFile,
  remove as removeProjectEntry,
  rename as renameProjectEntry,
  writeFile as writeProjectFile,
} from '../fs'
import type { FileSystemEntry } from '../fs'
import { baseName, parentPath, resolvePath } from './parser'

export type ShellEntry = Omit<FileSystemEntry, 'path'> & { path: string }

export type ShellFileSystem = {
  listDir(path: string): Promise<ShellEntry[]>
  readFile(path: string): Promise<string>
  writeFile(path: string, contents: string): Promise<void>
  createFile(path: string, contents?: string): Promise<void>
  createFolder(path: string): Promise<void>
  remove(path: string): Promise<void>
  rename(source: string, destination: string): Promise<void>
}

export type ShellContext = {
  cwd: string
  fs: ShellFileSystem
  stdout: (text: string) => void
  stderr: (text: string) => void
  reportConsole: (level: 'log' | 'info' | 'warn' | 'error', message: string) => void
  history: readonly string[]
}

export type ShellCommand = (args: string[], context: ShellContext) => void | Promise<void>

export const commandRegistry = new Map<string, ShellCommand>()

function register(name: string, command: ShellCommand): void {
  commandRegistry.set(name, command)
}

function outputLine(context: ShellContext, text = ''): void {
  context.stdout(`${text}\n`)
}

function parseOptions(args: string[], allowed: string): { flags: Set<string>; paths: string[] } {
  const flags = new Set<string>()
  const paths: string[] = []
  let readingOptions = true
  for (const arg of args) {
    if (readingOptions && arg === '--') {
      readingOptions = false
    } else if (readingOptions && arg.startsWith('-') && arg !== '-') {
      for (const flag of arg.slice(1)) {
        if (!allowed.includes(flag)) throw new Error(`Unknown option: -${flag}`)
        flags.add(flag)
      }
    } else {
      paths.push(arg)
    }
  }
  return { flags, paths }
}

async function entryAt(context: ShellContext, path: string): Promise<ShellEntry | undefined> {
  if (path === '/') return { name: '/', path: '/', kind: 'directory' }
  const entries = await context.fs.listDir(parentPath(path))
  return entries.find((entry) => entry.name === baseName(path))
}

async function ensureParent(context: ShellContext, path: string): Promise<void> {
  const parent = parentPath(path)
  await context.fs.listDir(parent)
}

register('help', (_args, context) => {
  outputLine(context, `Available commands: ${[...commandRegistry.keys()].sort().join(' ')}`)
})

register('pwd', (_args, context) => outputLine(context, context.cwd))

register('ls', async (args, context) => {
  const { flags, paths } = parseOptions(args, 'al')
  if (paths.length > 1) throw new Error('Usage: ls [-a] [-l] [path]')
  const path = resolvePath(context.cwd, paths[0] ?? '')
  const entries = await context.fs.listDir(path)
  const visible = entries.filter((entry) => flags.has('a') || !entry.name.startsWith('.'))
  for (const entry of visible) {
    outputLine(context, flags.has('l')
      ? `${entry.kind === 'directory' ? 'd' : '-'}  ${entry.name}`
      : entry.name)
  }
})

register('cd', async (args, context) => {
  if (args.length > 1) throw new Error('Usage: cd [path]')
  const path = resolvePath(context.cwd, args[0] ?? '/')
  await context.fs.listDir(path)
  context.cwd = path
})

register('cat', async (args, context) => {
  if (args.length === 0) throw new Error('Usage: cat file...')
  for (const arg of args) {
    const path = resolvePath(context.cwd, arg)
    const contents = await context.fs.readFile(path)
    context.stdout(contents)
    if (contents && !contents.endsWith('\n')) context.stdout('\n')
  }
})

register('run', async (args, context) => {
  if (args.length !== 1) throw new Error('Usage: run <file.js>')
  const path = resolvePath(context.cwd, args[0])
  if (!path.toLowerCase().endsWith('.js')) {
    throw new Error('Only JavaScript (.js) files can be run.')
  }
  const entry = await entryAt(context, path)
  if (!entry || entry.kind !== 'file') {
    throw new Error(`File not found: ${args[0]}`)
  }

  const source = await context.fs.readFile(path)
  context.stdout(`Running ${path} in the QuickJS sandbox...\n`)
  const { executeJavaScript } = await import('./run')
  await executeJavaScript(path, source, context)
})

register('mkdir', async (args, context) => {
  const { flags, paths } = parseOptions(args, 'p')
  if (paths.length === 0) throw new Error('Usage: mkdir [-p] directory...')

  for (const input of paths) {
    const path = resolvePath(context.cwd, input)
    if (path === '/') {
      if (flags.has('p')) continue
      throw new Error('The project root already exists.')
    }
    if (flags.has('p')) {
      const segments = path.slice(1).split('/')
      let current = '/'
      for (const segment of segments) {
        current = resolvePath(current, segment)
        const existing = await entryAt(context, current)
        if (existing?.kind === 'file') throw new Error(`Not a directory: ${current}`)
        if (!existing) await context.fs.createFolder(current)
      }
    } else {
      await ensureParent(context, path)
      await context.fs.createFolder(path)
    }
  }
})

register('touch', async (args, context) => {
  if (args.length === 0) throw new Error('Usage: touch file...')
  for (const input of args) {
    const path = resolvePath(context.cwd, input)
    const existing = await entryAt(context, path)
    if (existing?.kind === 'directory') throw new Error(`Is a directory: ${path}`)
    if (!existing) {
      await ensureParent(context, path)
      await context.fs.createFile(path)
    }
  }
})

register('rm', async (args, context) => {
  const { flags, paths } = parseOptions(args, 'r')
  if (paths.length === 0) throw new Error('Usage: rm [-r] path...')
  for (const input of paths) {
    const path = resolvePath(context.cwd, input)
    if (path === '/') throw new Error('Cannot remove the project root.')
    const entry = await entryAt(context, path)
    if (!entry) throw new Error(`No such file or directory: ${path}`)
    if (entry.kind === 'directory' && !flags.has('r')) {
      throw new Error(`Is a directory (use rm -r): ${path}`)
    }
    await context.fs.remove(path)
  }
})

async function copyEntry(
  context: ShellContext,
  source: string,
  destination: string,
  recursive: boolean,
): Promise<void> {
  const sourceEntry = await entryAt(context, source)
  if (!sourceEntry) throw new Error(`No such file or directory: ${source}`)
  if (sourceEntry.kind === 'file') {
    await ensureParent(context, destination)
    const contents = await context.fs.readFile(source)
    const destinationEntry = await entryAt(context, destination)
    if (destinationEntry?.kind === 'directory') {
      throw new Error(`Is a directory: ${destination}`)
    }
    if (destinationEntry) await context.fs.writeFile(destination, contents)
    else await context.fs.createFile(destination, contents)
    return
  }
  if (!recursive) throw new Error(`Is a directory (use cp -r): ${source}`)
  if (destination === source || destination.startsWith(`${source}/`)) {
    throw new Error('Cannot copy a directory into itself.')
  }

  const existingDestination = await entryAt(context, destination)
  if (existingDestination?.kind === 'file') throw new Error(`Not a directory: ${destination}`)
  if (!existingDestination) {
    await ensureParent(context, destination)
    await context.fs.createFolder(destination)
  }

  for (const child of await context.fs.listDir(source)) {
    await copyEntry(context, child.path, `${destination}/${child.name}`, recursive)
  }
}

register('cp', async (args, context) => {
  const { flags, paths } = parseOptions(args, 'r')
  if (paths.length !== 2) throw new Error('Usage: cp [-r] source destination')
  const source = resolvePath(context.cwd, paths[0])
  let destination = resolvePath(context.cwd, paths[1])
  if (source === '/') throw new Error('Cannot copy the project root.')
  const destinationEntry = await entryAt(context, destination)
  if (destinationEntry?.kind === 'directory') {
    destination = `${destination}/${baseName(source)}`
  }
  await copyEntry(context, source, destination, flags.has('r'))
})

register('mv', async (args, context) => {
  if (args.length !== 2) throw new Error('Usage: mv source destination')
  const source = resolvePath(context.cwd, args[0])
  let destination = resolvePath(context.cwd, args[1])
  if (source === '/') throw new Error('Cannot move the project root.')
  if (source === destination) return
  const destinationEntry = await entryAt(context, destination)
  if (destinationEntry?.kind === 'directory') {
    destination = `${destination}/${baseName(source)}`
  }
  await ensureParent(context, destination)
  await context.fs.rename(source, destination)
})

register('echo', (args, context) => outputLine(context, args.join(' ')))

register('clear', (_args, context) => context.stdout('\x1b[2J\x1b[H'))

register('history', (_args, context) => {
  context.history.forEach((command, index) => {
    outputLine(context, `${index + 1}  ${command}`)
  })
})

export function createShellFileSystem(project: string): ShellFileSystem {
  const physicalPath = (path: string) => {
    const absolute = resolvePath('/', path)
    return `${project}${absolute === '/' ? '' : absolute}`
  }

  return {
    async listDir(path) {
      const logicalPath = resolvePath('/', path)
      const entries = await listProjectDir(physicalPath(logicalPath))
      return entries.map((entry) => ({
        ...entry,
        path: `${logicalPath === '/' ? '' : logicalPath}/${entry.name}`,
      }))
    },
    async readFile(path) {
      return readProjectFile(physicalPath(path))
    },
    async writeFile(path, contents) {
      await writeProjectFile(physicalPath(path), contents, 'shell')
    },
    async createFile(path, contents = '') {
      await createProjectFile(physicalPath(path), contents, 'shell')
    },
    async createFolder(path) {
      await createProjectFolder(physicalPath(path), 'shell')
    },
    async remove(path) {
      await removeProjectEntry(physicalPath(path), 'shell')
    },
    async rename(source, destination) {
      await renameProjectEntry(physicalPath(source), physicalPath(destination), 'shell')
    },
  }
}
