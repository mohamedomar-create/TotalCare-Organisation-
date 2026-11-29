// Unifying answers that mean the same thing, so results count them together.
//
//   Names    "amr hakem", "Amr Hakeem", "عمرو حاكم" → one person. Spelling, titles, Arabic letter
//            variants, English/Arabic script and doubled letters are ignored (a sound-alike key).
//   Answers  "sales", "Sales", "مبيعات", "المبيعات", "قسم المبيعات" → Sales; an Arabic answer equal to a
//            ready choice's Arabic → that choice. Spelling, case and the Arabic "ال" are ignored.
//
// Automatic matching can join two different people who sound alike (Omar / Amr), so the super admin
// reviews the groups and can move any spelling to another group or keep it apart. Those decisions are
// stored with the survey wording (survey_content.content.merges) and win over automatic matching.
import { normalize } from './quality'
import { ARABIC, MY_DEPARTMENT_EXTRA, SURVEY_DEPARTMENTS } from './survey'

export interface Merges {
  /** normalised spelling → the group's name (chosen by the super admin) */
  names?: Record<string, string>
  answers?: Record<string, string>
}

let merges: Merges = {}
export const setMerges = (m: Merges | null | undefined) => { merges = { names: { ...(m?.names ?? {}) }, answers: { ...(m?.answers ?? {}) } } }
export const getMerges = () => merges

// ---------------------------------------------------------------------------------------------
// Names: a sound-alike key that works across English and Arabic spellings.
// ---------------------------------------------------------------------------------------------
const AR_TO_SOUND: Record<string, string> = {
  ب: 'b', پ: 'b', ف: 'f', ڤ: 'f', ت: 't', ط: 't', ث: 't', د: 'd', ذ: 'd', ض: 'd', ظ: 's',
  س: 's', ص: 's', ز: 's', ش: 's', ك: 'k', ق: 'k', خ: 'k', ج: 'g', غ: 'g', ح: 'h', ه: 'h',
  م: 'm', ن: 'n', ل: 'l', ر: 'r',
}
const LATIN_TO_SOUND: Record<string, string> = {
  b: 'b', p: 'b', f: 'f', v: 'f', t: 't', d: 'd', s: 's', z: 's', x: 's', c: 'k', k: 'k', q: 'k',
  g: 'g', j: 'g', h: 'h', m: 'm', n: 'n', l: 'l', r: 'r',
}
/** Titles people put before names (compared after normalising), in English and Arabic. */
const TITLES = new Set([
  'dr', 'doctor', 'mr', 'mrs', 'ms', 'miss', 'mister', 'madam', 'eng', 'engineer', 'prof', 'professor', 'capt', 'captain', 'sir',
  'م', 'د', 'ا', 'دكتور', 'دكتوره', 'الدكتور', 'الدكتوره', 'مهندس', 'مهندسه', 'المهندس', 'المهندسه', 'بشمهندس', 'باشمهندس', 'البشمهندس',
  'الباشمهندس', 'بشمهندسه', 'استاذ', 'استاذه', 'الاستاذ', 'الاستاذه', 'حاج', 'الحاج', 'حاجه', 'كابتن', 'مستر', 'ميس', 'مدام',
])
const ABD = new Set(['عبد', 'abd', 'abdel', 'abdul', 'abdal'])

