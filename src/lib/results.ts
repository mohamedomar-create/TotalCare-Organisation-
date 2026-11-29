// Results of the department survey (answers v2).
import { SURVEY_DEPARTMENTS, deptByKey, type SurveyAnswers } from './survey'
import { normalize } from './quality'
import { answerGroup, getMerges, nameResolver } from './unify'
import type { Submission } from './types'

export const isV2 = (s: Submission) => Boolean((s.answers as SurveyAnswers | undefined)?.v === 2)
const ans = (s: Submission) => (s.answers ?? {}) as SurveyAnswers

export interface Comment {
  text: string
  /** the respondent's own department, for context (never a name) */
  fromDept: string
  self: boolean
  submission: string
}

export interface DeptResult {
  key: string
  name: string
  ar: string
  emoji: string
  color: string
  /** average from other departments (self-ratings excluded) */
  average: number | null
  n: number
  selfAverage: number | null
  selfN: number
  /** % of 9–10 minus % of 1–6, like an NPS for the department */
  nps: number | null
  distribution: number[] // index 0 = score 1
  skips: number
  strengths: Comment[]
  weaknesses: Comment[]
  ideas: Comment[]
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null)

function fromLabel(s: Submission) {
  const k = ans(s).my_dept
  return deptByKey(k ?? '')?.name ?? (k === 'management' ? 'Management' : k ? 'Other' : 'Not given')
}

export function departmentResults(subs: Submission[]): DeptResult[] {
  return SURVEY_DEPARTMENTS.map((d) => {
    const others: number[] = []
    const self: number[] = []
    const distribution = Array(10).fill(0) as number[]
    let skips = 0
    const strengths: Comment[] = []
    const weaknesses: Comment[] = []
    const ideas: Comment[] = []
    for (const s of subs) {
      const a = ans(s)
      const r = a.depts?.[d.key]
      if (!r) continue
      if (r.skip) {
        skips++
        continue
      }
      const isSelf = a.my_dept === d.key
      if (typeof r.score === 'number') {
        ;(isSelf ? self : others).push(r.score)
        if (!isSelf) distribution[r.score - 1]++
      }
      const c = (text?: string) => (text?.trim() ? { text: text.trim(), fromDept: s.anonymous ? 'anonymous colleague' : fromLabel(s), self: isSelf, submission: s.id } : null)
      const st = c(r.strengths)
      const wk = c(r.weaknesses)
      const id = c(r.ideas)
      if (st) strengths.push(st)
      if (wk) weaknesses.push(wk)
      if (id) ideas.push(id)
    }
    const promoters = others.filter((v) => v >= 9).length
    const detractors = others.filter((v) => v <= 6).length
    return {
      ...d,
      average: avg(others),
      n: others.length,
      // A team's rating of itself is only shown when 3+ of its members answered, or one person's score shows.
      selfAverage: self.length >= MIN_GROUP ? avg(self) : null,
      selfN: self.length,
      nps: others.length ? Math.round(((promoters - detractors) / others.length) * 100) : null,
      distribution,
      skips,
      strengths,
      weaknesses,
      ideas,
    }
  })
}

export interface Ranked {
  key: string
  label: string
  /** 3 points for a 1st place, 2 for 2nd, 1 for 3rd */
  points: number
  firsts: number
  votes: number
}

/** Ranks names or department keys from top-3 lists. Spelling variants of the same name are merged. */
export function rankNominations(lists: string[][], labelFor: (raw: string) => string = (x) => x, keyFor: (raw: string) => string = normalize): Ranked[] {
  const map = new Map<string, Ranked & { spellings: Map<string, number> }>()
  for (const list of lists) {
    list.forEach((raw, i) => {
      if (!raw?.trim() || i > 2) return
      const key = keyFor(raw)
      if (!key) return
      const r = map.get(key) ?? { key, label: '', points: 0, firsts: 0, votes: 0, spellings: new Map() }
      r.points += 3 - i
      r.votes++
      if (i === 0) r.firsts++
      r.spellings.set(raw.trim(), (r.spellings.get(raw.trim()) ?? 0) + 1)
      map.set(key, r)
    })
  }
  return [...map.values()]
    .map(({ spellings, ...r }) => ({ ...r, label: labelFor(nameLabel(r.key) ?? [...spellings].sort((a, b) => b[1] - a[1])[0][0]) }))
    .sort((a, b) => b.points - a.points || b.firsts - a.firsts || a.label.localeCompare(b.label))
}

