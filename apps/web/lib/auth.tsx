'use client'

import { usePathname } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useState } from 'react'

const API_URL = process.env.NEXT_PUBLIC_API_URL!

export type Session = { user: { id: string; email: string | null; role: string } }
type Ctx = { session: Session | null; loading: boolean; refresh: () => Promise<void> }
const AuthCtx = createContext<Ctx>({ session: null, loading: true, refresh: async () => {} })

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const pathname = usePathname()

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/me`, { credentials: 'include' })
      if (!res.ok) {
        setSession(null)
        return
      }
      const json = (await res.json()) as { user: { userId: string; email: string | null; role: string } }
      setSession({ user: { id: json.user.userId, email: json.user.email, role: json.user.role } })
    } catch {
      setSession(null)
    } finally {
      setLoading(false)
    }
  }, [])

  // Ponovo proveri pri promeni rute (posle login/logout redirect-a)
  useEffect(() => {
    refresh()
  }, [refresh, pathname])

  return <AuthCtx.Provider value={{ session, loading, refresh }}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)
