/**
 * Klijentski auth pozivi ka našem API-ju. Sesija živi u httpOnly cookie-ju
 * (`spiko_session`) koji postavlja API — frontend nikad ne vidi token.
 */
const API_URL = process.env.NEXT_PUBLIC_API_URL!

export async function authCall<T = { ok: true }>(
  path: string,
  body?: unknown,
  method: 'POST' | 'DELETE' = 'POST',
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    credentials: 'include',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
  if (!res.ok) {
    // Elysia validacija vraća {type:'validation', ...}; naš kod vraća {error}
    if (res.status === 422) throw new Error('Proveri unete podatke (email i lozinka od najmanje 8 karaktera).')
    throw new Error(json.error || json.message || `Greška ${res.status}`)
  }
  return json as T
}

export const signIn = (email: string, password: string) => authCall('/auth/login', { email, password })
export const signUp = (email: string, password: string, fullName: string) =>
  authCall('/auth/register', { email, password, fullName })
export const signOut = () => authCall('/auth/logout').catch(() => ({ ok: true }))
export const requestPasswordReset = (email: string) => authCall('/auth/forgot', { email })
export const resetPassword = (token: string, password: string) => authCall('/auth/reset', { token, password })
export const changePassword = (currentPassword: string, newPassword: string) =>
  authCall('/me/password', { currentPassword, newPassword })
export const changeEmail = (newEmail: string, password: string) =>
  authCall<{ ok: true; email: string }>('/me/email', { newEmail, password })