/** The name the super admin gave a group of spellings, if any. */
function nameLabel(key: string) {
  if (!key.startsWith('m:')) return undefined
  return Object.values(getMerges().names ?? {}).find((label) => `m:${normalize(label)}` === key)
}

/** Names are grouped across spellings and scripts ("Amr Hakem" = "عمرو حاكم"); see unify.ts. */
export function nominations(subs: Submission[]) {
  const lists = (field: 'best_managers' | 'best_employees') => subs.map((s) => (ans(s)[field] ?? []).map((n) => n.name))
  const ranked = (field: 'best_managers' | 'best_employees') => { const l = lists(field); return rankNominations(l, undefined, nameResolver(l.flat())) }
  return {
    managers: ranked('best_managers'),
    departments: rankNominations(subs.map((s) => ans(s).best_departments ?? []), (k) => deptByKey(k)?.name ?? k),
    employees: ranked('best_employees'),
  }
}

/** Reasons people gave for a nominee (to explain the award). */
export function reasonsFor(subs: Submission[], field: 'best_managers' | 'best_employees', key: string) {
  const resolve = nameResolver(subs.flatMap((s) => (ans(s)[field] ?? []).map((n) => n.name)))
  return subs.flatMap((s) => (ans(s)[field] ?? []).filter((n) => resolve(n.name) === key && n.reason?.trim()).map((n) => n.reason!.trim()))
}

export interface Grouped {
  text: string
  count: number
}

/** Groups short answers with the same meaning (spelling, English/Arabic, merges); most frequent first. */
export function groupAnswers(lists: string[][]): Grouped[] {
  const map = new Map<string, { text: string; label?: string; count: number; spellings: Map<string, number> }>()
  for (const list of lists) {
    for (const raw of list) {
      const t = raw?.trim()
      if (!t) continue
      const { key, label } = answerGroup(t)
      if (!key) continue
      const g = map.get(key) ?? { text: t, label, count: 0, spellings: new Map() }
      g.count++
      g.spellings.set(t, (g.spellings.get(t) ?? 0) + 1)
      map.set(key, g)
    }
  }
  return [...map.values()]
    .map((g) => ({ text: g.label ?? [...g.spellings].sort((a, b) => b[1] - a[1])[0][0], count: g.count }))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
}

export function companyResults(subs: Submission[]) {
  return {
    problems: groupAnswers(subs.map((s) => ans(s).company_problems ?? [])),
    strengths: groupAnswers(subs.map((s) => ans(s).company_strengths ?? [])),
  }
}

export interface IdeaRow {
  text: string
  source: string // "Company" or a department name
  fromDept: string
  submission: string
  anonymous: boolean
  rewardCode?: string
}

export function allIdeas(subs: Submission[]): IdeaRow[] {
  const out: IdeaRow[] = []
  for (const s of subs) {
    const a = ans(s)
    for (const t of a.company_ideas ?? []) if (t?.trim()) out.push({ text: t.trim(), source: 'Company', fromDept: s.anonymous ? 'anonymous colleague' : fromLabel(s), submission: s.id, anonymous: Boolean(s.anonymous), rewardCode: a.reward_code })
    for (const [k, r] of Object.entries(a.depts ?? {})) if (r.ideas?.trim()) out.push({ text: r.ideas.trim(), source: deptByKey(k)?.name ?? k, fromDept: s.anonymous ? 'anonymous colleague' : fromLabel(s), submission: s.id, anonymous: Boolean(s.anonymous), rewardCode: a.reward_code })
  }
  return out
}

/* ===================== Dashboard analytics ===================== */

/** Groups smaller than this are never shown on their own, so nobody can be singled out. */
export const MIN_GROUP = 3

export interface Segment {
  dept?: string
  mode?: 'named' | 'anonymous'
}

export function applySegment(subs: Submission[], seg: Segment) {
  return subs.filter((s) => {
    const a = ans(s)
    if (seg.dept && a.my_dept !== seg.dept) return false
    if (seg.mode === 'anonymous' && !s.anonymous) return false
    if (seg.mode === 'named' && s.anonymous) return false
    return true
  })
}

