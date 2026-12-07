import { createContext } from 'react'
import type { AuthResult, AuthSession } from './provider'

export type AuthContextValue = {
  session: AuthSession | null
  user: AuthSession['user'] | null
  loading: boolean
  isConfigured: boolean
  initializationError: string | null
  signInWithPassword(email: string, password: string): Promise<AuthResult>
  signUpWithPassword(email: string, password: string): Promise<AuthResult>
  signInWithOAuth(provider: 'github'): Promise<AuthResult>
  signOut(): Promise<AuthResult>
}

export const AuthContext = createContext<AuthContextValue | null>(null)
