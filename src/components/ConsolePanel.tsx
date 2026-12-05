export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error'

export type ConsoleEntry = {
  id: number
  timestamp: string
  level: ConsoleLevel
  message: string
}

type ConsolePanelProps = {
  entries: ConsoleEntry[]
  onClear: () => void
}

export default function ConsolePanel({ entries, onClear }: ConsolePanelProps) {
  return (
    <div aria-label="Console output" className="console-panel">
      {entries.length === 0 ? (
        <p className="console-empty">Console output will appear here.</p>
      ) : (
        <div aria-live="polite" className="console-entries">
          {entries.map((entry) => (
            <div className={`console-entry is-${entry.level}`} key={entry.id}>
              <time className="console-timestamp">{entry.timestamp}</time>
              <span className="console-level">{entry.level}</span>
              <pre className="console-message">{entry.message}</pre>
            </div>
          ))}
        </div>
      )}
      <button className="console-clear" onClick={onClear} type="button">
        Clear
      </button>
    </div>
  )
}