/** All scores people gave to departments other than their own. */
function otherScores(subs: Submission[]) {
  return subs.flatMap((s) => {
    const a = ans(s)
    return Object.entries(a.depts ?? {}).filter(([k, r]) => !r.skip && typeof r.score === 'number' && k !== a.my_dept).map(([, r]) => r.score!)
  })
}

/** Company score: average of all department scores (out of 10) and the same on a 0–100 index. */
export function companyScore(subs: Submission[]) {
  const xs = otherScores(subs)
  const average = avg(xs)
  return { average, index: average === null ? null : Math.round(((average - 1) / 9) * 100), n: xs.length }
}

export interface MatrixCell {
  average: number | null
  n: number
  self: boolean
  hidden: boolean
}

/** Who rates whom: rows are the respondents' departments, columns the rated departments. */
export function crossMatrix(subs: Submission[]) {
  const rows = SURVEY_DEPARTMENTS.map((from) => {
    const group = subs.filter((s) => ans(s).my_dept === from.key)
    const cells: MatrixCell[] = SURVEY_DEPARTMENTS.map((to) => {
      const xs = group.map((s) => ans(s).depts?.[to.key]).filter((r) => r && !r.skip && typeof r.score === 'number').map((r) => r!.score!)
      return { average: avg(xs), n: xs.length, self: from.key === to.key, hidden: xs.length > 0 && xs.length < MIN_GROUP }
    })
    return { from, n: group.length, cells }
  })
  return rows.filter((r) => r.n > 0)
}

/** Simple keyword themes in English and Egyptian Arabic, to sort free-text praise and complaints. */
export const THEMES: { key: string; label: string; ar: string; words: RegExp }[] = [
  { key: 'speed', label: 'Speed & delays', ar: 'السرعة والتأخير', words: /slow|late|delay|wait|fast|quick|speed|time|بطء|بطيء|تأخير|متأخر|اتأخر|تاخير|سريع|بسرعة|سرعة|وقت|مستني|انتظار/i },
  { key: 'communication', label: 'Communication & follow-up', ar: 'التواصل والمتابعة', words: /communicat|repl|respond|answer|phone|call|follow|inform|update|تواصل|رد|بيرد|ردود|تليفون|متابعة|بيتابع|معلومة|بلغ|يبلغ/i },
  { key: 'approvals', label: 'Approvals & paperwork', ar: 'الموافقات والورق', words: /approv|sign|paper|document|bureau|routine|موافق|توقيع|توقيعات|ورق|مستند|روتين|امضا|إمضاء/i },
  { key: 'payments', label: 'Payments & money', ar: 'المدفوعات والفلوس', words: /pay|collect|cash|invoice|money|price|salar|دفع|تحصيل|فلوس|فاتور|سعر|اسعار|أسعار|مرتب|مستحقات/i },
  { key: 'stock', label: 'Stock & spare parts', ar: 'المخزون وقطع الغيار', words: /stock|spare|part|warehouse|inventor|deliver|shipment|مخزون|مخزن|قطع|غيار|توريد|شحن|توصيل|بضاعة/i },
  { key: 'systems', label: 'Systems & Odoo', ar: 'الأنظمة وأودو', words: /odoo|system|whatsapp|excel|software|data|سيستم|نظام|اودو|أودو|واتس|اكسل|إكسل|بيانات/i },
  { key: 'people', label: 'Staffing & workload', ar: 'عدد الأفراد وضغط الشغل', words: /staff|people|team size|workload|pressure|overload|عدد|ناس|افراد|أفراد|ضغط|شغل كتير/i },
  { key: 'skills', label: 'Skills & training', ar: 'المهارات والتدريب', words: /skill|train|experien|knowledge|profession|expert|تدريب|خبرة|خبره|مهارة|فاهم|محترف|كفاءة/i },
  { key: 'attitude', label: 'Attitude & cooperation', ar: 'التعامل والتعاون', words: /attitude|respect|polite|friendly|help|cooperat|rude|support|team ?work|تعامل|احترام|محترم|ذوق|بيساعد|مساعدة|تعاون|متعاون|دعم/i },
  { key: 'quality', label: 'Quality & accuracy', ar: 'الجودة والدقة', words: /quality|accura|mistake|error|careful|clean|جودة|جوده|دقة|دقيق|غلط|اخطاء|أخطاء|متقن/i },
  { key: 'customers', label: 'Customers & hospitals', ar: 'العملاء والمستشفيات', words: /customer|client|hospital|doctor|patient|عميل|عملاء|مستشفى|مستشفيات|دكتور|دكاترة|مريض|مرضى/i },
  { key: 'planning', label: 'Planning & organisation', ar: 'التخطيط والتنظيم', words: /plan|organi|process|chaos|random|clear|تخطيط|تنظيم|منظم|عشوائ|خطة|واضح|إجراءات|اجراءات/i },
]

