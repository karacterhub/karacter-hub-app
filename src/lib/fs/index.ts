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

class FileSystemConflictError extends Error {}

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

async function openIndexedDbBackend(): Promise<Backend> {
  return { kind: 'indexeddb', database: await getIndexedDb() }
}

async function migrateOpfsToIndexedDb(
  root: FileSystemDirectoryHandle,
  database: IDBDatabase,
): Promise<void> {
  async function copyDirectory(directory: FileSystemDirectoryHandle, parent: string): Promise<void> {
    for await (const [name, handle] of directory.entries()) {
      const path = parent ? `${parent}/${name}` : name
      if (handle.kind === 'directory') {
        await requestResult(indexedTransaction(database, 'readwrite').put({ path, kind: 'directory' }))
        await copyDirectory(handle, path)
      } else {
        const contents = await (await handle.getFile()).text()
        await requestResult(indexedTransaction(database, 'readwrite').put({
          path,
          kind: 'file',
          contents,
        }))
      }
    }
  }

  await copyDirectory(root, '')
}

let fallbackPromise: Promise<Backend> | undefined

function fallbackToIndexedDb(error: unknown, root?: FileSystemDirectoryHandle): Promise<Backend> {
  if (!fallbackPromise) {
    console.warn('OPFS failed; falling back to IndexedDB.', error)
    const pendingFallback = (async () => {
      const backend = await openIndexedDbBackend()
      if (backend.kind !== 'indexeddb') throw new Error('IndexedDB fallback was not available.')
      if (root) await migrateOpfsToIndexedDb(root, backend.database)
      return backend
    })()
    fallbackPromise = pendingFallback
    void pendingFallback.catch(() => {
      if (fallbackPromise === pendingFallback) fallbackPromise = undefined
    })
  }
  backendPromise = fallbackPromise
  return fallbackPromise
}

