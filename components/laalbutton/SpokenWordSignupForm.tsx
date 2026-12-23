'use client'

import { useState } from 'react'
import { SPOKEN_WORD_SMS_CONSENT, type SpokenWordWhatsAppLinks } from '@/lib/spokenWord'

const serif = { fontFamily: "'DM Serif Display', Georgia, serif" } as const

const fieldClass =
  'w-full rounded-xl border border-[#3a2a18] bg-[#0d0a07] px-4 py-3 text-base text-[#e8d9c4] placeholder:text-[#6b5030] focus:border-[#f5a623] focus:outline-none focus:ring-2 focus:ring-[#f5a623]/30'
const labelClass = 'block text-sm font-semibold text-[#e8d9c4] mb-1.5'

type SignupResponse = {
  error?: string
  emailSent?: boolean
  textSent?: boolean
  whatsapp?: SpokenWordWhatsAppLinks
}

type Done = { emailSent: boolean; textSent: boolean; links: SpokenWordWhatsAppLinks }

type Props = {
  /** True once at least one WhatsApp group link is set up, so the form can promise it. */
  groupsReady: boolean
}

export function SpokenWordSignupForm({ groupsReady }: Props) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  // Hidden from people; a filled value marks the submission as a bot.
  const [company, setCompany] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<Done | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError('')

    try {
      const response = await fetch('/api/spoken-word/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, company }),
      })
      const data = (await response.json().catch(() => ({}))) as SignupResponse
      if (!response.ok) throw new Error(data.error || 'We could not save your sign-up. Please try again.')
      setDone({
        emailSent: data.emailSent !== false,
        textSent: data.textSent === true,
        links: { audience: data.whatsapp?.audience ?? null, performer: data.whatsapp?.performer ?? null },
      })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We could not save your sign-up. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (done) {
    const hasGroups = Boolean(done.links.audience || done.links.performer)
    return (
      <div className="rounded-2xl border border-[#f5a623]/40 bg-[#1a0e07] p-6 md:p-8" role="status">
        <p className="text-[#f5a623] text-xs font-bold uppercase tracking-widest mb-2">You&apos;re in</p>
        <h2 className="text-2xl font-black text-[#e8d9c4] mb-3" style={serif}>
          You&apos;re on the list
        </h2>
        <p className="text-sm text-[#c8a882] leading-relaxed">
          {done.emailSent
            ? `We sent a confirmation to ${email.trim()}${done.textSent ? ' and a text to your phone' : ''}.`
            : 'Your spot is saved. The confirmation email did not go through, so keep this page handy.'}
          {hasGroups ? ' Join the WhatsApp group that fits you for event details and updates.' : ''}
        </p>

        {hasGroups && (
          <div className="mt-5 flex flex-col gap-3">
            {done.links.audience && (
              <a
                href={done.links.audience}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center rounded-xl bg-[#25D366] px-6 py-3 text-sm font-bold text-[#0d0a07] hover:bg-[#1fb857] transition-colors"
              >
                Join the audience WhatsApp group
              </a>
            )}
            {done.links.performer && (
              <a
                href={done.links.performer}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center rounded-xl border border-[#25D366]/60 px-6 py-3 text-sm font-bold text-[#25D366] hover:bg-[#25D366]/10 transition-colors"
              >
                Join the performers WhatsApp group
              </a>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-2xl border border-[#f5a623]/40 bg-[#1a0e07] p-6 md:p-8 space-y-5">
      <div>
        <p className="text-[#f5a623] text-xs font-bold uppercase tracking-widest mb-2">Sign up</p>
        <h2 className="text-2xl font-black text-[#e8d9c4] mb-2" style={serif}>
          Get on the list
        </h2>
        <p className="text-sm text-[#c8a882] leading-relaxed">
          {groupsReady
            ? "We'll email you the WhatsApp groups for the event: one for the audience and one for performers."
            : "We'll email you a confirmation and keep you posted about the event."}
        </p>
      </div>

      <label className="block">
        <span className={labelClass}>Name</span>
        <input
          required
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={fieldClass}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Email</span>
        <input
          required
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={fieldClass}
        />
      </label>

      <label className="block">
        <span className={labelClass}>
          Phone <span className="font-normal text-[#8a6a4a]">(optional)</span>
        </span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="647-555-0100"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          className={fieldClass}
        />
        <span className="mt-1.5 block text-xs leading-relaxed text-[#8a6a4a]">{SPOKEN_WORD_SMS_CONSENT}</span>
      </label>

      <div hidden aria-hidden="true">
        <label>
          Company
          <input tabIndex={-1} autoComplete="off" value={company} onChange={(event) => setCompany(event.target.value)} />
        </label>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full items-center justify-center rounded-xl bg-[#c41e3a] px-6 py-3.5 text-sm font-bold text-white hover:bg-[#a01830] transition-colors disabled:cursor-not-allowed disabled:bg-[#6b3038]"
      >
        {submitting ? 'Signing you up…' : 'Sign me up'}
      </button>
    </form>
  )
}