export function themesOf(text: string) {
  return THEMES.filter((t) => t.words.test(text)).map((t) => t.key)
}

export interface ThemeRow {
  key: string
  label: string
  ar: string
  count: number
  byDept: Record<string, number>
  examples: (Comment & { dept: string })[]
}

/** Counts praise or complaints per theme (and per department). */
export function themeCounts(depts: DeptResult[], kind: 'strengths' | 'weaknesses'): ThemeRow[] {
  const rows = THEMES.map((t) => ({ key: t.key, label: t.label, ar: t.ar, count: 0, byDept: {} as Record<string, number>, examples: [] as ThemeRow['examples'] }))
  for (const d of depts) {
    for (const c of d[kind]) {
      for (const key of themesOf(c.text)) {
        const r = rows.find((x) => x.key === key)!
        r.count++
        r.byDept[d.key] = (r.byDept[d.key] ?? 0) + 1
        if (r.examples.length < 4 && !r.examples.some((e) => normalize(e.text) === normalize(c.text) && e.dept === d.key)) r.examples.push({ ...c, dept: d.key })
      }
    }
  }
  return rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count)
}

export interface Highlight {
  label: string
  ar: string
  value: string
  detail: string
  tone: 'good' | 'bad'
}

/** The headline "best and worst" facts for the overview. */
export function highlights(subs: Submission[]): Highlight[] {
  const depts = departmentResults(subs).filter((d) => d.average !== null && d.n >= MIN_GROUP)
  const ranked = [...depts].sort((a, b) => b.average! - a.average!)
  const praise = themeCounts(departmentResults(subs), 'strengths')
  const complaints = themeCounts(departmentResults(subs), 'weaknesses')
  const c = companyResults(subs)
  const n = nominations(subs)
  const out: Highlight[] = []
  if (ranked[0]) out.push({ label: 'Best-rated department', ar: 'أعلى إدارة تقييماً', value: ranked[0].name, detail: `${ranked[0].average}/10 from ${ranked[0].n} colleagues`, tone: 'good' })
  if (ranked.length > 1) { const w = ranked[ranked.length - 1]; out.push({ label: 'Lowest-rated department', ar: 'أقل إدارة تقييماً', value: w.name, detail: `${w.average}/10 from ${w.n} colleagues`, tone: 'bad' }) }
  if (praise[0]) out.push({ label: 'Most praised', ar: 'أكتر حاجة اتشكر فيها', value: praise[0].label, detail: `${praise[0].count} mentions`, tone: 'good' })
  if (complaints[0]) out.push({ label: 'Biggest complaint', ar: 'أكبر شكوى', value: complaints[0].label, detail: `${complaints[0].count} mentions`, tone: 'bad' })
  if (c.strengths[0]) out.push({ label: 'Top company strength', ar: 'أهم ميزة للشركة', value: c.strengths[0].text, detail: `named by ${c.strengths[0].count}`, tone: 'good' })
  if (c.problems[0]) out.push({ label: 'Top company problem', ar: 'أكبر مشكلة', value: c.problems[0].text, detail: `named by ${c.problems[0].count}`, tone: 'bad' })
  if (n.managers[0]) out.push({ label: 'Most nominated manager', ar: 'أحسن مدير', value: n.managers[0].label, detail: `${n.managers[0].points} pts · ${n.managers[0].votes} votes`, tone: 'good' })
  if (n.employees[0]) out.push({ label: 'Most nominated employee', ar: 'أحسن موظف', value: n.employees[0].label, detail: `${n.employees[0].points} pts · ${n.employees[0].votes} votes`, tone: 'good' })
  return out
}

