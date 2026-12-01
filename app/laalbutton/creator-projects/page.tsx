import type { Metadata } from 'next'
import Link from 'next/link'
import { LB_MEDIA } from '@/lib/laalbutton/media'

export const revalidate = 3600

export const metadata: Metadata = {
  title: 'Creator Projects',
  description:
    'A guide for artists, educators and creative collaborators. Propose a performing-arts project that Laal Button may approve, support and deliver as part of its charitable arts programming.',
  openGraph: {
    title: 'Creator Projects | Laal Button',
    description:
      'Bring an artistic idea. Build a project with Laal Button. Invite your community to help make it happen.',
    url: 'https://laalbutton.com/laalbutton/creator-projects',
    images: [{ url: LB_MEDIA.aboutHero.src, alt: LB_MEDIA.aboutHero.alt }],
  },
}

const serif = { fontFamily: "'DM Serif Display', Georgia, serif" } as const

const PROPOSAL_EMAIL = 'events@laalbutton.com'
const PROPOSAL_MAILTO = `mailto:${PROPOSAL_EMAIL}`

const NAV = [
  { id: 'overview', label: 'Program Overview' },
  { id: 'purpose', label: 'Our Charitable Purpose' },
  { id: 'project-types', label: 'Eligible Project Types' },
  { id: 'how-it-works', label: 'How It Works' },
  { id: 'fundraising', label: 'Fundraising and Donations' },
  { id: 'compensation', label: 'Creator Compensation' },
  { id: 'responsibilities', label: 'Responsibilities' },
  { id: 'apply', label: 'How to Apply' },
] as const

const PURPOSES = [
  'Advance education by providing structured courses, workshops and instructional seminars in performing arts, including comedy, theatre, storytelling and spoken-word performances, particularly within South Asian communities in Toronto and surrounding areas.',
  'Advance public appreciation of the arts by producing public performances and providing opportunities for qualified artists to exhibit, present and perform their artistic works before public audiences.',
  'Carry out related activities that are incidental and ancillary to those purposes.',
]

const PROJECT_TYPES = [
  {
    type: 'Public performance / showcase',
    shows: 'A defined artistic work or program, public audience, credible artistic quality and a fair selection or curation process.',
  },
  {
    type: 'Arts education',
    shows: 'Structured learning objectives, lesson/workshop plan, qualified instruction, participant learning and feedback or evaluation.',
  },
  {
    type: 'Comedy / open mic',
    shows: 'A curated public arts presentation or a structured learning/practice program. An unstructured open stage alone may not be enough.',
  },
  {
    type: 'Festival / multi-artist event',
    shows: 'A clear performing-arts focus, quality standards for each key component, public access and appropriate separation of commercial or non-charitable elements.',
  },
  {
    type: 'Cultural / multilingual work',
    shows: 'A focus on the artistic form, its performance, teaching or public appreciation—not cultural promotion alone.',
  },
]

const STEPS = [
  {
    title: 'Submit an idea',
    body: 'Tell us what you want to create, who it will serve, what the public will experience or learn, the timeline and an estimated budget.',
  },
  {
    title: 'Laal Button reviews it',
    body: 'We assess charitable-purpose fit, public benefit, artistic merit or educational structure, feasibility, budget, safety and our ability to oversee the project.',
  },
  {
    title: 'Agree on the project',
    body: 'If approved, we confirm the scope, deliverables, budget, roles, schedule, reporting, fundraising language and any compensation in writing before work begins.',
  },
  {
    title: 'Invite your network to support it',
    body: 'You may act as a fundraising ambassador using Laal Button-approved wording and donation links. Donations must be made directly to Laal Button.',
  },
  {
    title: 'Deliver with oversight',
    body: 'Laal Button remains responsible for the charitable project, approves material changes and expenses, monitors progress and keeps project records.',
  },
  {
    title: 'Report and close',
    body: 'You provide agreed evidence of delivery, attendance or participation, outcomes, expense information and a short final report.',
  },
]

