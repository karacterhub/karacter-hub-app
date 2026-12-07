import type { Session } from '@supabase/supabase-js'

export type AuthSession = Session

export type AuthResult = {
  error: Error | null
  session?: AuthSession | null
}

export interface AuthProvider {
  readonly isConfigured: boolean
  getSession(): Promise<AuthSession | null>
  signInWithPassword(email: string, password: string): Promise<AuthResult>
  signUpWithPassword(email: string, password: string): Promise<AuthResult>
  signInWithOAuth(provider: 'github'): Promise<AuthResult>
  signOut(): Promise<AuthResult>
  onAuthStateChange(callback: (session: AuthSession | null) => void): Promise<() => void>
}

export class SupabaseAuthProvider implements AuthProvider {
  readonly isConfigured = true
  private clientPromise?: ReturnType<typeof this.createClient>
  private readonly url: string
  private readonly anonKey: string

  constructor(
    url: string,
    anonKey: string,
  ) {
    this.url = url
    this.anonKey = anonKey
  }

  private async createClient() {
    const { createClient } = await import('@supabase/supabase-js')
    return createClient(this.url, this.anonKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  }

  private getClient() {
    this.clientPromise ??= this.createClient()
    return this.clientPromise
  }

  async getSession(): Promise<AuthSession | null> {
    const client = await this.getClient()
    const { data, error } = await client.auth.getSession()
    if (error) throw error
    return data.session
  }

  async signInWithPassword(email: string, password: string): Promise<AuthResult> {
    const client = await this.getClient()
    const { data, error } = await client.auth.signInWithPassword({ email, password })
    return { error, session: data.session }
  }

  async signUpWithPassword(email: string, password: string): Promise<AuthResult> {
    const client = await this.getClient()
    const { data, error } = await client.auth.signUp({ email, password })
    return { error, session: data.session }
  }

  async signInWithOAuth(provider: 'github'): Promise<AuthResult> {
    const client = await this.getClient()
    const { error } = await client.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin },
    })
    return { error }
  }

  async signOut(): Promise<AuthResult> {
    const client = await this.getClient()
    const { error } = await client.auth.signOut()
    return { error }
  }

  async onAuthStateChange(callback: (session: AuthSession | null) => void): Promise<() => void> {
    const client = await this.getClient()
    const { data } = client.auth.onAuthStateChange((_event, session) => callback(session))
    return () => data.subscription.unsubscribe()
  }
}

export class UnconfiguredAuthProvider implements AuthProvider {
  readonly isConfigured = false

  async getSession(): Promise<null> {
    return null
  }

  async signInWithPassword(): Promise<AuthResult> {
    return this.notConfigured()
  }

  async signUpWithPassword(): Promise<AuthResult> {
    return this.notConfigured()
  }

  async signInWithOAuth(): Promise<AuthResult> {
    return this.notConfigured()
  }

  async signOut(): Promise<AuthResult> {
    return { error: null }
  }

  async onAuthStateChange(): Promise<() => void> {
    return () => {}
  }

  private notConfigured(): AuthResult {
    return { error: new Error('Authentication is not configured. Add the Supabase environment variables to enable it.') }
  }
}
