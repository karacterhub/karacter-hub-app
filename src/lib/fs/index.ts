export type FileSystemEntry = {
  name: string
  path: string
  kind: 'file' | 'directory'
}

export type FileSystemChangeOrigin = 'api' | 'editor' | 'shell'
export type FileSystemChange = {
  type: 'create' | 'write' | 'remove' | 'rename'
  path: string
  previousPath?: string
  origin: FileSystemChangeOrigin
}

type FileSystemChangeListener = (change: FileSystemChange) => void

type IndexedEntry =
  | { path: string; kind: 'directory' }
  | { path: string; kind: 'file'; contents: string }

type Backend =
  | { kind: 'opfs'; root: FileSystemDirectoryHandle }
  | { kind: 'indexeddb'; database: IDBDatabase }

const databaseName = 'karacter-hub-filesystem'
const objectStoreName = 'entries'
let backendPromise: Promise<Backend> | undefined
const changeListeners = new Set<FileSystemChangeListener>()

export function onFileSystemChange(listener: FileSystemChangeListener): () => void {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

function emitChange(change: FileSystemChange): void {
  for (const listener of changeListeners) listener(change)
}

function normalizePath(path: string): string {
  const segments = path.replaceAll('\\', '/').split('/').filter(Boolean)
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error('File paths must not contain "." or ".." segments.')
  }
  return segments.join('/')
}

function getIndexedDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available in this browser.'))
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(objectStoreName, { keyPath: 'path' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB.'))
  })
}

function getBackend(): Promise<Backend> {
  backendPromise ??= (async () => {
    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      return { kind: 'opfs', root: await navigator.storage.getDirectory() }
    }
    return { kind: 'indexeddb', database: await getIndexedDb() }
  })()
  return backendPromise
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'))
  })
}

function indexedTransaction(
  database: IDBDatabase,
  mode: IDBTransactionMode,
): IDBObjectStore {
  return database.transaction(objectStoreName, mode).objectStore(objectStoreName)
}

async function getIndexedEntry(
  database: IDBDatabase,
  path: string,
): Promise<IndexedEntry | undefined> {
  return requestResult(indexedTransaction(database, 'readonly').get(path))
}

function parentPath(path: string): string {
  const separator = path.lastIndexOf('/')
  return separator === -1 ? '' : path.slice(0, separator)
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

async function getOpfsParent(
  root: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
): Promise<{ directory: FileSystemDirectoryHandle; name: string }> {
  const segments = path.split('/')
  const name = segments.pop()
  if (!name) throw new Error('A file or folder path is required.')

  let directory = root
  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment, { create })
  }
  return { directory, name }
}

async function opfsEntryExists(
  directory: FileSystemDirectoryHandle,
  name: string,
): Promise<boolean> {
  try {
    await directory.getFileHandle(name)
    return true
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === 'NotFoundError' || error.name === 'TypeMismatchError')
    ) {
      try {
        await directory.getDirectoryHandle(name)
        return true
      } catch (directoryError) {
        if (
          directoryError instanceof DOMException &&
          (directoryError.name === 'NotFoundError' || directoryError.name === 'TypeMismatchError')
        ) {
          return false
        }
        throw directoryError
      }
    }
    throw error
  }
}

async function ensureIndexedFolders(
  database: IDBDatabase,
  path: string,
): Promise<void> {
  if (!path) return
  const existing = await getIndexedEntry(database, path)
  if (existing) {
    if (existing.kind !== 'directory') throw new Error(`"${path}" is not a folder.`)
    return
  }
  await ensureIndexedFolders(database, parentPath(path))
  await requestResult(indexedTransaction(database, 'readwrite').put({ path, kind: 'directory' }))
}