const FUNDRAISING_RULES = [
  'Creators do not collect or hold donations. Use the official Laal Button donation page or another payment method approved by Laal Button.',
  'Do not promise that donations will be transferred to you, that a project is guaranteed, or that every contribution will receive a tax receipt.',
  'Laal Button controls donations and applies them to its charitable work, taking donor restrictions and applicable law into account. If a project changes, is cancelled or raises more than expected, Laal Button will determine the appropriate charitable use of the funds and communicate material changes.',
  'Official donation receipts are issued only by Laal Button when the contribution qualifies as a gift under tax rules. If a donor receives an advantage—such as a ticket, meal, merchandise or other benefit—the receiptable amount may be reduced or no receipt may be available.',
  'Do not offer tickets, products, services, sponsorship benefits or other advantages in exchange for a donation without prior written approval.',
]

const RESPONSIBILITIES = [
  'Be accurate and transparent in all public statements and fundraising communications.',
  'Use only approved project descriptions, budgets, logos, donation links and fundraising materials.',
  'Deliver the agreed activities and notify Laal Button promptly about delays, risks, budget changes or complaints.',
  'Keep receipts and records for expenses paid from project funds and provide them when requested.',
  'Respect participant safety, accessibility, privacy, consent, intellectual property and applicable venue requirements.',
  'Do not make commitments, sign contracts or spend money on Laal Button’s behalf unless specifically authorized in writing.',
]

const PROPOSAL_ITEMS = [
  'Your name, contact information, artistic background and relevant experience.',
  'Project title, format, description and the charitable purpose it is intended to advance.',
  'Who will participate or benefit, how the public can access it, and expected audience or learner numbers.',
  'For performances: the artistic concept, proposed artists, selection process and evidence of artistic quality.',
  'For education: learning objectives, curriculum or session outline, instructor qualifications and how learning will be assessed.',
  'A timeline, venue, production plan, risks and accessibility/safety considerations.',
  'An itemized budget, proposed artist/creator fees, administration costs and fundraising target.',
  'Your proposed role in fundraising and the networks or community you may reach.',
]

const FURTHER_READING = [
  {
    label: 'CG-018, Arts activities and charitable registration',
    href: 'https://www.canada.ca/en/revenue-agency/services/charities-giving/charities/policies-guidance/guidance-018-arts-activities-charitable-registration.html',
  },
  {
    label: 'CG-004, Using an intermediary to carry out a charity’s activities within Canada',
    href: 'https://www.canada.ca/en/revenue-agency/services/charities-giving/charities/policies-guidance/using-intermediary-carry-a-charitys-activities-within-canada.html',
  },
  {
    label: 'CG-013, Fundraising by registered charities',
    href: 'https://www.canada.ca/en/revenue-agency/services/charities-giving/charities/policies-guidance/fundraising-registered-charities-guidance.html',
  },
  {
    label: 'CRA charities policies and guidance',
    href: 'https://www.canada.ca/en/revenue-agency/services/charities-giving/charities/policies-guidance.html',
  },
]

function SectionHeading({
  eyebrow,
  title,
  id,
}: {
  eyebrow: string
  title: string
  id: string
}) {
  return (
    <div className="max-w-3xl mb-8">
      <p className="text-[#c41e3a] text-xs font-bold uppercase tracking-[0.2em] mb-2">{eyebrow}</p>
      <h2 id={id} className="text-3xl md:text-4xl font-black text-[#e8d9c4] scroll-mt-28" style={serif}>
        {title}
      </h2>
    </div>
  )
}