function getBackend(): Promise<Backend> {
  backendPromise ??= (async () => {
    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      try {
        return { kind: 'opfs', root: await navigator.storage.getDirectory() }
      } catch (error) {
        return fallbackToIndexedDb(error)
      }
    }
    return openIndexedDbBackend()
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

async function runWithOpfsFallback<T>(
  backend: Backend,
  operation: (root: FileSystemDirectoryHandle) => Promise<T>,
  indexedOperation: (database: IDBDatabase, isFallback: boolean) => Promise<T>,
): Promise<T> {
  if (backend.kind === 'indexeddb') return indexedOperation(backend.database, false)
  try {
    return await operation(backend.root)
  } catch (error) {
    if (error instanceof FileSystemConflictError) throw error
    const fallback = await fallbackToIndexedDb(error, backend.root)
    if (fallback.kind !== 'indexeddb') {
      throw new Error('IndexedDB fallback was not available.', { cause: error })
    }
    return indexedOperation(fallback.database, true)
  }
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

  await runWithOpfsFallback(
    backend,
    async (root) => {
      const { directory, name } = await getOpfsParent(root, normalizedPath, true)
      const file = await directory.getFileHandle(name, { create: true })
      const writable = await file.createWritable()
      await writable.write(contents)
      await writable.close()
    },
    async (database) => {
      await ensureIndexedFolders(database, parentPath(normalizedPath))
      const existing = await getIndexedEntry(database, normalizedPath)
      if (existing?.kind === 'directory') throw new Error(`"${normalizedPath}" is a folder.`)
      const entry: IndexedEntry = { path: normalizedPath, kind: 'file', contents }
      await requestResult(indexedTransaction(database, 'readwrite').put(entry))
    },
  )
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

  await runWithOpfsFallback(
    backend,
    async (root) => {
      const { directory, name } = await getOpfsParent(root, normalizedPath, true)
      if (await opfsEntryExists(directory, name)) {
        throw new FileSystemConflictError(`A file or folder already exists at "${normalizedPath}".`)
      }
      const file = await directory.getFileHandle(name, { create: true })
      const writable = await file.createWritable()
      await writable.write(contents)
      await writable.close()
    },
    async (database, isFallback) => {
      await ensureIndexedFolders(database, parentPath(normalizedPath))
      const existing = await getIndexedEntry(database, normalizedPath)
      if (existing && !(isFallback && existing.kind === 'file')) {
        throw new Error(`A file or folder already exists at "${normalizedPath}".`)
      }
      const entry: IndexedEntry = { path: normalizedPath, kind: 'file', contents }
      const store = indexedTransaction(database, 'readwrite')
      await requestResult(existing ? store.put(entry) : store.add(entry))
    },
  )
  if (notify) emitChange({ type: 'create', path: normalizedPath, origin })
}

export async function createFolder(
  path: string,
  origin: FileSystemChangeOrigin = 'api',
  notify = true,
): Promise<void> {
  const normalizedPath = normalizePath(path)
  if (!normalizedPath) throw new Error('A folder path is required.')
  const backend = await getBackend()

  await runWithOpfsFallback(
    backend,
    async (root) => {
      const { directory, name } = await getOpfsParent(root, normalizedPath, true)
      if (await opfsEntryExists(directory, name)) {
        throw new FileSystemConflictError(`A file or folder already exists at "${normalizedPath}".`)
      }
      await directory.getDirectoryHandle(name, { create: true })
    },
    async (database, isFallback) => {
      await ensureIndexedFolders(database, parentPath(normalizedPath))
      const existing = await getIndexedEntry(database, normalizedPath)
      if (existing && !(isFallback && existing.kind === 'directory')) {
        throw new Error(`A file or folder already exists at "${normalizedPath}".`)
      }
      if (!existing) {
        await requestResult(
          indexedTransaction(database, 'readwrite').add({
            path: normalizedPath,
            kind: 'directory',
          }),
        )
      }
    },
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

async function copyEntryTree(source: string, destination: string): Promise<void> {
  const entry = await entryAtPath(source)
  if (!entry) throw new Error(`File or folder not found: ${source}`)
  if (entry.kind === 'file') {
    await createFile(destination, await readFile(source), 'api', false)
    return
  }

  await createFolder(destination, 'api', false)
  for (const child of await listDir(source)) {
    await copyEntryTree(child.path, `${destination}/${child.name}`)
  }
}

async function entryAtPath(path: string): Promise<FileSystemEntry | undefined> {
  const entries = await listDir(parentPath(path))
  return entries.find((entry) => entry.name === baseName(path))
}

async function verifyEntryTree(source: string, destination: string): Promise<void> {
  const [sourceEntry, destinationEntry] = await Promise.all([
    entryAtPath(source),
    entryAtPath(destination),
  ])
  if (!sourceEntry || !destinationEntry || sourceEntry.kind !== destinationEntry.kind) {
    throw new Error(`Copy verification failed for "${source}".`)
  }

  if (sourceEntry.kind === 'file') {
    const [sourceContents, destinationContents] = await Promise.all([
      readFile(source),
      readFile(destination),
    ])
    if (sourceContents !== destinationContents) {
      throw new Error(`Copy verification failed for "${source}".`)
    }
    return
  }

  const [sourceChildren, destinationChildren] = await Promise.all([
    listDir(source),
    listDir(destination),
  ])
  if (
    sourceChildren.length !== destinationChildren.length ||
    sourceChildren.some((child, index) =>
      child.name !== destinationChildren[index]?.name ||
      child.kind !== destinationChildren[index]?.kind)
  ) {
    throw new Error(`Copy verification failed for "${source}".`)
  }
  for (const child of sourceChildren) {
    await verifyEntryTree(child.path, `${destination}/${child.name}`)
  }
}

async function restoreEntryTree(backup: string, destination: string): Promise<void> {
  const backupEntry = await entryAtPath(backup)
  if (!backupEntry) throw new Error(`Recovery copy not found: ${backup}`)
  const destinationEntry = await entryAtPath(destination)

  if (backupEntry.kind === 'file') {
    const contents = await readFile(backup)
    if (destinationEntry?.kind === 'directory') await remove(destination, 'api', false)
    await writeFile(destination, contents, 'api')
    return
  }

  if (destinationEntry?.kind === 'file') await remove(destination, 'api', false)
  if (!destinationEntry || destinationEntry.kind !== 'directory') {
    await createFolder(destination, 'api', false)
  }
  for (const child of await listDir(backup)) {
    await restoreEntryTree(child.path, `${destination}/${child.name}`)
  }
}

export async function rename(
  sourcePath: string,
  destinationPath: string,
  origin: FileSystemChangeOrigin = 'api',
): Promise<void> {
  const source = normalizePath(sourcePath)
  const destination = normalizePath(destinationPath)
  if (!source || !destination) throw new Error('File and folder paths cannot be empty.')
  if (source === destination) return
  if (destination.startsWith(`${source}/`)) {
    throw new Error('A folder cannot be moved inside itself.')
  }

  const destinationEntry = await entryAtPath(destination)
  if (destinationEntry) {
    throw new Error(`A file or folder already exists at "${destination}".`)
  }
  const sourceEntry = await entryAtPath(source)
  if (!sourceEntry) throw new Error(`File or folder not found: ${source}`)

  if (sourceEntry.kind === 'file') {
    await createFile(destination, await readFile(source), 'api', false)
    await verifyEntryTree(source, destination)
    await remove(source, 'api', false)
  } else {
    let removingSource = false
    try {
      await copyEntryTree(source, destination)
      await verifyEntryTree(source, destination)
      removingSource = true
      await remove(source, 'api', false)
    } catch (error) {
      let rollbackError: unknown
      try {
        const copiedEntry = await entryAtPath(destination)
        if (copiedEntry) {
          if (removingSource) {
            await restoreEntryTree(destination, source)
            await verifyEntryTree(destination, source)
          }
          await remove(destination, 'api', false)
        }
      } catch (rollbackFailure) {
        rollbackError = rollbackFailure
      }
      const message = error instanceof Error ? error.message : 'Unknown filesystem error.'
      if (rollbackError) {
        throw new Error(
          `Could not rename "${source}": ${message}. Rollback also failed: ${
            rollbackError instanceof Error ? rollbackError.message : 'unknown error'
          }`,
          { cause: error },
        )
      }
      throw new Error(`Could not rename "${source}": ${message}`, { cause: error })
    }
  }
  emitChange({ type: 'rename', path: destination, previousPath: source, origin })
}
