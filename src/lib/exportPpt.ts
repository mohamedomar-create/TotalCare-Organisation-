// PowerPoint export of all results, for the super admin. Built in the browser with PptxGenJS:
// real, editable PowerPoint charts and text (not pictures). Names and answers are unified exactly as on
// the results page and the full dashboard.
import type PptxGenJS from 'pptxgenjs'
import { allIdeas, departmentResults, resultsSummary, topMentions, type ResultsSummary } from './results'
import { ARABIC, deptByKey } from './survey'
import type { Submission } from './types'

const TEAL = '0F766E', INK = '0F172A', MUTED = '64748B', GOOD = '166534', BAD = '991B1B', LIGHT = 'F1F5F9'
const FONT = 'Arial' // has Arabic letters on every computer

function verdict(avg: number | null) {
  if (avg === null) return { en: 'Not enough answers', ar: 'إجابات مش كفاية', color: MUTED }
  if (avg >= 8) return { en: 'Strong', ar: 'قوي', color: GOOD }
  if (avg >= 6) return { en: 'OK — room to improve', ar: 'كويس ومحتاج تحسين', color: 'B45309' }
  return { en: 'Needs attention', ar: 'محتاج اهتمام', color: BAD }
}

export async function exportResultsPpt(subs: Submission[], people: number) {
  const { default: Pptx } = await import('pptxgenjs')
  const pptx: PptxGenJS = new Pptx()
  pptx.layout = 'LAYOUT_WIDE' // 13.33 × 7.5 in
  pptx.title = 'TotalCare people survey — results'
  pptx.company = 'TotalCare Egypt'

  // Placeholders people typed to get past a required box ("N/A", "Empty", "-") are not ideas.
  const JUNK = /^(n\/?a|none|nothing|empty|no|nil|null|-+|\.+|x+|لا يوجد|لايوجد|لا شيء|لاشيء|مفيش|لا|لا أعرف|لا اعرف)$/i
  const ideas = allIdeas(subs).filter((i) => i.source === 'Company' && i.text.trim().length > 1 && !JUNK.test(i.text.trim()))
  const s: ResultsSummary = resultsSummary(subs, people, ideas.length)
  const depts = departmentResults(subs.filter((x) => (x.answers as { v?: number })?.v === 2))
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const pct = people ? Math.min(100, Math.round((s.responses / people) * 100)) : 0

  pptx.defineSlideMaster({
    title: 'TC',
    background: { color: 'FFFFFF' },
    objects: [
      { rect: { x: 0, y: 0, w: '100%', h: 0.12, fill: { color: TEAL } } },
      { text: { text: `TotalCare Egypt · People survey · ${date}`, options: { x: 0.5, y: 7.05, w: 8, h: 0.3, fontFace: FONT, fontSize: 10, color: MUTED } } },
    ],
    slideNumber: { x: 12.4, y: 7.05, w: 0.5, h: 0.3, fontFace: FONT, fontSize: 10, color: MUTED },
  })
  const slide = (title: string, ar: string) => {
    const sl = pptx.addSlide({ masterName: 'TC' })
    sl.addText(title, { x: 0.5, y: 0.35, w: 8.5, h: 0.6, fontFace: FONT, fontSize: 26, bold: true, color: INK })
    sl.addText(ar, { x: 8.5, y: 0.35, w: 4.3, h: 0.6, fontFace: FONT, fontSize: 20, color: MUTED, align: 'right', rtlMode: true })
    return sl
  }
  const bars = (sl: PptxGenJS.Slide, labels: string[], values: number[], opts: { x: number; y: number; w: number; h: number; max?: number; suffix?: string; decimals?: boolean }) => {
    if (!labels.length) { sl.addText('Not enough answers yet.', { x: opts.x, y: opts.y, w: opts.w, h: 0.5, fontFace: FONT, fontSize: 14, color: MUTED }); return }
    // PowerPoint draws horizontal bars bottom-up, so reverse to keep the biggest on top.
    sl.addChart(pptx.ChartType.bar, [{ name: 'Value', labels: [...labels].reverse(), values: [...values].reverse() }], {
      x: opts.x, y: opts.y, w: opts.w, h: opts.h, barDir: 'bar', chartColors: [TEAL], barGapWidthPct: 60,
      catAxisLabelFontFace: FONT, catAxisLabelFontSize: 12, catAxisLabelColor: INK,
      valAxisHidden: true, valGridLine: { style: 'none' }, valAxisMinVal: 0, ...(opts.max ? { valAxisMaxVal: opts.max } : {}),
      showValue: true, dataLabelFontFace: FONT, dataLabelFontSize: 12, dataLabelColor: INK, dataLabelPosition: 'outEnd',
      dataLabelFormatCode: opts.decimals ? '0.0' : '0', showLegend: false,
    })
  }
  const list = (sl: PptxGenJS.Slide, title: string, items: { text: string; count: number }[], x: number, y: number, w: number, color: string) => {
    sl.addText(title, { x, y, w, h: 0.4, fontFace: FONT, fontSize: 15, bold: true, color })
    const rows = items.length ? items.map((i) => ({ text: `${i.text}${ARABIC[i.text] ? ` · ${ARABIC[i.text]}` : ''}  (${i.count})`, options: { bullet: true, breakLine: true } })) : [{ text: 'No answer given by 2+ people yet.', options: { color: MUTED } }]
    sl.addText(rows, { x, y: y + 0.4, w, h: 2.4, fontFace: FONT, fontSize: 13, color: INK, valign: 'top', paraSpaceAfter: 4 })
  }

  // 1. Title
  const t = pptx.addSlide()
  t.background = { color: TEAL }
  t.addText('TotalCare people survey', { x: 0.7, y: 2.2, w: 12, h: 1, fontFace: FONT, fontSize: 44, bold: true, color: 'FFFFFF' })
  t.addText('نتايج استبيان TotalCare', { x: 0.7, y: 3.2, w: 12, h: 0.8, fontFace: FONT, fontSize: 30, color: 'CCFBF1', rtlMode: true, align: 'left' })
  t.addText(`Results · ${date} · ${s.responses} answers`, { x: 0.7, y: 4.3, w: 12, h: 0.5, fontFace: FONT, fontSize: 18, color: 'FFFFFF' })

  // 2. Key numbers
  const k = slide('Key numbers', 'أهم الأرقام')
  const v = verdict(s.company.avg)
  const tiles: [string, string, string][] = [
    ['Took part · شاركوا', `${s.responses} of ${people}`, `${pct}% of colleagues`],
    ['Overall score · التقييم العام', s.company.avg === null ? '—' : `${s.company.avg} / 10`, `${v.en} · ${v.ar}`],
    ['Ideas shared · أفكار', String(s.ideas), 'Best idea will be rewarded'],
  ]
  tiles.forEach(([label, value, sub], i) => {
    const x = 0.5 + i * 4.2
    k.addShape(pptx.ShapeType.roundRect, { x, y: 1.6, w: 3.9, h: 2.8, fill: { color: LIGHT }, line: { color: LIGHT }, rectRadius: 0.15 })
    k.addText(label, { x: x + 0.3, y: 1.8, w: 3.4, h: 0.5, fontFace: FONT, fontSize: 14, color: MUTED })
    k.addText(value, { x: x + 0.3, y: 2.4, w: 3.4, h: 1.1, fontFace: FONT, fontSize: 40, bold: true, color: TEAL })
    k.addText(sub, { x: x + 0.3, y: 3.6, w: 3.4, h: 0.5, fontFace: FONT, fontSize: 13, color: i === 1 ? v.color : INK })
  })

  // 3. Departments ranked
  const ranked = s.departments.filter((d) => d.avg !== null).sort((a, b) => b.avg! - a.avg!)
  const r = slide('How each department is rated', 'تقييم الإدارات')
  r.addText('Average score from colleagues in other departments (out of 10). A team’s rating of itself is not counted; shown once 3+ people rated it.', { x: 0.5, y: 1.0, w: 12.3, h: 0.5, fontFace: FONT, fontSize: 12, color: MUTED })
  bars(r, ranked.map((d) => `${deptByKey(d.key)?.name} (${d.n})`), ranked.map((d) => d.avg!), { x: 0.5, y: 1.5, w: 12.3, h: 5.3, max: 10, decimals: true })

  // 4. Highlights
  const h = slide('Highlights', 'أهم النتايج')
  const hl: [string, string, string][] = []
  if (ranked[0]) hl.push(['Top-rated department', `${deptByKey(ranked[0].key)?.name} — ${ranked[0].avg}/10`, GOOD])
  if (ranked.length > 1) { const w = ranked[ranked.length - 1]; hl.push(['Needs the most support', `${deptByKey(w.key)?.name} — ${w.avg}/10`, BAD]) }
  if (s.problems[0]) hl.push(['Biggest company problem', `${s.problems[0].text} (${s.problems[0].count})`, BAD])
  if (s.strengths[0]) hl.push(['Biggest company strength', `${s.strengths[0].text} (${s.strengths[0].count})`, GOOD])
  if (s.best_managers[0]) hl.push(['Most nominated manager', `${s.best_managers[0].name} — ${s.best_managers[0].points} pts`, TEAL])
  if (s.best_employees[0]) hl.push(['Most nominated employee', `${s.best_employees[0].name} — ${s.best_employees[0].points} pts`, TEAL])
  hl.forEach(([label, value, color], i) => {
    const x = 0.5 + (i % 2) * 6.2, y = 1.3 + Math.floor(i / 2) * 1.8
    h.addShape(pptx.ShapeType.rect, { x, y, w: 0.08, h: 1.5, fill: { color } })
    h.addText(label, { x: x + 0.25, y, w: 5.7, h: 0.5, fontFace: FONT, fontSize: 13, color: MUTED })
    h.addText(value, { x: x + 0.25, y: y + 0.5, w: 5.7, h: 0.9, fontFace: FONT, fontSize: 20, bold: true, color: INK })
  })

  // 5. Company problems and strengths
  const c = slide('The company: problems and strengths', 'مشاكل ومميزات الشركة')
  c.addText('Biggest problems · أكبر المشاكل', { x: 0.5, y: 1.1, w: 6, h: 0.4, fontFace: FONT, fontSize: 15, bold: true, color: BAD })
  bars(c, s.problems.map((p) => p.text), s.problems.map((p) => p.count), { x: 0.5, y: 1.5, w: 6, h: 5.2 })
  c.addText('What we do best · أحسن مميزاتنا', { x: 6.8, y: 1.1, w: 6, h: 0.4, fontFace: FONT, fontSize: 15, bold: true, color: GOOD })
  bars(c, s.strengths.map((p) => p.text), s.strengths.map((p) => p.count), { x: 6.8, y: 1.5, w: 6, h: 5.2 })

  // 6. The best
  const b = slide('The best at TotalCare', 'الأحسن في TotalCare')
  b.addText('3 points for a first choice, 2 for second, 1 for third. Names written differently (English/Arabic) are counted together.', { x: 0.5, y: 1.0, w: 12.3, h: 0.4, fontFace: FONT, fontSize: 12, color: MUTED })
  const columns: [string, string, { label: string; pts: number; votes: number }[]][] = [
    ['Best department', 'أحسن إدارة', s.best_departments.map((n) => ({ label: deptByKey(n.key ?? '')?.name ?? n.key ?? '', pts: n.points, votes: n.votes }))],
    ['Best manager', 'أحسن مدير', s.best_managers.map((n) => ({ label: n.name ?? '', pts: n.points, votes: n.votes }))],
    ['Best employee', 'أحسن موظف', s.best_employees.map((n) => ({ label: n.name ?? '', pts: n.points, votes: n.votes }))],
  ]
  columns.forEach(([title, ar, items], i) => {
    const x = 0.5 + i * 4.2
    b.addText(`${title} · ${ar}`, { x, y: 1.6, w: 3.9, h: 0.5, fontFace: FONT, fontSize: 16, bold: true, color: TEAL })
    if (!items.length) b.addText('Not enough votes yet (2+ needed)', { x, y: 2.2, w: 3.9, h: 0.5, fontFace: FONT, fontSize: 13, color: MUTED })
    items.forEach((it, j) => {
      const y = 2.2 + j * 1.3
      b.addShape(pptx.ShapeType.roundRect, { x, y, w: 3.9, h: 1.1, fill: { color: j === 0 ? 'FEF9C3' : LIGHT }, line: { color: j === 0 ? 'FEF9C3' : LIGHT }, rectRadius: 0.1 })
      b.addText(`${['1st', '2nd', '3rd'][j]}  ${it.label}`, { x: x + 0.2, y: y + 0.1, w: 3.5, h: 0.5, fontFace: FONT, fontSize: 16, bold: true, color: INK })
      b.addText(`${it.pts} points · ${it.votes} votes`, { x: x + 0.2, y: y + 0.6, w: 3.5, h: 0.4, fontFace: FONT, fontSize: 12, color: MUTED })
    })
  })

  // 7. One slide per department
  for (const d of [...s.departments].sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1))) {
    const info = deptByKey(d.key)
    if (!info) continue
    const full = depts.find((x) => x.key === d.key)
    const vv = verdict(d.avg)
    const sl = slide(`${info.emoji} ${info.name}`, info.ar)
    sl.addText(d.avg === null ? '—' : `${d.avg}`, { x: 0.5, y: 1.2, w: 2.2, h: 1.2, fontFace: FONT, fontSize: 54, bold: true, color: TEAL })
    sl.addText([{ text: '/ 10', options: { fontSize: 20, color: MUTED, breakLine: true } }, { text: `${vv.en} · ${vv.ar}`, options: { fontSize: 14, color: vv.color, bold: true, breakLine: true } }, { text: `${d.n} ratings from other departments`, options: { fontSize: 12, color: MUTED } }], { x: 2.6, y: 1.25, w: 5, h: 1.2, fontFace: FONT })
    list(sl, 'Strengths · مميزات', d.strengths, 0.5, 2.7, 4, GOOD)
    list(sl, 'To improve · محتاج تحسين', d.weaknesses, 4.7, 2.7, 4, BAD)
    list(sl, 'Their ideas · أفكار', full ? topMentions(full.ideas.filter((x) => !x.self), 3).filter((x) => x.count >= 2) : [], 8.9, 2.7, 4, TEAL)
  }

  // 8. Ideas (super admin only: this export is the super admin's). Slides are filled by text length,
  // so long ideas never run off the slide; Arabic ideas read right to left.
  const COLUMN_BUDGET = 1250 // characters that fit in one column at 12 pt
  const ideaCols: string[][] = [[]]
  let used = 0
  for (const idea of ideas.map((i) => i.text.trim().replace(/\s+/g, ' '))) {
    const cost = Math.max(80, idea.length) + 40
    if (used + cost > COLUMN_BUDGET && ideaCols[ideaCols.length - 1].length) { ideaCols.push([]); used = 0 }
    ideaCols[ideaCols.length - 1].push(idea)
    used += cost
  }
  const slides = Math.max(1, Math.ceil(ideaCols.length / 2))
  for (let i = 0; i < slides; i++) {
    const sl = slide(`Ideas to develop TotalCare${slides > 1 ? ` (${i + 1} of ${slides})` : ''}`, 'أفكار لتطوير الشركة')
    if (!ideas.length) { sl.addText('No ideas yet.', { x: 0.5, y: 1.3, w: 12, h: 0.5, fontFace: FONT, fontSize: 14, color: MUTED }); continue }
    if (i === 0) sl.addText(`${ideas.length} ideas, as people wrote them (placeholders such as “N/A” left out).`, { x: 0.5, y: 0.95, w: 12.3, h: 0.35, fontFace: FONT, fontSize: 11, color: MUTED })
    ideaCols.slice(i * 2, i * 2 + 2).forEach((col, j) => {
      sl.addText(col.map((text) => {
        const arabic = /[\u0600-\u06FF]/.test(text) && !/[a-z]{4,}/i.test(text.replace(/odoo|crm|erp|whatsapp|kpi/gi, ''))
        return { text, options: { bullet: true, breakLine: true, ...(arabic ? { rtlMode: true, align: 'right' as const } : { align: 'left' as const }) } }
      }), { x: 0.5 + j * 6.2, y: 1.35, w: 6, h: 5.5, fontFace: FONT, fontSize: 12, color: INK, valign: 'top', paraSpaceAfter: 5 })
    })
  }

  // 9. How the answers were protected
  const p = slide('How we kept it anonymous', 'إزاي حافظنا على السرية')
  p.addText([
    'No names are shown with any answer.',
    'Anonymous answers are stored with no name and only the day’s date.',
    'A department’s score needs 3+ ratings from other departments; a team’s rating of itself is not counted.',
    'A written answer or a nominated name appears only if 2+ people gave it.',
    'Names and answers written differently in English and Arabic were unified before counting.',
  ].map((text) => ({ text, options: { bullet: true, breakLine: true } })), { x: 0.5, y: 1.3, w: 12.3, h: 5, fontFace: FONT, fontSize: 18, color: INK, valign: 'top', paraSpaceAfter: 10 })

  await pptx.writeFile({ fileName: `TotalCare-survey-results-${new Date().toISOString().slice(0, 10)}.pptx` })
}
