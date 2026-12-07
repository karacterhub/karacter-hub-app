import type { ReactNode } from 'react'
import { useAuth } from './use-auth'

export default function RequireAuth({
  children,
  fallback = null,
}: {
  children: ReactNode
  fallback?: ReactNode
}) {
  const { session, loading } = useAuth()
  if (loading) return null
  return session ? children : fallback
}
