'use client'

import { useState } from 'react'

const FORMATS = [
  'Public performance / showcase',
  'Arts education',
  'Comedy / open mic',
  'Festival / multi-artist event',
  'Cultural / multilingual work',
] as const

const PURPOSES = [
  'Advance education in performing arts',
  'Advance public appreciation of the arts',
  'Related activities incidental to those purposes',
] as const

const EMPTY = {
  fullName: '',
  email: '',
  phone: '',
  background: '',
  projectTitle: '',
  format: '',
  description: '',
  charitablePurpose: '',
  audience: '',
  performanceDetails: '',
  educationDetails: '',
  timeline: '',
  venue: '',
  productionPlan: '',
  risks: '',
  budget: '',
  fundraisingRole: '',
  company: '',
}

type FormValues = typeof EMPTY

const fieldClass =
  'w-full rounded-xl border border-[#3a2a18] bg-[#0d0a07] px-4 py-3 text-sm text-[#e8d9c4] placeholder:text-[#6b5030] focus:border-[#c41e3a] focus:outline-none focus:ring-2 focus:ring-[#c41e3a]/30'
const labelClass = 'block text-sm font-semibold text-[#e8d9c4] mb-1.5'
const hintClass = 'mt-1 text-xs leading-relaxed text-[#8a6a4a]'

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      {children}
      {hint ? <span className={hintClass}>{hint}</span> : null}
    </label>
  )
}

export function CreatorProjectProposalForm() {
  const [values, setValues] = useState<FormValues>(EMPTY)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  function update(key: keyof FormValues, value: string) {
    setValues((current) => ({ ...current, [key]: value }))
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError('')

    try {
      const response = await fetch('/api/creator-projects/proposal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(data.error || 'We could not send your proposal.')
      setSent(true)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We could not send your proposal.')
    } finally {
      setSubmitting(false)
    }
  }

  if (sent) {
    return (
      <div className="rounded-2xl border border-[#c41e3a]/40 bg-[#1a0e07] p-6 md:p-8" role="status">
        <p className="text-[#f5a623] text-xs font-bold uppercase tracking-widest mb-2">Proposal sent</p>
        <h3 className="text-2xl font-black text-[#e8d9c4] mb-3" style={{ fontFamily: "'DM Serif Display', Georgia, serif" }}>
          We have your proposal
        </h3>
        <p className="text-sm text-[#c8a882] leading-relaxed">
          Your project proposal was emailed to events@laalbutton.com. Every proposal is reviewed
          individually. Submission does not guarantee approval, funding, payment, or a charitable
          donation receipt.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-2xl border border-[#c41e3a]/40 bg-[#1a0e07] p-6 md:p-8 space-y-5">
      <div>
        <p className="text-[#f5a623] text-xs font-bold uppercase tracking-widest mb-2">Proposal form</p>
        <h3 className="text-2xl font-black text-[#e8d9c4] mb-2" style={{ fontFamily: "'DM Serif Display', Georgia, serif" }}>
          Submit a project proposal
        </h3>
        <p className="text-sm text-[#c8a882] leading-relaxed">
          This form emails your proposal to events@laalbutton.com. Include as much of the list above
          as you can.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Field label="Your name">
          <input
            required
            autoComplete="name"
            value={values.fullName}
            onChange={(event) => update('fullName', event.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label="Email">
          <input
            required
            type="email"
            autoComplete="email"
            value={values.email}
            onChange={(event) => update('email', event.target.value)}
            className={fieldClass}
          />
        </Field>
      </div>

      <Field label="Phone" hint="Optional.">
        <input
          type="tel"
          autoComplete="tel"
          value={values.phone}
          onChange={(event) => update('phone', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <Field label="Artistic background and relevant experience">
        <textarea
          required
          rows={4}
          value={values.background}
          onChange={(event) => update('background', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Field label="Project title">
          <input
            required
            value={values.projectTitle}
            onChange={(event) => update('projectTitle', event.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label="Format">
          <select
            required
            value={values.format}
            onChange={(event) => update('format', event.target.value)}
            className={fieldClass}
          >
            <option value="">Choose a project type</option>
            {FORMATS.map((format) => (
              <option key={format} value={format}>
                {format}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Project description">
        <textarea
          required
          rows={5}
          value={values.description}
          onChange={(event) => update('description', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <Field label="Charitable purpose this project is intended to advance">
        <select
          required
          value={values.charitablePurpose}
          onChange={(event) => update('charitablePurpose', event.target.value)}
          className={fieldClass}
        >
          <option value="">Choose a purpose</option>
          {PURPOSES.map((purpose) => (
            <option key={purpose} value={purpose}>
              {purpose}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Who will participate or benefit"
        hint="Include how the public can access it, and the expected audience or learner numbers."
      >
        <textarea
          required
          rows={4}
          value={values.audience}
          onChange={(event) => update('audience', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <Field
        label="For performances"
        hint="Artistic concept, proposed artists, selection process, and evidence of artistic quality. Leave blank if this is not a performance."
      >
        <textarea
          rows={4}
          value={values.performanceDetails}
          onChange={(event) => update('performanceDetails', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <Field
        label="For education"
        hint="Learning objectives, curriculum or session outline, instructor qualifications, and how learning will be assessed. Leave blank if this is not education."
      >
        <textarea
          rows={4}
          value={values.educationDetails}
          onChange={(event) => update('educationDetails', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Field label="Timeline">
          <input
            required
            value={values.timeline}
            onChange={(event) => update('timeline', event.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label="Venue" hint="Optional if you do not have one yet.">
          <input
            value={values.venue}
            onChange={(event) => update('venue', event.target.value)}
            className={fieldClass}
          />
        </Field>
      </div>

      <Field label="Production plan" hint="Optional.">
        <textarea
          rows={3}
          value={values.productionPlan}
          onChange={(event) => update('productionPlan', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <Field label="Risks, accessibility and safety" hint="Optional.">
        <textarea
          rows={3}
          value={values.risks}
          onChange={(event) => update('risks', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <Field
        label="Budget"
        hint="Itemized budget, proposed artist or creator fees, administration costs, and fundraising target."
      >
        <textarea
          required
          rows={5}
          value={values.budget}
          onChange={(event) => update('budget', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <Field
        label="Your role in fundraising"
        hint="The networks or community you may reach. Optional."
      >
        <textarea
          rows={3}
          value={values.fundraisingRole}
          onChange={(event) => update('fundraisingRole', event.target.value)}
          className={fieldClass}
        />
      </Field>

      <div hidden aria-hidden="true">
        <label>
          Company
          <input
            tabIndex={-1}
            autoComplete="off"
            value={values.company}
            onChange={(event) => update('company', event.target.value)}
          />
        </label>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
          {error}
        </p>
      ) : null}

      <div>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-[#c41e3a] text-white font-bold text-sm hover:bg-[#a01830] transition-colors disabled:cursor-not-allowed disabled:bg-[#6b3038]"
        >
          {submitting ? 'Sending…' : 'Submit a project proposal'}
        </button>
        <p className="mt-3 text-xs leading-relaxed text-[#8a6a4a]">
          Submission does not guarantee approval, funding, payment, or a charitable donation receipt.
        </p>
      </div>
    </form>
  )
}