export default function CreatorProjectsPage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-[#2a1a0e]">
        <div aria-hidden className="pointer-events-none absolute inset-0 z-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={LB_MEDIA.aboutHero.src}
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-center opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0d0a07] via-[#0d0a07]/92 to-[#0d0a07]/75" />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 70% 50% at 50% 0%, rgba(196,30,58,0.14) 0%, transparent 70%)',
            }}
          />
        </div>

        <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 md:py-24">
          <Link
            href="/laalbutton"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6b5030] hover:text-[#f5a623] uppercase tracking-widest mb-8 transition-colors"
          >
            ← Back
          </Link>

          <div className="max-w-3xl">
            <p className="text-[#c41e3a] text-xs font-bold uppercase tracking-[0.2em] mb-4">
              For artists, educators and creative collaborators
            </p>
            <h1 className="text-5xl md:text-6xl font-black leading-[0.95] text-[#e8d9c4] mb-5" style={serif}>
              Creator Projects
            </h1>
            <p className="text-[#c8a882] text-lg md:text-xl leading-relaxed mb-4">
              Bring an artistic idea. Build a project with us. Invite your community to help make it happen.
            </p>
            <p className="text-[#8a6a4a] text-sm leading-relaxed mb-8 max-w-2xl">
              Laal Button is a registered Canadian charity. Every proposal is reviewed individually.
              Submission does not guarantee approval, funding, payment, or a charitable donation receipt.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <a
                href={PROPOSAL_MAILTO}
                className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-[#c41e3a] text-white font-bold text-sm hover:bg-[#a01830] transition-colors"
              >
                Submit a project proposal
              </a>
              <a
                href="#how-it-works"
                className="inline-flex items-center justify-center px-6 py-3 rounded-xl border border-[#3a2a18] text-[#c8a882] font-bold text-sm hover:border-[#c41e3a]/40 hover:text-[#f5a623] transition-colors"
              >
                See how it works
              </a>
            </div>
          </div>
        </div>
      </section>

      <nav aria-label="On this page" className="sticky top-16 z-40 border-b border-[#2a1a0e] bg-[#0d0a07]/95 backdrop-blur">
        <div className="mx-auto max-w-6xl px-5">
          <ul className="flex gap-2 overflow-x-auto py-3 md:flex-wrap md:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {NAV.map((item) => (
              <li key={item.id} className="shrink-0">
                <a
                  href={`#${item.id}`}
                  className="inline-flex px-3 py-1.5 rounded-full border border-[#2a1a0e] text-xs font-semibold text-[#c8a882] hover:border-[#c41e3a]/40 hover:text-[#f5a623] transition-colors"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <section id="overview" className="mx-auto max-w-6xl px-5 py-14 scroll-mt-28">
        <SectionHeading eyebrow="01" title="Program Overview" id="overview-heading" />
        <div className="max-w-3xl space-y-4 text-[#c8a882] leading-relaxed">
          <p>
            Laal Button invites creators to propose performing-arts projects that Laal Button may
            approve, support and deliver as part of its charitable arts programming. Approved creators
            can help raise donations from their own networks and may also be engaged to provide
            artistic, teaching or production services.
          </p>
          <p className="text-sm text-[#8a6a4a]">
            In plain terms: you bring the artistic idea. If Laal Button approves it, the charity runs
            the project, and you may help invite your community to donate directly to Laal Button.
            You may also be hired for real artistic, teaching or production work. None of that is
            promised when you submit.
          </p>
        </div>
      </section>

      <section id="purpose" className="mx-auto max-w-6xl px-5 py-14 border-t border-[#2a1a0e] scroll-mt-28">
        <SectionHeading eyebrow="02" title="Our Charitable Purpose" id="purpose-heading" />
        <p className="max-w-3xl text-[#c8a882] leading-relaxed mb-6">
          Laal Button’s registered purposes include:
        </p>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          {PURPOSES.map((purpose, index) => (
            <li key={purpose} className="rounded-2xl border border-[#2a1a0e] bg-[#120c06] p-5">
              <p className="text-[#f5a623] text-xs font-bold uppercase tracking-widest mb-3">
                {String(index + 1).padStart(2, '0')}
              </p>
              <p className="text-sm text-[#c8a882] leading-relaxed">{purpose}</p>
            </li>
          ))}
        </ol>
        <div className="max-w-3xl space-y-4 text-[#c8a882] leading-relaxed">
          <p>
            Projects must be designed to further one or more of these purposes and provide a public
            benefit. A project that simply promotes an individual creator, private event, commercial
            venture or cultural identity without a qualifying arts or education purpose may not be
            eligible.
          </p>
          <p className="text-sm text-[#8a6a4a]">
            A public benefit means the project teaches performing arts or presents artistic work to a
            public audience. Promoting a person, a private gathering, a business, or a culture by
            itself is not enough.
          </p>
        </div>
      </section>

      <section id="project-types" className="mx-auto max-w-6xl px-5 py-14 border-t border-[#2a1a0e] scroll-mt-28">
        <SectionHeading eyebrow="03" title="Eligible Project Types" id="project-types-heading" />
        <p className="max-w-3xl text-[#c8a882] leading-relaxed mb-6">
          What kinds of projects may fit? A strong proposal shows the public arts or learning outcome,
          not only the creator’s profile.
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {PROJECT_TYPES.map((project) => (
            <article key={project.type} className="rounded-2xl border border-[#2a1a0e] bg-[#120c06] p-6">
              <h3 className="text-xl font-black text-[#e8d9c4] mb-3" style={serif}>
                {project.type}
              </h3>
              <p className="text-xs font-bold uppercase tracking-widest text-[#f5a623] mb-2">
                What a strong proposal demonstrates
              </p>
              <p className="text-sm text-[#c8a882] leading-relaxed">{project.shows}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-6xl px-5 py-14 border-t border-[#2a1a0e] scroll-mt-28">
        <SectionHeading eyebrow="04" title="How It Works" id="how-it-works-heading" />
        <p className="max-w-3xl text-[#c8a882] leading-relaxed mb-8">
          How the collaboration works. Work starts only after written approval.
        </p>
        <ol className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {STEPS.map((step, index) => (
            <li key={step.title} className="rounded-2xl border border-[#2a1a0e] bg-[#120c06] p-6">
              <p className="text-[#c41e3a] text-sm font-black mb-2">{index + 1}</p>
              <h3 className="text-lg font-black text-[#e8d9c4] mb-2" style={serif}>
                {step.title}
              </h3>
              <p className="text-sm text-[#c8a882] leading-relaxed">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="fundraising" className="mx-auto max-w-6xl px-5 py-14 border-t border-[#2a1a0e] scroll-mt-28">
        <SectionHeading eyebrow="05" title="Fundraising and Donations" id="fundraising-heading" />
        <p className="max-w-3xl text-[#c8a882] leading-relaxed mb-6">
          Donations belong to Laal Button. Creators help invite support. They do not collect, hold,
          or receive the money raised.
        </p>
        <ul className="max-w-3xl space-y-3">
          {FUNDRAISING_RULES.map((rule) => (
            <li key={rule} className="rounded-2xl border border-[#3a2a18] bg-[#1a1208] px-5 py-4 text-sm text-[#c8a882] leading-relaxed">
              {rule}
            </li>
          ))}
        </ul>
        <p className="max-w-3xl mt-4 text-sm text-[#8a6a4a] leading-relaxed">
          A tax receipt is the official donation receipt. Laal Button issues one only when the gift
          qualifies. If someone receives a ticket, meal, merchandise or another benefit, the receipt
          may be smaller, or there may be no receipt.
        </p>
      </section>

      <section id="compensation" className="mx-auto max-w-6xl px-5 py-14 border-t border-[#2a1a0e] scroll-mt-28">
        <SectionHeading eyebrow="06" title="Creator Compensation" id="compensation-heading" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <article className="rounded-2xl border border-[#2a1a0e] bg-[#120c06] p-6">
            <h3 className="text-xl font-black text-[#e8d9c4] mb-3" style={serif}>
              Creator payment and private benefit
            </h3>
            <p className="text-sm text-[#c8a882] leading-relaxed">
              A creator may be paid for genuine artistic, teaching, production or other approved
              services. Any payment must be agreed in advance, reasonable for the work, supported by
              deliverables and records, and approved through Laal Button’s conflict-of-interest
              process. Payment is not a reward or commission for the amount raised. A creator must
              disclose any personal or financial interest in suppliers, performers or other project
              decisions.
            </p>
            <p className="text-sm text-[#8a6a4a] leading-relaxed mt-4">
              Pay, when it is approved, is for the work you do. It is not a percentage of donations.
            </p>
          </article>
          <article className="rounded-2xl border border-[#2a1a0e] bg-[#120c06] p-6">
            <h3 className="text-xl font-black text-[#e8d9c4] mb-3" style={serif}>
              Project administration and costs
            </h3>
            <p className="text-sm text-[#c8a882] leading-relaxed">
              An approved project budget may include reasonable costs for planning, coordination,
              oversight, bookkeeping, reporting, venue, equipment, artist fees and instruction where
              they are necessary for the approved charitable activity. Laal Button will identify and
              approve these costs in advance. Administrative and fundraising work may be treated
              differently for accounting and charity reporting, so no standard percentage is
              automatically deducted from funds raised.
            </p>
          </article>
        </div>
      </section>

      <section id="responsibilities" className="mx-auto max-w-6xl px-5 py-14 border-t border-[#2a1a0e] scroll-mt-28">
        <SectionHeading eyebrow="07" title="Responsibilities" id="responsibilities-heading" />
        <p className="max-w-3xl text-[#c8a882] leading-relaxed mb-6">
          What Laal Button expects from collaborators:
        </p>
        <ul className="max-w-3xl space-y-3">
          {RESPONSIBILITIES.map((item) => (
            <li key={item} className="flex gap-3 text-sm text-[#c8a882] leading-relaxed">
              <span aria-hidden className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#c41e3a]" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <section id="apply" className="mx-auto max-w-6xl px-5 py-14 border-t border-[#2a1a0e] scroll-mt-28">
        <SectionHeading eyebrow="08" title="How to Apply" id="apply-heading" />
        <p className="max-w-3xl text-[#c8a882] leading-relaxed mb-6">
          Send Laal Button a project proposal containing:
        </p>
        <ol className="max-w-3xl space-y-3 mb-8">
          {PROPOSAL_ITEMS.map((item, index) => (
            <li key={item} className="flex gap-3 rounded-2xl border border-[#2a1a0e] bg-[#120c06] px-5 py-4">
              <span className="text-[#f5a623] text-sm font-black shrink-0">{index + 1}</span>
              <span className="text-sm text-[#c8a882] leading-relaxed">{item}</span>
            </li>
          ))}
        </ol>

        <div
          id="proposal-form"
          className="max-w-3xl rounded-2xl border border-[#c41e3a]/40 bg-[#1a0e07] p-6 md:p-8 scroll-mt-28"
        >
          <p className="text-[#f5a623] text-xs font-bold uppercase tracking-widest mb-2">
            Proposal form
          </p>
          <h3 className="text-2xl font-black text-[#e8d9c4] mb-3" style={serif}>
            Submit a project proposal
          </h3>
          <p className="text-sm text-[#c8a882] leading-relaxed mb-3">
            An online proposal form is not available yet. Email your proposal to{' '}
            <a href={PROPOSAL_MAILTO} className="font-semibold text-[#f5a623] underline underline-offset-2">
              {PROPOSAL_EMAIL}
            </a>{' '}
            and include every item in the list above.
          </p>
          <p className="text-sm text-[#8a6a4a] leading-relaxed mb-6">
            Questions or proposals: contact Laal Button through its official website or designated
            program contact.
          </p>
          <a
            href={PROPOSAL_MAILTO}
            className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-[#c41e3a] text-white font-bold text-sm hover:bg-[#a01830] transition-colors"
          >
            Submit a project proposal
          </a>
        </div>

        <aside className="max-w-3xl mt-6 rounded-2xl border border-[#3a2a18] bg-[#120c06] p-6">
          <h3 className="text-lg font-black text-[#e8d9c4] mb-2" style={serif}>
            Important
          </h3>
          <p className="text-sm text-[#c8a882] leading-relaxed">
            This guide explains Laal Button’s proposed Creator Projects process. It is not a contract,
            legal opinion or guarantee of approval. A project may proceed only after written approval
            and a project-specific agreement signed by authorized Laal Button representatives. Laal
            Button may decline, pause, change or end a project where required to protect its charitable
            purposes, participants, donors or legal obligations.
          </p>
        </aside>

        <div className="max-w-3xl mt-8">
          <h3 className="text-lg font-black text-[#e8d9c4] mb-3" style={serif}>
            Further reading
          </h3>
          <ul className="space-y-2">
            {FURTHER_READING.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-semibold text-[#f5a623] hover:text-[#e8d9c4] underline underline-offset-2"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <style>{`@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&display=swap');`}</style>
    </>
  )
}