export async function listDir(path = ''): Promise<FileSystemEntry[]> {
  const normalizedPath = normalizePath(path)
  const backend = await getBackend()
  let entries: FileSystemEntry[]

  if (backend.kind === 'opfs') {
    let directory = backend.root
    for (const segment of normalizedPath.split('/').filter(Boolean)) {
      directory = await directory.getDirectoryHandle(segment)
    }

    entries = []
    for await (const [name, handle] of directory.entries()) {
      entries.push({
        name,
        path: normalizedPath ? `${normalizedPath}/${name}` : name,
        kind: handle.kind === 'directory' ? 'directory' : 'file',
      })
    }
  } else {
    if (normalizedPath) {
      const directory = await getIndexedEntry(backend.database, normalizedPath)
      if (!directory || directory.kind !== 'directory') {
        throw new Error(`Folder not found: ${normalizedPath}`)
      }
    }
    const prefix = normalizedPath ? `${normalizedPath}/` : ''
    const records = await requestResult<IndexedEntry[]>(
      indexedTransaction(backend.database, 'readonly').getAll(),
    )
    entries = records
      .filter((entry) => {
        if (!entry.path.startsWith(prefix)) return false
        return !entry.path.slice(prefix.length).includes('/')
      })
      .map((entry) => ({
        name: baseName(entry.path),
        path: entry.path,
        kind: entry.kind,
      }))
  }

  return entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

export async function readFile(path: string): Promise<string> {
  const normalizedPath = normalizePath(path)
  if (!normalizedPath) throw new Error('A file path is required.')
  const backend = await getBackend()

  if (backend.kind === 'opfs') {
    const { directory, name } = await getOpfsParent(backend.root, normalizedPath, false)
    const file = await directory.getFileHandle(name)
    return (await file.getFile()).text()
  }

  const entry = await getIndexedEntry(backend.database, normalizedPath)
  if (!entry || entry.kind !== 'file') throw new Error(`File not found: ${normalizedPath}`)
  return entry.contents
}

export async function writeFile(
  path: string,
  contents: string,
  origin: FileSystemChangeOrigin = 'api',
): Promise<void> {
  const normalizedPath = normalizePath(path)
  if (!normalizedPath) throw new Error('A file path is required.')
  const backend = await getBackend()

  if (backend.kind === 'opfs') {
    const { directory, name } = await getOpfsParent(backend.root, normalizedPath, true)
    const file = await directory.getFileHandle(name, { create: true })
    const writable = await file.createWritable()
    await writable.write(contents)
    await writable.close()
    emitChange({ type: 'write', path: normalizedPath, origin })
    return
  }

  await ensureIndexedFolders(backend.database, parentPath(normalizedPath))
  const existing = await getIndexedEntry(backend.database, normalizedPath)
  if (existing?.kind === 'directory') throw new Error(`"${normalizedPath}" is a folder.`)
  const entry: IndexedEntry = { path: normalizedPath, kind: 'file', contents }
  await requestResult(indexedTransaction(backend.database, 'readwrite').put(entry))
  emitChange({ type: 'write', path: normalizedPath, origin })
}

export async function createFile(
  path: string,
  contents = '',
  origin: FileSystemChangeOrigin = 'api',
  notify = true,
): Promise<void> {
  const normalizedPath = normalizePath(path)
  if (!normalizedPath) throw new Error('A file path is required.')
  const backend = await getBackend()

  if (backend.kind === 'opfs') {
    const { directory, name } = await getOpfsParent(backend.root, normalizedPath, true)
    if (await opfsEntryExists(directory, name)) {
      throw new Error(`A file or folder already exists at "${normalizedPath}".`)
    }
    const file = await directory.getFileHandle(name, { create: true })
    const writable = await file.createWritable()
    await writable.write(contents)
    await writable.close()
    if (notify) emitChange({ type: 'create', path: normalizedPath, origin })
    return
  }

  await ensureIndexedFolders(backend.database, parentPath(normalizedPath))
  const entry: IndexedEntry = { path: normalizedPath, kind: 'file', contents }
  try {
    await requestResult(indexedTransaction(backend.database, 'readwrite').add(entry))
    if (notify) emitChange({ type: 'create', path: normalizedPath, origin })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'ConstraintError') {
      throw new Error(`A file or folder already exists at "${normalizedPath}".`, { cause: error })
    }
    throw error
  }
}

