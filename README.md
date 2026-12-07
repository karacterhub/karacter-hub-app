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

## Optional authentication

Authentication is optional and does not gate local projects, the editor,
terminal, or console. To enable email/password and GitHub sign-in:

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase
   project settings. The anon key is intended for client apps; never put a
   service-role key or other secret in a `VITE_` variable.
3. Enable Email and GitHub providers in Supabase Auth. For GitHub OAuth, set
   the Supabase callback URL in your GitHub OAuth app and allow your app's
   origin in Supabase's redirect URL settings.
4. Restart `npm run dev`. Without both variables, Karacter Hub remains signed
   out and works locally without authentication errors.

## Running JavaScript

Use `run <file.js>` to execute a project JavaScript file in an isolated
QuickJS WebAssembly runtime inside a dedicated Web Worker. Execution is limited
to 5 seconds, 32 MiB of QuickJS memory, and 32 KiB of console output. Scripts
have no Node APIs, network access, or filesystem access; `workspace.fileName`
is the only read-only workspace helper. `require` and project-file imports are
not available.
