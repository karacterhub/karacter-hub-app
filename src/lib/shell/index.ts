import { commandRegistry } from './commands'
import type { ShellContext } from './commands'
import { baseName, parentPath, parseCommandLine, resolvePath } from './parser'
import type { ParsedCommand } from './parser'

export { commandRegistry, createShellFileSystem } from './commands'
export type { ShellCommand, ShellContext, ShellFileSystem, ShellEntry } from './commands'
export { baseName, parentPath, parseCommandLine, resolvePath } from './parser'

export async function executeCommand(line: string, context: ShellContext): Promise<void> {
  let parsed: ParsedCommand
  try {
    parsed = parseCommandLine(line)
  } catch (error) {
    context.stderr(`${error instanceof Error ? error.message : 'Invalid command.'}\n`)
    return
  }

  if (parsed.args.length === 0) return
  const [name, ...args] = parsed.args
  const command = commandRegistry.get(name)
  if (!command) {
    context.stderr(`${name}: command not found\n`)
    return
  }

  try {
    if (!parsed.redirect) {
      await command(args, context)
      return
    }

    const destination = resolvePath(context.cwd, parsed.redirect.path)
    if (destination === '/') throw new Error('Cannot redirect output to the project root.')
    const destinationEntry = (await context.fs.listDir(parentPath(destination)))
      .find((entry) => entry.name === baseName(destination))
    if (destinationEntry?.kind === 'directory') {
      throw new Error(`Is a directory: ${destination}`)
    }

    const output: string[] = []
    const redirectedContext: ShellContext = {
      ...context,
      stdout: (text) => output.push(text),
    }
    await command(args, redirectedContext)
    context.cwd = redirectedContext.cwd
    const previous = parsed.redirect.append && destinationEntry
      ? await context.fs.readFile(destination)
      : ''
    await context.fs.writeFile(destination, previous + output.join(''))
  } catch (error) {
    context.stderr(`${error instanceof Error ? error.message : 'Command failed.'}\n`)
  }
}
