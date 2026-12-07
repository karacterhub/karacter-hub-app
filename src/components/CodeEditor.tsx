import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import {
  defaultKeymap,
  cursorCharLeft,
  cursorCharRight,
  cursorLineDown,
  cursorLineUp,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  indentWithTab,
  redo,
  undo,
} from '@codemirror/commands'
import {
  bracketMatching,
  defaultHighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view'

type CodeEditorProps = {
  path: string
  value: string
  warning: boolean
  onChange: (path: string, value: string) => void
  onCursorChange: (line: number, column: number) => void
}

type ToolbarAction =
  | { label: string; insert: string; pair?: boolean }
  | { label: string; run: (view: EditorView) => boolean }

const toolbarActions: ToolbarAction[] = [
  { label: 'Tab', run: indentMore },
  { label: 'Outdent', run: indentLess },
  { label: '(', insert: '()', pair: true },
  { label: ')', insert: ')' },
  { label: '{', insert: '{}', pair: true },
  { label: '}', insert: '}' },
  { label: '[', insert: '[]', pair: true },
  { label: ']', insert: ']' },
  { label: '<', insert: '<>', pair: true },
  { label: '>', insert: '>' },
  { label: '"', insert: '""', pair: true },
  { label: "'", insert: "''", pair: true },
  { label: ';', insert: ';' },
  { label: ':', insert: ':' },
  { label: '/', insert: '/' },
  { label: '=', insert: '=' },
  { label: ',', insert: ',' },
  { label: '←', run: cursorCharLeft },
  { label: '→', run: cursorCharRight },
  { label: '↑', run: cursorLineUp },
  { label: '↓', run: cursorLineDown },
  { label: 'Undo', run: undo },
  { label: 'Redo', run: redo },
]

async function loadLanguage(path: string) {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  if (['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx'].includes(extension)) {
    const { javascript } = await import('@codemirror/lang-javascript')
    return javascript({ jsx: ['jsx', 'tsx'].includes(extension), typescript: ['ts', 'tsx'].includes(extension) })
  }
  if (extension === 'json') {
    const { json } = await import('@codemirror/lang-json')
    return json()
  }
  if (['html', 'htm'].includes(extension)) {
    const { html } = await import('@codemirror/lang-html')
    return html()
  }
  if (extension === 'css') {
    const { css } = await import('@codemirror/lang-css')
    return css()
  }
  if (['md', 'markdown'].includes(extension)) {
    const { markdown } = await import('@codemirror/lang-markdown')
    return markdown()
  }
  if (extension === 'py') {
    const { python } = await import('@codemirror/lang-python')
    return python()
  }
  return undefined
}

function cursorPosition(view: EditorView) {
  const position = view.state.selection.main.head
  const line = view.state.doc.lineAt(position)
  return { line: line.number, column: position - line.from + 1 }
}

export default function CodeEditor({
  path,
  value,
  warning,
  onChange,
  onCursorChange,
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const initialValue = useRef(value)
  const languageCompartment = useRef(new Compartment())
  const onChangeRef = useRef(onChange)
  const onCursorChangeRef = useRef(onCursorChange)
  const externalUpdate = useRef(false)
  const [focused, setFocused] = useState(false)
  const [keyboardOffset, setKeyboardOffset] = useState(0)

  useEffect(() => {
    onChangeRef.current = onChange
    onCursorChangeRef.current = onCursorChange
  }, [onChange, onCursorChange])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let disposed = false
    const view = new EditorView({
      state: EditorState.create({
        doc: initialValue.current,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          bracketMatching(),
          closeBrackets(),
          EditorState.languageData.of(() => [{
            closeBrackets: { brackets: ['(', '[', '{', "'", '"', '`', '<'] },
          }]),
          history(),
          indentUnit.of('  '),
          EditorState.tabSize.of(2),
          EditorView.lineWrapping,
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          keymap.of([...closeBracketsKeymap, indentWithTab, ...defaultKeymap, ...historyKeymap]),
          languageCompartment.current.of([]),
          EditorView.contentAttributes.of({
            spellcheck: 'false',
            autocapitalize: 'off',
            autocomplete: 'off',
          }),
          EditorView.theme({
            '&': {
              height: '100%',
              backgroundColor: '#101114',
              color: '#c4c6cf',
              fontSize: '12px',
            },
            '.cm-content': {
              fontFamily: '"Geist Mono", "SFMono-Regular", Consolas, monospace',
              caretColor: '#aea4d0',
              padding: '21px 24px 24px 0',
            },
            '.cm-gutters': {
              backgroundColor: '#101114',
              color: '#555761',
              border: 'none',
              paddingRight: '12px',
            },
            '.cm-activeLine': { backgroundColor: 'rgb(255 255 255 / 4%)' },
            '.cm-activeLineGutter': { backgroundColor: 'rgb(255 255 255 / 4%)' },
            '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
              backgroundColor: '#554477 !important',
            },
            '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#aea4d0' },
            '.cm-matchingBracket': {
              backgroundColor: 'rgb(167 139 250 / 20%)',
              outline: '1px solid #8e78ce',
            },
          }, { dark: true }),
          EditorView.domEventHandlers({
            focus: () => {
              setFocused(true)
              return false
            },
            blur: () => {
              setFocused(false)
              return false
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !externalUpdate.current) {
              onChangeRef.current(path, update.state.doc.toString())
            }
            if (update.selectionSet || update.docChanged) {
              const { line, column } = cursorPosition(update.view)
              onCursorChangeRef.current(line, column)
            }
          }),
        ],
      }),
      parent: host,
    })
    viewRef.current = view
    const initialCursor = cursorPosition(view)
    onCursorChangeRef.current(initialCursor.line, initialCursor.column)

    void loadLanguage(path)
      .then((language) => {
        if (!disposed && language) {
          view.dispatch({
            effects: languageCompartment.current.reconfigure(language),
          })
        }
      })
      .catch((error: unknown) => {
        console.error('Could not load editor language support.', error)
      })

    return () => {
      disposed = true
      view.destroy()
      viewRef.current = null
    }
  }, [path])

  useEffect(() => {
    const view = viewRef.current
    if (!view || view.state.doc.toString() === value) return
    const selection = view.state.selection.main
    const position = Math.min(selection.head, value.length)
    externalUpdate.current = true
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      selection: { anchor: position },
    })
    externalUpdate.current = false
  }, [value])

  useEffect(() => {
    const updateKeyboardOffset = () => {
      const viewport = window.visualViewport
      setKeyboardOffset(viewport
        ? Math.max(0, window.innerHeight - (viewport.height + viewport.offsetTop))
        : 0)
    }
    updateKeyboardOffset()
    window.visualViewport?.addEventListener('resize', updateKeyboardOffset)
    window.visualViewport?.addEventListener('scroll', updateKeyboardOffset)
    window.addEventListener('resize', updateKeyboardOffset)
    return () => {
      window.visualViewport?.removeEventListener('resize', updateKeyboardOffset)
      window.visualViewport?.removeEventListener('scroll', updateKeyboardOffset)
      window.removeEventListener('resize', updateKeyboardOffset)
    }
  }, [])

  function runToolbarAction(action: ToolbarAction) {
    const view = viewRef.current
    if (!view) return
    if ('run' in action) {
      action.run(view)
    } else {
      const selection = view.state.selection.main
      const selectedText = view.state.sliceDoc(selection.from, selection.to)
      const opening = action.pair ? action.insert[0] : ''
      const closing = action.pair ? action.insert.slice(1) : ''
      const insertion = action.pair && selectedText
        ? `${opening}${selectedText}${closing}`
        : action.insert
      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: insertion },
        selection: action.pair && selectedText
          ? {
            anchor: selection.from + opening.length,
            head: selection.from + opening.length + selectedText.length,
          }
          : { anchor: selection.from + (action.pair ? opening.length : insertion.length) },
        scrollIntoView: true,
      })
    }
    view.focus()
  }

  const toolbarStyle = { '--editor-keyboard-offset': `${keyboardOffset}px` } as CSSProperties

  return (
    <div className="code-editor-shell" style={toolbarStyle}>
      <div
        aria-label={`Editor for ${path.slice(path.lastIndexOf('/') + 1)}`}
        className="code-editor-host"
        ref={hostRef}
      />
      {warning && (
        <p className="editor-external-warning" role="status">
          The terminal changed this file. Your unsaved editor changes were kept.
        </p>
      )}
      <div
        aria-label="Editor mobile toolbar"
        className={`editor-mobile-toolbar${focused ? ' is-visible' : ''}`}
      >
        {toolbarActions.map((action) => (
          <button
            aria-label={action.label}
            className="editor-mobile-key"
            key={action.label}
            onClick={() => runToolbarAction(action)}
            onPointerDown={(event) => event.preventDefault()}
            type="button"
          >
            {action.label}
          </button>
        ))}
      </div>
    </div>
  )
}