export interface Audit {
  total: number
  quality: { high: number; medium: number; low: number; unknown: number }
  flags: { straightLined: number; rushed: number; checksRaised: number; extreme: number }
  medianMinutes: number | null
  completeness: { label: string; pct: number }[]
  selfBias: { key: string; name: string; self: number; others: number; gap: number }[]
  ownDeptVotes: number // % of "best department" first places that went to the voter's own department
  skips: { key: string; name: string; skips: number; pct: number }[]
  flagged: { id: string; reasons: string[]; score: number | null }[]
  perDay: { day: string; count: number }[]
}

export function audit(subs: Submission[]): Audit {
  const total = subs.length
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0)
  const quality = { high: 0, medium: 0, low: 0, unknown: 0 }
  const flags = { straightLined: 0, rushed: 0, checksRaised: 0, extreme: 0 }
  const minutes: number[] = []
  const flagged: Audit['flagged'] = []
  let firstOwn = 0
  let firsts = 0
  const perDay = new Map<string, number>()
  for (const s of subs) {
    const a = ans(s)
    const q = s.quality ?? {}
    quality[(q.level as 'high' | 'medium' | 'low') ?? 'unknown']++
    if (q.straight_lined) flags.straightLined++
    if (q.rushed) flags.rushed++
    if (q.contradictions) flags.checksRaised++
    if (typeof q.minutes === 'number') minutes.push(q.minutes)
    const scores = Object.values(a.depts ?? {}).filter((r) => !r.skip && typeof r.score === 'number').map((r) => r.score!)
    const extreme = scores.length >= 5 && (scores.every((v) => v <= 2) || scores.every((v) => v >= 10))
    if (extreme) flags.extreme++
    const reasons = [
      q.level === 'low' ? 'low answer quality' : '',
      q.straight_lined ? 'same score for every department' : '',
      q.rushed ? `answered in ${q.minutes} min` : '',
      extreme ? 'all scores at the extreme' : '',
    ].filter(Boolean)
    if (reasons.length) flagged.push({ id: s.id, reasons, score: q.score ?? null })
    if (a.best_departments?.[0]) {
      firsts++
      if (a.best_departments[0] === a.my_dept) firstOwn++
    }
    const day = (s.submitted_at ?? s.updated_at ?? '').slice(0, 10)
    if (day) perDay.set(day, (perDay.get(day) ?? 0) + 1)
  }
  const has = (fn: (a: SurveyAnswers) => boolean) => pct(subs.filter((s) => fn(ans(s))).length)
  const completeness = [
    { label: 'Rated at least one department', pct: has((a) => Object.values(a.depts ?? {}).some((r) => typeof r.score === 'number')) },
    { label: 'Covered all 8 departments (rated or skipped)', pct: has((a) => SURVEY_DEPARTMENTS.every((d) => a.depts?.[d.key]?.skip || typeof a.depts?.[d.key]?.score === 'number')) },
    { label: 'Wrote at least one weakness', pct: has((a) => Object.values(a.depts ?? {}).some((r) => r.weaknesses?.trim())) },
    { label: 'Named a best manager', pct: has((a) => Boolean(a.best_managers?.some((n) => n.name?.trim()))) },
    { label: 'Named a best employee', pct: has((a) => Boolean(a.best_employees?.some((n) => n.name?.trim()))) },
    { label: 'Named a company problem', pct: has((a) => Boolean(a.company_problems?.some((t) => t?.trim()))) },
    { label: 'Shared at least one idea', pct: has((a) => Boolean(a.company_ideas?.some((t) => t?.trim()))) },
  ]
  const depts = departmentResults(subs)
  const selfBias = depts
    .filter((d) => d.selfAverage !== null && d.average !== null)
    .map((d) => ({ key: d.key, name: d.name, self: d.selfAverage!, others: d.average!, gap: Math.round((d.selfAverage! - d.average!) * 10) / 10 }))
    .sort((a, b) => b.gap - a.gap)
  const skips = depts.map((d) => ({ key: d.key, name: d.name, skips: d.skips, pct: pct(d.skips) })).sort((a, b) => b.skips - a.skips)
  const sorted = [...minutes].sort((a, b) => a - b)
  return {
    total,
    quality,
    flags,
    medianMinutes: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
    completeness,
    selfBias,
    ownDeptVotes: firsts ? Math.round((firstOwn / firsts) * 100) : 0,
    skips,
    flagged: flagged.sort((a, b) => (a.score ?? 100) - (b.score ?? 100)),
    perDay: [...perDay].sort((a, b) => a[0].localeCompare(b[0])).map(([day, count]) => ({ day, count })),
  }
}

