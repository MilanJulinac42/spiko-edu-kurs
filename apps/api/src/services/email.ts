import { env } from '../env'

/**
 * Transakcioni email preko Resend HTTP API-ja (bez SDK zavisnosti).
 * Bez EMAIL_API_KEY: ne šalje ništa, samo loguje (lokalni razvoj).
 */
export async function sendEmail(opts: {
  to: string
  subject: string
  html: string
}): Promise<{ id: string }> {
  if (!env.EMAIL_API_KEY) {
    console.warn(`[email] EMAIL_API_KEY nije postavljen — preskačem "${opts.subject}" → ${opts.to}`)
    console.warn(`[email] sadržaj: ${opts.html}`)
    return { id: 'noop' }
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.EMAIL_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [opts.to], subject: opts.subject, html: opts.html }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`[email] Resend ${res.status}: ${text}`)
  }
  const data = (await res.json()) as { id?: string }
  return { id: data.id ?? 'unknown' }
}