/** The words of a name without titles or a note after a dash ("Mohamed Saeed - Warehouse"). */
function nameWords(name: string) {
  const beforeNote = name.split(/\s*[-–—(|/]\s*/)[0]
  const words = normalize(beforeNote || name).split(' ').filter(Boolean)
  while (words.length > 1 && TITLES.has(words[0])) words.shift()
  return words
}

/** The consonant skeleton of each word of a name: "Amr Hakeem" and "عمرو حاكم" both give ["mr", "hkm"]. */
export function soundWords(name: string) {
  const words = nameWords(name)
  const out: string[] = []
  words.forEach((w, i) => {
    const afterAbd = i > 0 && ABD.has(words[i - 1])
    // "السيد" = "Sayed", "El Sayed" = "Sayed" — but keep it in "عبد الرحمن" / "Abd El Rahman".
    if (!afterAbd && /^ال[\u0600-\u06FF]{2,}/.test(w)) w = w.slice(2)
    if (!afterAbd && (w === 'el' || w === 'al') && words.length > 1) return
    const latin = w.replace(/sh|ch/g, 's').replace(/kh/g, 'k').replace(/gh/g, 'g').replace(/th/g, 't').replace(/dh/g, 'd').replace(/ph/g, 'f')
    let k = ''
    for (const ch of latin) k += AR_TO_SOUND[ch] ?? LATIN_TO_SOUND[ch] ?? (/\p{N}/u.test(ch) ? ch : '')
    k = k.replace(/(.)\1+/g, '$1') // doubled letters: Hakeem / Hakem, Mohammed / Mohamed
    if (k.length > 2) k = k.replace(/h$/, '') // Fatma / فاطمة, Sarah / ساره
    if (k) out.push(k)
  })
  return out
}

/** "Amr Hakeem" and "عمرو حاكم" both give "mrhkm" (word breaks ignored: "محمدسعيد" = "محمد سعيد"). */
export const soundKey = (name: string) => soundWords(name).join('')

/** The group a name belongs to on its own: the super admin's choice first, else its sound-alike key. */
export function nameGroup(name: string) {
  const n = normalize(name)
  if (!n) return ''
  const manual = merges.names?.[n]
  if (manual) return `m:${normalize(manual)}`
  const k = soundKey(name)
  return k ? `s:${k}` : `t:${n}`
}

/**
 * Groups for a whole list of names. Besides spelling, a shorter name joins a longer one when exactly one
 * fits: "Karim" → "Karim Fawzy", "Soliman" → "Tamer Soliman" (a last name only when it has 3+ sounds, so "Iman"
 * doesn't join "Ahmed Amin"). If it could be several people
 * ("Ahmed" → "Ahmed Ibrahim" or "Ahmed Abdelmoneim"), it stays on its own for the super admin to decide.
 */
export function nameResolver(names: string[]) {
  const base = new Map<string, { key: string; words: string[] }>()
  for (const raw of names) {
    const t = raw?.trim()
    if (!t || base.has(t)) continue
    const key = nameGroup(t)
    if (key) base.set(t, { key, words: key.startsWith('s:') ? soundWords(t) : [] })
  }
  const groups = new Map<string, string[]>()
  for (const { key, words } of base.values()) {
    if (!key.startsWith('s:')) continue
    const cur = groups.get(key)
    if (!cur || words.length > cur.length) groups.set(key, words)
  }
  const parent = new Map([...groups.keys()].map((k) => [k, k]))
  const find = (k: string): string => (parent.get(k) === k ? k : find(parent.get(k)!))
  const isPrefix = (a: string[], b: string[]) => a.length < b.length && a.every((w, i) => w === b[i])
  const entries = [...groups.entries()]
  for (const [ka, a] of entries) {
    const fits = entries.filter(([kb, b]) => kb !== ka && (isPrefix(a, b) || (a.length === 1 && a[0].length >= 3 && b.length > 1 && b[b.length - 1] === a[0])))
    if (!fits.length) continue
    // Only when all candidates are the same person written longer and longer ("Ayman Sayed" ⊂ "Ayman Sayed Hassanein").
    const chain = fits.every(([, x]) => fits.every(([, y]) => x === y || isPrefix(x, y) || isPrefix(y, x) || x.join('') === y.join('')))
    if (!chain) continue
    for (const [kb] of fits) parent.set(find(kb), find(ka))
  }
  // The group's key is its longest name, so a saved decision stays stable.
  const longest = new Map<string, string>()
  for (const [k, w] of entries) {
    const r = find(k)
    const cur = longest.get(r)
    if (!cur || w.length > groups.get(cur)!.length) longest.set(r, k)
  }
  return (raw: string) => {
    const b = base.get(raw?.trim())
    if (!b) return nameGroup(raw)
    return b.key.startsWith('s:') ? longest.get(find(b.key)) ?? b.key : b.key
  }
}

// ---------------------------------------------------------------------------------------------
// Answers: the same meaning in English or Arabic.
// ---------------------------------------------------------------------------------------------
const FILLER = new Set(['قسم', 'اداره', 'department', 'dept', 'team', 'the', 'فريق', 'of'])

/** Comparable form of a short answer: normalised, Arabic "ال" removed, filler words dropped. */
export function answerNorm(text: string) {
  const words = normalize(text).split(' ').filter(Boolean)
    .map((w) => (/^ال[؀-ۿ]{2,}/.test(w) ? w.slice(2) : w))
    .map((w) => (/^وال[؀-ۿ]{2,}/.test(w) ? 'و' + w.slice(3) : w))
  const kept = words.filter((w) => !FILLER.has(w))
  return (kept.length ? kept : words).join(' ')
}

/** Extra ways people name each department (in both languages). */
export const DEPT_SYNONYMS: Record<string, string[]> = {
  marketing: ['marketing', 'تسويق', 'ماركتنج'],
  installations: ['installation', 'installations', 'install', 'تركيبات', 'تركيب'],
  collections: ['collection', 'collections', 'تحصيل'],
  accounting: ['accounting', 'accounts', 'finance', 'financial', 'حسابات', 'ماليه', 'محاسبه'],
  sales: ['sales', 'sale', 'مبيعات', 'بيع'],
  maintenance: ['maintenance', 'service', 'after sales', 'صيانه', 'خدمه ما بعد البيع'],
  purchasing: ['purchasing', 'purchase', 'procurement', 'warehouse', 'warehouses', 'stores', 'store', 'مشتريات', 'مخازن', 'مخزن', 'مشتريات ومخازن'],
  hr_legal: ['hr', 'human resources', 'legal', 'hr legal', 'hr and legal', 'موارد بشريه', 'شئون عامليين', 'شئون العاملين', 'قانوني', 'شئون قانونيه', 'موارد بشريه وقانوني'],
  management: ['management', 'top management', 'اداره عليا', 'الاداره العليا', 'مجلس الاداره'],
}

/** Every known answer (ready choices, their Arabic, department names) → its English label. */
let dictCache: { sig: string; dict: Map<string, string> } | null = null
function dictionary() {
  // Rebuilt only when the wording changes (the super admin can rename choices and departments).
  const sig = `${Object.keys(ARABIC).length}|${SURVEY_DEPARTMENTS.map((d) => d.name + d.ar).join('|')}`
  if (dictCache?.sig === sig) return dictCache.dict
  const dict = new Map<string, string>()
  const add = (variant: string, label: string) => { const k = answerNorm(variant); if (k && !dict.has(k)) dict.set(k, label) }
  for (const d of [...SURVEY_DEPARTMENTS, ...MY_DEPARTMENT_EXTRA.filter((x) => x.key === 'management')]) {
    add(d.name, d.name); add(d.ar, d.name); add(d.key, d.name)
    for (const s of DEPT_SYNONYMS[d.key] ?? []) add(s, d.name)
  }
  for (const [en, ar] of Object.entries(ARABIC)) { add(en, en); if (ar) add(ar, en) }
  dictCache = { sig, dict }
  return dict
}

/** The group an answer belongs to, and the label to show for it when it is a known answer. */
export function answerGroup(text: string): { key: string; label?: string } {
  const raw = (text ?? '').trim()
  if (!raw) return { key: '' }
  const n = normalize(raw)
  const manual = merges.answers?.[n] ?? merges.answers?.[answerNorm(raw)]
  if (manual) return { key: `m:${answerNorm(manual)}`, label: manual }
  const a = answerNorm(raw)
  const known = dictionary().get(a)
  if (known) return { key: `m:${answerNorm(known)}`, label: known }
  return { key: `t:${a}` }
}

// ---------------------------------------------------------------------------------------------
// Grouping for the review page.
// ---------------------------------------------------------------------------------------------
export interface VariantGroup {
  key: string
  label: string
  count: number
  variants: { text: string; norm: string; count: number }[]
  /** true when spellings that look different were joined automatically (worth a look) */
  check: boolean
}

/** Runs fn as if `m` were the saved merges (for previews before saving). */
export function withMerges<T>(m: Merges, fn: () => T): T {
  const saved = merges
  merges = m
  try { return fn() } finally { merges = saved }
}

/** Groups a list of raw answers (or names) the way the results count them. */
export function groupVariants(raws: string[], kind: 'names' | 'answers'): VariantGroup[] {
  const map = new Map<string, { label?: string; variants: Map<string, { text: string; norm: string; count: number }> }>()
  const resolve = kind === 'names' ? nameResolver(raws) : null
  for (const raw of raws) {
    const t = raw?.trim()
    if (!t) continue
    const g = resolve ? { key: resolve(t), label: merges.names?.[normalize(t)] } : answerGroup(t)
    if (!g.key) continue
    const row = map.get(g.key) ?? { label: g.label, variants: new Map() }
    const norm = normalize(t)
    const v = row.variants.get(norm) ?? { text: t, norm, count: 0 }
    v.count++
    row.variants.set(norm, v)
    if (g.label) row.label = g.label
    map.set(g.key, row)
  }
  return [...map.entries()].map(([key, r]) => {
    const variants = [...r.variants.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    return {
      key,
      label: r.label ?? variants[0].text,
      count: variants.reduce((s, v) => s + v.count, 0),
      variants,
      check: variants.length > 1 && !key.startsWith('m:'),
    }
  }).sort((a, b) => Number(b.check) - Number(a.check) || b.count - a.count || a.label.localeCompare(b.label))
}
