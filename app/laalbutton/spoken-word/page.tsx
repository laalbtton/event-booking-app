import type { Metadata } from 'next'
import Link from 'next/link'
import { LBIconBadge } from '@/components/laalbutton/LBIcons'
import { SpokenWordSignupForm } from '@/components/laalbutton/SpokenWordSignupForm'
import { getSpokenWordWhatsAppLinks } from '@/lib/server/spokenWord'
import { SPOKEN_WORD_PARTNERS } from '@/lib/spokenWord'

export const metadata: Metadata = {
  title: 'Spoken Word',
  description:
    'Spoken Word at Sukoon Ghar, presented by Laal Button. Sign up to get the event details and join the WhatsApp groups for audience and performers.',
  openGraph: {
    title: 'Spoken Word at Sukoon Ghar | Laal Button',
    description: 'An evening of poetry, stories and spoken word. Sign up to get the details.',
    url: 'https://laalbutton.com/laalbutton/spoken-word',
  },
}

const serif = { fontFamily: "'DM Serif Display', Georgia, serif" } as const
const ACCENT = '#f5a623'

export default function SpokenWordPage() {
  const links = getSpokenWordWhatsAppLinks()
  const groupsReady = Boolean(links.audience || links.performer)

  return (
    <>
      {/* Hero + sign-up. The form sits high on the page: most visitors arrive by scanning the poster on a phone. */}
      <section className="relative overflow-hidden border-b border-[#2a1a0e]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: 'radial-gradient(ellipse 70% 50% at 50% 0%, rgba(245,166,35,0.12) 0%, transparent 70%)',
          }}
        />
        <div className="relative mx-auto max-w-6xl px-5 py-10 md:py-20">
          <Link
            href="/laalbutton"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6b5030] hover:text-[#f5a623] uppercase tracking-widest mb-6 md:mb-8 transition-colors"
          >
            ← Back
          </Link>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-12 md:items-start">
            <div>
              <p className="text-[#f5a623] text-xs font-bold uppercase tracking-[0.2em] mb-4">
                Laal Button × Sukoon Ghar
              </p>
              <h1 className="text-4xl md:text-6xl font-black leading-[0.95] text-[#e8d9c4] mb-5" style={serif}>
                Spoken Word
                <br />
                <span className="text-[#f5a623]">at Sukoon Ghar</span>
              </h1>
              <p className="text-[#8a6a4a] text-lg leading-relaxed">
                An evening of poetry, stories and spoken word at Sukoon Ghar, presented by Laal Button. Sign up to
                get the details, whether you want to listen or take the mic.
              </p>

              <div className="mt-8 hidden space-y-4 md:block">
                <div className="flex items-center gap-4">
                  <LBIconBadge name="audience" accentColor={ACCENT} size="sm" />
                  <div>
                    <p className="text-[#c8a882] font-bold text-sm">Here to listen</p>
                    <p className="text-[#6b5030] text-xs">A WhatsApp group for event details and updates.</p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <LBIconBadge name="performer" accentColor={ACCENT} size="sm" />
                  <div>
                    <p className="text-[#c8a882] font-bold text-sm">Here to perform</p>
                    <p className="text-[#6b5030] text-xs">A WhatsApp group for those who want to take the mic.</p>
                  </div>
                </div>
              </div>
            </div>

            <SpokenWordSignupForm groupsReady={groupsReady} />
          </div>
        </div>
      </section>

      {/* Who is behind it */}
      <section className="mx-auto max-w-6xl px-5 py-12 md:py-14">
        <p className="text-[#f5a623] text-xs font-bold uppercase tracking-[0.2em] mb-2">Who&apos;s behind it</p>
        <h2 className="text-3xl font-black text-[#e8d9c4] mb-8" style={serif}>
          Follow along on Instagram
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {SPOKEN_WORD_PARTNERS.map((partner) => (
            <a
              key={partner.handle}
              href={partner.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group block rounded-2xl border border-[#2a1a0e] bg-[#120c06] p-6 transition-colors hover:border-[#f5a623]/40"
            >
              <p className="text-[#8a6a4a] text-xs font-bold uppercase tracking-widest mb-2">{partner.role}</p>
              <p className="text-xl font-bold text-[#e8d9c4] group-hover:text-[#f5a623] transition-colors" style={serif}>
                {partner.name}
              </p>
              <p className="mt-1 text-sm text-[#c8a882]">
                @{partner.handle} <span aria-hidden>↗</span>
              </p>
            </a>
          ))}
        </div>
      </section>

      <style>{`@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&display=swap');`}</style>
    </>
  )
}