export async function createFolder(
  path: string,
  origin: FileSystemChangeOrigin = 'api',
  notify = true,
): Promise<void> {
  const normalizedPath = normalizePath(path)
  if (!normalizedPath) throw new Error('A folder path is required.')
  const backend = await getBackend()

  if (backend.kind === 'opfs') {
    const { directory, name } = await getOpfsParent(backend.root, normalizedPath, true)
    if (await opfsEntryExists(directory, name)) {
      throw new Error(`A file or folder already exists at "${normalizedPath}".`)
    }
    await directory.getDirectoryHandle(name, { create: true })
    if (notify) emitChange({ type: 'create', path: normalizedPath, origin })
    return
  }

  await ensureIndexedFolders(backend.database, parentPath(normalizedPath))
  if (await getIndexedEntry(backend.database, normalizedPath)) {
    throw new Error(`A file or folder already exists at "${normalizedPath}".`)
  }
  await requestResult(
    indexedTransaction(backend.database, 'readwrite').add({
      path: normalizedPath,
      kind: 'directory',
    }),
  )
  if (notify) emitChange({ type: 'create', path: normalizedPath, origin })
}

export async function remove(
  path: string,
  origin: FileSystemChangeOrigin = 'api',
  notify = true,
): Promise<void> {
  const normalizedPath = normalizePath(path)
  if (!normalizedPath) throw new Error('The project root cannot be removed.')
  const backend = await getBackend()

  if (backend.kind === 'opfs') {
    const { directory, name } = await getOpfsParent(backend.root, normalizedPath, false)
    await directory.removeEntry(name, { recursive: true })
    if (notify) emitChange({ type: 'remove', path: normalizedPath, origin })
    return
  }

  const entry = await getIndexedEntry(backend.database, normalizedPath)
  if (!entry) throw new Error(`File or folder not found: ${normalizedPath}`)
  const records = await requestResult<IndexedEntry[]>(
    indexedTransaction(backend.database, 'readonly').getAll(),
  )
  const descendants = records.filter((candidate) => candidate.path.startsWith(`${normalizedPath}/`))
  const store = indexedTransaction(backend.database, 'readwrite')
  const deletions = [normalizedPath, ...descendants.map((descendant) => descendant.path)]
    .map((entryPath) => requestResult(store.delete(entryPath)))
  await Promise.all(deletions)
  if (notify) emitChange({ type: 'remove', path: normalizedPath, origin })
}

async function renamePath(source: string, destination: string): Promise<void> {
  if (!source || !destination) throw new Error('File and folder paths cannot be empty.')
  if (source === destination) return
  if (destination.startsWith(`${source}/`)) {
    throw new Error('A folder cannot be moved inside itself.')
  }

  const parentEntries = await listDir(parentPath(destination))
  if (parentEntries.some((entry) => entry.name === baseName(destination))) {
    throw new Error(`A file or folder already exists at "${destination}".`)
  }

  const sourceEntries = await listDir(parentPath(source))
  const sourceEntry = sourceEntries.find((entry) => entry.name === baseName(source))
  if (!sourceEntry) throw new Error(`File or folder not found: ${source}`)

  if (sourceEntry.kind === 'file') {
    await createFile(destination, await readFile(source), 'api', false)
  } else {
    await createFolder(destination, 'api', false)
    for (const child of await listDir(source)) {
      await renamePath(child.path, `${destination}/${child.name}`)
    }
  }
  await remove(source, 'api', false)
}

export async function rename(
  sourcePath: string,
  destinationPath: string,
  origin: FileSystemChangeOrigin = 'api',
): Promise<void> {
  const source = normalizePath(sourcePath)
  const destination = normalizePath(destinationPath)
  if (source === destination) return
  await renamePath(source, destination)
  emitChange({ type: 'rename', path: destination, previousPath: source, origin })
}
