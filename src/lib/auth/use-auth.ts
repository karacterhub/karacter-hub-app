import { useContext } from 'react'
import { AuthContext } from './context-value'

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProviderBoundary.')
  return context
}
