import { useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson2,
  FileText,
  Folder,
  GitBranch,
  PanelLeft,
  Plus,
  Search,
  Settings2,
  Terminal,
  X,
} from 'lucide-react'
import { Button } from '../@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../@/components/ui/sheet'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../@/components/ui/tabs'
import './App.css'

const files = [
  {
    name: 'App.tsx',
    path: 'src/App.tsx',
    icon: FileCode2,
    lines: [
      "import { useState } from 'react'",
      "import './App.css'",
      '',
      'function App() {',
      '  const [activeFile, setActiveFile] = useState("App.tsx")',
      '',
      '  return (',
      '    <main className="workspace">',
      '      <Editor file={activeFile} />',
      '    </main>',
      '  )',
      '}',
      '',
      'export default App',
    ],
  },
  {
    name: 'main.tsx',
    path: 'src/main.tsx',
    icon: FileCode2,
    lines: [
      "import { StrictMode } from 'react'",
      "import { createRoot } from 'react-dom/client'",
      "import './index.css'",
      "import App from './App.tsx'",
      '',
      'createRoot(document.getElementById("root")!).render(',
      '  <StrictMode>',
      '    <App />',
      '  </StrictMode>,',
      ')',
    ],
  },
  {
    name: 'index.css',
    path: 'src/index.css',
    icon: FileText,
    lines: [
      '@import "tailwindcss";',
      '',
      ':root {',
      '  font-family: "Geist Variable", sans-serif;',
      '  color-scheme: dark;',
      '  background: #101114;',
      '}',
      '',
      'body {',
      '  margin: 0;',
      '  min-width: 320px;',
      '}',
    ],
  },
  {
    name: 'package.json',
    path: 'package.json',
    icon: FileJson2,
    lines: [
      '{',
      '  "name": "karacter-hub",',
      '  "private": true,',
      '  "scripts": {',
      '    "dev": "vite",',
      '    "build": "tsc -b && vite build"',
      '  },',
      '  "dependencies": {',
      '    "react": "workspace",',
      '    "vite": "workspace"',
      '  }',
      '}',
    ],
  },
]

