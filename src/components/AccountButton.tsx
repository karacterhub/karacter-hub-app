import { useState } from 'react'
import type { FormEvent } from 'react'
import { UserRound } from 'lucide-react'
import { Button } from '../../@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../@/components/ui/dialog'
import { useAuth } from '../lib/auth'

type AuthMode = 'sign-in' | 'sign-up'

export default function AccountButton() {
  const { user, loading, isConfigured, initializationError, signInWithPassword, signUpWithPassword, signInWithOAuth, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<AuthMode>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = mode === 'sign-in'
        ? await signInWithPassword(email, password)
        : await signUpWithPassword(email, password)
      if (result.error) {
        setError(result.error.message)
      } else if (mode === 'sign-up' && !result.session) {
        setNotice('Check your email for a confirmation link to finish creating your account.')
      }
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Authentication request failed.')
    } finally {
      setBusy(false)
    }
  }

  async function continueWithGitHub() {
    setBusy(true)
    setError('')
    try {
      const result = await signInWithOAuth('github')
      if (result.error) setError(result.error.message)
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'GitHub sign-in failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSignOut() {
    setBusy(true)
    setError('')
    try {
      const result = await signOut()
      if (result.error) setError(result.error.message)
      else setOpen(false)
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Sign out failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button
        aria-label={user?.email ? `Account: ${user.email}` : 'Account'}
        className="icon-button account-trigger"
        onClick={() => {
          setError('')
          setNotice('')
          setOpen(true)
        }}
        size="icon-lg"
        variant="ghost"
      >
        <UserRound aria-hidden="true" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby="account-description" className="project-dialog-content account-dialog">
          <DialogHeader className="project-dialog-header">
            <DialogTitle className="project-dialog-title">Account</DialogTitle>
            <DialogDescription className="project-dialog-description" id="account-description">
              Sign in to unlock future cloud features. Local editing and projects never require an account.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <p className="auth-muted" role="status">Checking cached session…</p>
          ) : user ? (
            <div className="auth-signed-in">
              <p>Signed in as <strong>{user.email ?? 'your account'}</strong></p>
              <Button disabled={busy} onClick={() => void handleSignOut()} type="button" variant="outline">
                {busy ? 'Signing out…' : 'Sign out'}
              </Button>
            </div>
          ) : (
            <>
              {!isConfigured && (
                <p className="auth-not-configured" role="status">
                  Authentication is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment to enable sign-in.
                </p>
              )}
              {initializationError && <p className="auth-error" role="alert">{initializationError}</p>}
              <form className="auth-form" onSubmit={(event) => void submit(event)}>
                <label className="project-dialog-label" htmlFor="auth-email">Email</label>
                <input
                  autoComplete="email"
                  className="project-dialog-input"
                  disabled={!isConfigured || busy}
                  id="auth-email"
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  type="email"
                  value={email}
                />
                <label className="project-dialog-label" htmlFor="auth-password">Password</label>
                <input
                  autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                  className="project-dialog-input"
                  disabled={!isConfigured || busy}
                  id="auth-password"
                  minLength={6}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type="password"
                  value={password}
                />
                {error && <p className="auth-error" role="alert">{error}</p>}
                {notice && <p className="auth-notice" role="status">{notice}</p>}
                <Button className="auth-submit" disabled={!isConfigured || busy} type="submit">
                  {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
                </Button>
              </form>
              <Button
                className="auth-github"
                disabled={!isConfigured || busy}
                onClick={() => void continueWithGitHub()}
                type="button"
                variant="outline"
              >
                {busy ? 'Please wait…' : 'Continue with GitHub'}
              </Button>
              <p className="auth-mode-switch">
                {mode === 'sign-in' ? 'New to Karacter Hub?' : 'Already have an account?'}{' '}
                <button
                  disabled={!isConfigured || busy}
                  onClick={() => {
                    setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in')
                    setError('')
                    setNotice('')
                  }}
                  type="button"
                >
                  {mode === 'sign-in' ? 'Sign up' : 'Sign in'}
                </button>
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
