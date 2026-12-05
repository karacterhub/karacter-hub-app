export type ParsedCommand = {
  args: string[]
  redirect?: { path: string; append: boolean }
}

type Token =
  | { type: 'word'; value: string }
  | { type: 'redirect'; append: boolean }

function words(tokens: Token[]): string[] {
  return tokens.map((token) => {
    if (token.type !== 'word') throw new Error('Unexpected redirection operator.')
    return token.value
  })
}

export function parseCommandLine(input: string): ParsedCommand {
  const tokens: Token[] = []
  let value = ''
  let wordStarted = false
  let quote: "'" | '"' | null = null

  const finishWord = () => {
    if (!wordStarted) return
    tokens.push({ type: 'word', value })
    value = ''
    wordStarted = false
  }

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index]

    if (quote === "'") {
      if (character === "'") quote = null
      else value += character
      continue
    }

    if (quote === '"') {
      if (character === '"') {
        quote = null
      } else if (character === '\\' && index + 1 < input.length) {
        value += input[++index]
      } else {
        value += character
      }
      continue
    }

    if (character === "'" || character === '"') {
      quote = character
      wordStarted = true
    } else if (character === '\\') {
      if (index + 1 >= input.length) throw new Error('Trailing escape character.')
      value += input[++index]
      wordStarted = true
    } else if (/\s/.test(character)) {
      finishWord()
    } else if (character === '>') {
      finishWord()
      const append = input[index + 1] === '>'
      if (append) index += 1
      tokens.push({ type: 'redirect', append })
    } else if ('<|;&'.includes(character)) {
      throw new Error(`Unsupported operator: ${character}`)
    } else {
      value += character
      wordStarted = true
    }
  }

  if (quote) throw new Error('Unclosed quote.')
  finishWord()

  const redirectIndex = tokens.findIndex((token) => token.type === 'redirect')
  if (redirectIndex === -1) {
    return { args: words(tokens) }
  }
  if (
    redirectIndex === 0 ||
    redirectIndex !== tokens.length - 2 ||
    tokens[redirectIndex + 1]?.type !== 'word'
  ) {
    throw new Error('Redirection requires a command and one destination path.')
  }
  const redirect = tokens[redirectIndex]
  const path = tokens[redirectIndex + 1]
  if (!redirect || !path || redirect.type !== 'redirect' || path.type !== 'word') {
    throw new Error('Redirection requires a command and one destination path.')
  }
  return {
    args: words(tokens.slice(0, redirectIndex)),
    redirect: { path: path.value, append: redirect.append },
  }
}

export function resolvePath(cwd: string, input = ''): string {
  const path = input.replaceAll('\\', '/')
  const segments = path.startsWith('/') ? [] : cwd.split('/').filter(Boolean)

  for (const segment of path.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (segments.length === 0) throw new Error('Path escapes the project root.')
      segments.pop()
    } else {
      segments.push(segment)
    }
  }

  return `/${segments.join('/')}`
}

export function parentPath(path: string): string {
  if (path === '/') return '/'
  const separator = path.lastIndexOf('/')
  return separator <= 0 ? '/' : path.slice(0, separator)
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
