# Karacter Hub

Karacter Hub is an offline-first, mobile-friendly code workspace. Create local
projects, edit files, and use a terminal backed by a virtual project filesystem.

## Development

- `npm run dev` starts the Vite development server.
- `npm run build` type-checks and builds the production app.
- `npm run lint` runs ESLint.
- `npm run preview` serves the production build locally.

## Offline-first design

Project files are stored on-device with the Origin Private File System when
available, with IndexedDB as a fallback. The production PWA service worker
caches the app shell and bundled assets for offline use after the first visit.
The terminal is a local shell emulator; it does not run system processes.

## Running JavaScript

Use `run <file.js>` to execute a project JavaScript file in an isolated
QuickJS WebAssembly runtime inside a dedicated Web Worker. Execution is limited
to 5 seconds, 32 MiB of QuickJS memory, and 32 KiB of console output. Scripts
have no Node APIs, network access, or filesystem access; `workspace.fileName`
is the only read-only workspace helper. `require` and project-file imports are
not available.