function App() {
  const [activeFile, setActiveFile] = useState(files[0].name)
  const [terminalOpen, setTerminalOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const currentFile = files.find((file) => file.name === activeFile) ?? files[0]

  function openFile(name: string) {
    setActiveFile(name)
    setDrawerOpen(false)
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-leading">
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button
                aria-label="Open file explorer"
                className="icon-button explorer-trigger"
                size="icon-lg"
                variant="ghost"
              >
                <PanelLeft aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent
              className="file-drawer"
              side="left"
              showCloseButton
            >
              <SheetHeader className="drawer-heading">
                <div className="drawer-title-row">
                  <div className="brand-mark" aria-hidden="true">K</div>
                  <div>
                    <SheetTitle>Explorer</SheetTitle>
                    <SheetDescription>Project files</SheetDescription>
                  </div>
                </div>
              </SheetHeader>
              <div className="tree-root">
                <div className="tree-project">
                  <ChevronDown aria-hidden="true" />
                  <span>KARACTER-HUB</span>
                  <Button
                    aria-label="Search files"
                    className="tree-action"
                    size="icon"
                    variant="ghost"
                  >
                    <Search aria-hidden="true" />
                  </Button>
                </div>
                <div className="tree-folder">
                  <ChevronDown aria-hidden="true" />
                  <Folder aria-hidden="true" />
                  <span>src</span>
                </div>
                <div className="tree-nested-folder">
                  <ChevronRight aria-hidden="true" />
                  <Folder aria-hidden="true" />
                  <span>components</span>
                </div>
                {files.slice(0, 3).map((file) => {
                  const Icon = file.icon
                  return (
                    <button
                      className={`tree-file${activeFile === file.name ? ' is-selected' : ''}`}
                      key={file.name}
                      onClick={() => openFile(file.name)}
                      type="button"
                    >
                      <Icon aria-hidden="true" />
                      <span>{file.name}</span>
                    </button>
                  )
                })}
                <button
                  className={`tree-file root-file${activeFile === 'package.json' ? ' is-selected' : ''}`}
                  onClick={() => openFile('package.json')}
                  type="button"
                >
                  <FileJson2 aria-hidden="true" />
                  <span>package.json</span>
                </button>
              </div>
              <div className="drawer-footer">
                <Settings2 aria-hidden="true" />
                <span>Workspace settings</span>
              </div>
            </SheetContent>
          </Sheet>

          <a className="wordmark" href="/" aria-label="Karacter Hub home">
            <span className="brand-mark" aria-hidden="true">K</span>
            <span>karacter<span className="wordmark-muted">hub</span></span>
          </a>
          <span className="topbar-divider" aria-hidden="true" />
          <button className="project-switcher" type="button">
            <span>my-project</span>
            <ChevronDown aria-hidden="true" />
          </button>
        </div>

        <div className="topbar-trailing">
          <div className="sync-status">
            <span className="status-dot" />
            <span>All changes saved</span>
          </div>
          <Button
            aria-label="Workspace settings"
            className="icon-button settings-button"
            size="icon-lg"
            variant="ghost"
          >
            <Settings2 aria-hidden="true" />
          </Button>
        </div>
      </header>

      <main className="workspace">
        <section className="editor-panel" aria-label="Code editor">
          <div className="editor-toolbar">
            <Tabs
              className="editor-tabs"
              onValueChange={setActiveFile}
              value={activeFile}
            >
              <TabsList aria-label="Open files" className="editor-tab-list" variant="line">
                {files.map((file) => {
                  const Icon = file.icon
                  return (
                    <TabsTrigger
                      className="editor-tab"
                      key={file.name}
                      value={file.name}
                    >
                      <Icon aria-hidden="true" />
                      <span>{file.name}</span>
                      {file.name === activeFile && (
                        <span className="tab-unsaved" aria-label="Saved" />
                      )}
                    </TabsTrigger>
                  )
                })}
              </TabsList>
              {files.map((file) => (
                <TabsContent
                  className="editor-tab-content"
                  key={file.name}
                  value={file.name}
                />
              ))}
            </Tabs>
            <Button
              aria-label="Open a new file"
              className="icon-button new-tab-button"
              size="icon-lg"
              variant="ghost"
            >
              <Plus aria-hidden="true" />
            </Button>
          </div>

          <div className="editor-breadcrumbs">
            <span>src</span>
            <ChevronRight aria-hidden="true" />
            <span className="breadcrumb-current">{currentFile.name}</span>
            <span className="editor-language">
              {currentFile.name.endsWith('.tsx')
                ? 'TypeScript React'
                : currentFile.name.endsWith('.css')
                  ? 'CSS'
                  : 'JSON'}
            </span>
          </div>

          <div className="editor-canvas">
            <div className="code-gutter" aria-hidden="true">
              {currentFile.lines.map((_, index) => (
                <span key={index}>{index + 1}</span>
              ))}
            </div>
            <pre className="code-content" aria-label={`${currentFile.name} placeholder content`}>
              {currentFile.lines.map((line, index) => (
                <code className={line === '' ? 'code-line is-empty' : 'code-line'} key={index}>
                  {line || ' '}
                </code>
              ))}
            </pre>
            <div className="editor-empty-hint">
              <span className="hint-key">⌘</span>
              <span>+ P</span>
              <span className="hint-label">to jump to a file</span>
            </div>
          </div>
        </section>

        <section
          className={`terminal-panel${terminalOpen ? ' is-open' : ' is-collapsed'}`}
          aria-label="Terminal panel"
        >
          <div className="terminal-header">
            <button
              aria-expanded={terminalOpen}
              className="terminal-toggle"
              onClick={() => setTerminalOpen((open) => !open)}
              type="button"
            >
              <Terminal aria-hidden="true" />
              <span>Terminal</span>
              <ChevronDown className="terminal-chevron" aria-hidden="true" />
            </button>
            <div className="terminal-actions">
              <span className="terminal-session">zsh</span>
              <Button
                aria-label="Close terminal"
                className="icon-button terminal-close"
                onClick={() => setTerminalOpen(false)}
                size="icon"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          </div>
          {terminalOpen && (
            <div className="terminal-body">
              <div className="terminal-welcome">
                <span className="terminal-prompt">~/my-project</span>
                <span className="terminal-symbol">$</span>
                <span className="terminal-cursor" aria-hidden="true" />
              </div>
              <div className="terminal-placeholder">
                Terminal output will appear here.
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="statusbar">
        <div className="statusbar-left">
          <span className="status-item"><GitBranch aria-hidden="true" /> main</span>
          <span className="status-item status-changes"><Check aria-hidden="true" /> 0 changes</span>
        </div>
        <div className="statusbar-right">
          <span>Ln 1, Col 1</span>
          <span className="statusbar-divider" />
          <span>{currentFile.name.endsWith('.tsx') ? 'TypeScript React' : 'UTF-8'}</span>
          <Button
            aria-label={terminalOpen ? 'Collapse terminal' : 'Expand terminal'}
            className="status-terminal-toggle"
            onClick={() => setTerminalOpen((open) => !open)}
            size="sm"
            variant="ghost"
          >
            <Terminal aria-hidden="true" />
          </Button>
        </div>
      </footer>
    </div>
  )
}

export default App
