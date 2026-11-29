import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Combine, Crown, MessageSquareText, RotateCcw, Save, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { normalize } from '../lib/quality'
import { companyResults, isV2, nominations } from '../lib/results'
import { applySurveyContent, currentContent } from '../lib/surveyContent'
import type { SurveyAnswers } from '../lib/survey'
import type { Submission } from '../lib/types'
import { groupVariants, withMerges, type Merges, type VariantGroup } from '../lib/unify'

type Kind = 'names' | 'answers'
const ONLY = '__own__'

/**
 * The super admin checks how names and answers were unified, and corrects it.
 * Results everywhere (results page, full dashboard, PowerPoint) use these decisions.
 */
export default function AdminUnify() {
  const [subs, setSubs] = useState<Submission[] | null>(null)
  const [kind, setKind] = useState<Kind>('names')
  const [local, setLocal] = useState<Merges>(() => structuredClone(currentContent().merges ?? { names: {}, answers: {} }))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    void supabase.from('submissions').select('*').eq('status', 'submitted').then(({ data, error }) => {
      if (error) setNotice({ ok: false, text: error.message })
      setSubs(((data ?? []) as Submission[]).filter(isV2))
    })
  }, [])

  // Every name, and every short answer (drop-down picks are split), as people wrote them.
  const raws = useMemo(() => {
    const a = (s: Submission) => (s.answers ?? {}) as SurveyAnswers
    const split = (t?: string) => (t ?? '').split(/[,،؛;\n]+/).map((x) => x.trim()).filter(Boolean)
    return {
      names: (subs ?? []).flatMap((s) => [...(a(s).best_managers ?? []), ...(a(s).best_employees ?? [])].map((n) => n.name).filter(Boolean)),
      answers: (subs ?? []).flatMap((s) => [
        ...(a(s).company_problems ?? []), ...(a(s).company_strengths ?? []),
        ...Object.values(a(s).depts ?? {}).flatMap((r) => [...split(r.strengths), ...split(r.weaknesses), ...split(r.ideas)]),
      ]),
    }
  }, [subs])

  const groups = useMemo(() => withMerges(local, () => groupVariants(raws[kind], kind)), [local, raws, kind])
  const preview = useMemo(() => withMerges(local, () => ({ n: nominations(subs ?? []), c: companyResults(subs ?? []) })), [local, subs])

  // Decisions are stored per spelling: "this spelling belongs to the group called …".
  function update(fn: (m: Record<string, string>) => void) {
    setLocal((prev) => {
      const next = structuredClone(prev)
      next[kind] = { ...(next[kind] ?? {}) }
      fn(next[kind]!)
      return next
    })
    setDirty(true)
  }
  const pin = (m: Record<string, string>, g: VariantGroup, label: string) => { for (const v of g.variants) m[v.norm] = label }
  const moveVariant = (g: VariantGroup, v: VariantGroup['variants'][number], target: string) => update((m) => {
    if (target === ONLY) {
      // The rest stay together; if they were named after this spelling, name them after the next one.
      const rest = g.variants.filter((x) => x.norm !== v.norm)
      const restLabel = normalize(g.label) === v.norm ? rest[0].text : g.label
      for (const x of rest) m[x.norm] = restLabel
      m[v.norm] = v.text
      return
    }
    const to = groups.find((x) => x.key === target)
    if (!to) return
    pin(m, to, to.label)
    m[v.norm] = to.label
  })
  const mergeGroup = (g: VariantGroup, target: string) => update((m) => {
    const to = groups.find((x) => x.key === target)
    if (!to) return
    pin(m, to, to.label)
    pin(m, g, to.label)
  })
  const renameGroup = (g: VariantGroup, label: string) => { if (label.trim().length >= 2) update((m) => pin(m, g, label.trim())) }

  async function save() {
    setBusy(true)
    const clean = (m?: Record<string, string>) => Object.fromEntries(Object.entries(m ?? {}).filter(([k, v]) => k && v))
    const content = { ...currentContent(), merges: { names: clean(local.names), answers: clean(local.answers) } }
    const { error } = await supabase.from('survey_content').update({ content }).eq('id', 1)
    setBusy(false)
    if (error) return setNotice({ ok: false, text: error.message })
    applySurveyContent(content)
    setDirty(false)
    setNotice({ ok: true, text: 'Saved. The results page, the full dashboard and the PowerPoint now count these as the same.' })
  }

  if (!subs) return <div className="page"><p className="muted">Loading the answers…</p></div>
  const joined = groups.filter((g) => g.variants.length > 1)
  const shown = showAll ? groups : joined
  const others = (g: VariantGroup) => groups.filter((x) => x.key !== g.key)

  return (
    <div className="page wide unify-page">
      <div className="row between wrap">
        <div>
          <h1><Combine size={24} /> Same names & answers <span className="ar-title" lang="ar">توحيد الأسماء والإجابات</span></h1>
          <p className="muted">People write the same thing differently — “Amr Hakem”, “Amr Hakeem”, “عمرو حاكم”; “Sales”, “المبيعات”. They are matched automatically and counted together. Check the groups below and correct any mistake: two different people can sound alike.</p>
        </div>
        <div className="row">
          <button type="button" className="secondary" disabled={busy} onClick={() => { setLocal({ names: {}, answers: {} }); setDirty(true) }}><RotateCcw size={15} /> Automatic only</button>
          <button type="button" disabled={busy || !dirty} onClick={() => void save()}><Save size={15} /> {busy ? 'Saving…' : dirty ? 'Save' : 'Saved'}</button>
        </div>
      </div>
      {notice && <p className={notice.ok ? 'notice' : 'error'} onClick={() => setNotice(null)}>{notice.text}</p>}

      <div className="dash-tabs">
        <button type="button" className={kind === 'names' ? 'on' : ''} onClick={() => setKind('names')}><Users size={15} /> Names (best manager / employee)</button>
        <button type="button" className={kind === 'answers' ? 'on' : ''} onClick={() => setKind('answers')}><MessageSquareText size={15} /> Answers</button>
      </div>

      <div className="unify-layout">
        <section>
          <p className="muted small">{joined.length} group{joined.length === 1 ? '' : 's'} join different spellings · {groups.length} groups in all.{' '}
            <button type="button" className="link small" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show joined groups only' : 'Show every group'}</button></p>
          {shown.length === 0 && <p className="card muted">Nothing written differently yet — every {kind === 'names' ? 'name' : 'answer'} was written the same way.</p>}
          {shown.map((g) => (
            <div key={g.key} className={`card unify-group ${g.check ? 'check' : ''}`}>
              <div className="row between wrap">
                <label className="unify-label">Counted as
                  <input dir="auto" defaultValue={g.label} key={g.label} onBlur={(e) => e.target.value.trim() !== g.label && renameGroup(g, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
                </label>
                <span className="unify-count">{g.count} {g.count === 1 ? 'time' : 'times'}</span>
              </div>
              {g.check && <p className="small unify-hint"><AlertTriangle size={13} /> Joined automatically — check these are really the same {kind === 'names' ? 'person' : 'answer'}.</p>}
              <ul className="unify-variants">
                {g.variants.map((v) => (
                  <li key={v.norm}>
                    <span dir="auto" className="grow">“{v.text}” <span className="muted small">× {v.count}</span></span>
                    {g.variants.length > 1 || others(g).length > 0 ? (
                      <select value="" aria-label={`Move “${v.text}”`} onChange={(e) => e.target.value && moveVariant(g, v, e.target.value)}>
                        <option value="">Move to…</option>
                        {g.variants.length > 1 && <option value={ONLY}>Keep on its own (a different {kind === 'names' ? 'person' : 'answer'})</option>}
                        {others(g).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                      </select>
                    ) : null}
                  </li>
                ))}
              </ul>
              {others(g).length > 0 && (
                <select className="unify-merge" value="" aria-label={`Merge “${g.label}” with another group`} onChange={(e) => e.target.value && mergeGroup(g, e.target.value)}>
                  <option value="">Same as another group? Merge with…</option>
                  {others(g).map((o) => <option key={o.key} value={o.key}>{o.label} ({o.count})</option>)}
                </select>
              )}
            </div>
          ))}
        </section>

        <aside className="card unify-preview">
          <h2><Crown size={17} /> Results with these groups</h2>
          {kind === 'names' ? (
            ([['Best manager', preview.n.managers], ['Best employee', preview.n.employees]] as const).map(([title, list]) => (
              <div key={title}>
                <p className="field-label">{title}</p>
                <ol className="unify-rank">{list.slice(0, 5).map((r) => <li key={r.key}><span dir="auto" className="grow">{r.label}</span><b>{r.points} pts</b><span className="muted small">{r.votes} votes</span></li>)}</ol>
                {list.length === 0 && <p className="muted small">No names yet.</p>}
              </div>
            ))
          ) : (
            ([['Biggest problems', preview.c.problems], ['Company strengths', preview.c.strengths]] as const).map(([title, list]) => (
              <div key={title}>
                <p className="field-label">{title}</p>
                <ol className="unify-rank">{list.slice(0, 5).map((r) => <li key={normalize(r.text)}><span dir="auto" className="grow">{r.text}</span><b>{r.count}</b></li>)}</ol>
                {list.length === 0 && <p className="muted small">No answers yet.</p>}
              </div>
            ))
          )}
          <p className="muted small">Updates as you change the groups. Press Save to use it everywhere.</p>
        </aside>
      </div>
    </div>
  )
}
