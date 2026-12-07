import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { SupabaseAuthProvider, UnconfiguredAuthProvider } from './provider'
import type { AuthSession } from './provider'
import type { AuthProvider as AuthProviderInterface } from './provider'
import { AuthContext } from './context-value'

function createProvider(): AuthProviderInterface {
  const { VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY } = import.meta.env
  if (!VITE_SUPABASE_URL || !VITE_SUPABASE_ANON_KEY) return new UnconfiguredAuthProvider()
  return new SupabaseAuthProvider(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)
}

export function AuthProviderBoundary({ children }: { children: ReactNode }) {
  const [provider] = useState(createProvider)
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [initializationError, setInitializationError] = useState<string | null>(null)
  const sessionRef = useRef<AuthSession | null>(null)

  const updateSession = useCallback((nextSession: AuthSession | null) => {
    sessionRef.current = nextSession
    setSession(nextSession)
  }, [])

  useEffect(() => {
    let active = true
    let observedAuthEvent = false
    let unsubscribe: (() => void) | undefined

    const listen = async () => {
      try {
        const stopListening = await provider.onAuthStateChange((nextSession) => {
          observedAuthEvent = true
          if (!nextSession && !navigator.onLine && sessionRef.current) return
          updateSession(nextSession)
        })
        if (active) unsubscribe = stopListening
        else stopListening()
      } catch (error) {
        if (active) {
          setInitializationError(error instanceof Error ? error.message : 'Could not initialize authentication.')
        }
      }

      try {
        const cachedSession = await provider.getSession()
        if (active && !observedAuthEvent) updateSession(cachedSession)
      } catch (error) {
        if (active) {
          setInitializationError(error instanceof Error ? error.message : 'Could not restore the cached session.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    const refreshCachedSession = () => {
      void provider.getSession()
        .then((cachedSession) => {
          if (active) updateSession(cachedSession)
        })
        .catch((error: unknown) => {
          if (active) {
            setInitializationError(error instanceof Error ? error.message : 'Could not refresh the cached session.')
          }
        })
    }

    void listen()
    window.addEventListener('online', refreshCachedSession)
    return () => {
      active = false
      unsubscribe?.()
      window.removeEventListener('online', refreshCachedSession)
    }
  }, [provider, updateSession])

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const result = await provider.signInWithPassword(email, password)
    if (result.session) updateSession(result.session)
    return result
  }, [provider, updateSession])

  const signUpWithPassword = useCallback(async (email: string, password: string) => {
    const result = await provider.signUpWithPassword(email, password)
    if (result.session) updateSession(result.session)
    return result
  }, [provider, updateSession])

  const signInWithOAuth = useCallback((authProvider: 'github') => (
    provider.signInWithOAuth(authProvider)
  ), [provider])

  const signOut = useCallback(async () => {
    const result = await provider.signOut()
    if (!result.error) updateSession(null)
    return result
  }, [provider, updateSession])

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
        isConfigured: provider.isConfigured,
        initializationError,
        signInWithPassword,
        signUpWithPassword,
        signInWithOAuth,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