/**
 * The points people mention most: answers made of several drop-down picks ("Fast response, Helpful")
 * are split, spelling and case are ignored, and the top items come with how many people said them.
 */
export function topMentions(comments: { text: string }[], limit = 3) {
  const counts = new Map<string, { text: string; count: number }>()
  for (const c of comments) {
    const seen = new Set<string>()
    for (const part of (c.text ?? '').split(/[,،؛;\n]+/)) {
      const text = part.trim()
      const { key, label } = answerGroup(text)
      if (!key || seen.has(key)) continue
      seen.add(key)
      const row = counts.get(key) ?? { text: label ?? text, count: 0 }
      row.count++
      counts.set(key, row)
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text)).slice(0, limit)
}

// ---------------------------------------------------------------------------------------------
// The results summary (Results page and PowerPoint): the same counting as the full dashboard,
// with names and answers unified, and the presentation thresholds applied.
// ---------------------------------------------------------------------------------------------
export interface SummaryCount { text: string; count: number }
export interface SummaryNominee { name?: string; key?: string; points: number; votes: number; firsts: number }
export interface SummaryDept { key: string; n: number; avg: number | null; high: number | null; low: number | null; strengths: SummaryCount[]; weaknesses: SummaryCount[] }
export interface ResultsSummary {
  allowed: boolean
  responses: number
  people: number
  company: { avg: number | null; n: number; high: number; low: number }
  departments: SummaryDept[]
  problems: SummaryCount[]
  strengths: SummaryCount[]
  best_departments: SummaryNominee[]
  best_managers: SummaryNominee[]
  best_employees: SummaryNominee[]
  ideas: number
}

/** A department's score needs 3+ ratings from other departments; a written answer or a name needs 2+ people. */
export function resultsSummary(subs: Submission[], people: number, ideas: number): ResultsSummary {
  const v2 = subs.filter(isV2)
  const scores = otherScores(v2)
  const atLeast2 = <T extends { count: number }>(xs: T[]) => xs.filter((x) => x.count >= 2)
  const noms = nominations(v2)
  const pick = (xs: Ranked[], dept = false) => xs.filter((x) => x.votes >= 2).slice(0, 3)
    .map((x) => ({ ...(dept ? { key: x.key } : { name: x.label }), points: x.points, votes: x.votes, firsts: x.firsts }))
  const company = companyResults(v2)
  return {
    allowed: true,
    responses: v2.length,
    people,
    company: { avg: avg(scores), n: scores.length, high: scores.filter((x) => x >= 9).length, low: scores.filter((x) => x <= 4).length },
    departments: departmentResults(v2).filter((d) => d.n > 0).map((d) => {
      const okN = d.n >= MIN_GROUP
      const scoresFor = v2.flatMap((s) => { const a = ans(s); const r = a.depts?.[d.key]; return r && !r.skip && typeof r.score === 'number' && a.my_dept !== d.key ? [r.score] : [] })
      return {
        key: d.key, n: d.n,
        avg: okN ? d.average : null,
        high: okN ? scoresFor.filter((x) => x >= 9).length : null,
        low: okN ? scoresFor.filter((x) => x <= 4).length : null,
        strengths: okN ? atLeast2(topMentions(d.strengths.filter((c) => !c.self), 3)) : [],
        weaknesses: okN ? atLeast2(topMentions(d.weaknesses.filter((c) => !c.self), 3)) : [],
      }
    }),
    problems: atLeast2(company.problems).slice(0, 6),
    strengths: atLeast2(company.strengths).slice(0, 6),
    best_departments: pick(noms.departments, true),
    best_managers: pick(noms.managers),
    best_employees: pick(noms.employees),
    ideas,
  }
}
