// Browser checks on the demo build (npm run build:demo, then serve dist-demo on :4190).
//   node tests/e2e/unify.mjs
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')
const BASE = process.env.BASE ?? 'http://localhost:4190/index.html'
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
const errs = []
let failed = 0
const check = (ok, what) => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', what) }
const page = await ctx.newPage(); page.setDefaultTimeout(8000)
page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
page.on('dialog', (d) => d.accept())
await page.goto(BASE)
await page.getByRole('button', { name: 'Reset' }).click()
const nav = (label) => page.locator('.sidebar nav a', { hasText: label }).first().click()

// Survey admin (Sara) sees the results summary, but no export and no dashboard
await page.getByRole('button', { name: 'Survey admin', exact: true }).click()
await nav('Results summary')
await page.getByText('How each department is rated').waitFor()
check(true, 'survey admin opens the results summary')
check(!(await page.getByRole('button', { name: /PowerPoint/ }).count()), 'survey admin has no PowerPoint export')
check(!(await page.locator('.sidebar nav a', { hasText: /Full dashboard|Responses|Same names/ }).count()), 'survey admin has no dashboard, responses or unify page')

// Super admin: names written differently are counted as one person
await page.getByRole('button', { name: 'Super admin', exact: true }).click()
await page.getByText('Company score').waitFor()
await nav('Results summary')
await page.getByText('How each department is rated').waitFor()
const podium = await page.locator('.podium-card').nth(1).innerText()
const amr = podium.split('\n').filter((l) => /amr|عمرو/i.test(l))
check(amr.length === 1, `“amr hakem” / “Amr Hakeem” / “عمرو حاكم” shown once in best manager (${amr.join(' | ')})`)
const probs = await page.locator('.results-two .card').first().innerText()
check(probs.split('\n').filter((l) => /تأخير التحصيل والمدفوعات|Late payments/.test(l)).length === 1, 'an Arabic answer is counted with its English choice (one row)')

// Review page
await nav('Same names & answers')
await page.locator('.unify-group').first().waitFor()
const g = page.locator('.unify-group').filter({ hasText: /amr hakem|Amr Hakeem|عمرو حاكم/i }).first()
const variants = await g.locator('.unify-variants li').allInnerTexts()
check(variants.length === 3 && await g.evaluate((e) => e.classList.contains('check')), `review shows the joined spellings, marked to check (${variants.map((v) => v.split('\n')[0]).join(' | ')})`)
await g.locator('.unify-label input').fill('Amr Hakeem')
await g.locator('.unify-label input').press('Enter')
const before = await page.locator('.unify-preview').innerText()
check(/Amr Hakeem/.test(before), 'renaming the group updates the preview')
// Keep the Arabic spelling apart → it becomes its own name
const g2 = page.locator('.unify-group').filter({ hasText: 'Amr Hakeem' }).first()
const arabicRow = g2.locator('.unify-variants li').filter({ hasText: 'عمرو حاكم' })
await arabicRow.locator('select').selectOption({ index: 1 })
await page.waitForTimeout(200)
const after = await page.locator('.unify-preview').innerText()
check(/عمرو حاكم/.test(after), 'keeping a spelling apart recalculates the preview ranking')
await page.getByRole('button', { name: 'Save', exact: true }).click()
await page.getByText(/^Saved\. The results page/).waitFor()
check(true, 'saved')
await nav('Results summary')
await page.getByText('How each department is rated').waitFor()
const podium2 = await page.locator('.podium-card').nth(1).innerText()
check(/Amr Hakeem/.test(podium2), `results page uses the saved group name (${podium2.split('\n').filter((l) => /amr|عمرو/i.test(l)).join(' | ')})`)

// PowerPoint export
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: /Export to PowerPoint/ }).click()])
const dir = mkdtempSync(join(tmpdir(), 'pptx-'))
const file = join(dir, dl.suggestedFilename())
await dl.saveAs(file)
check(/^TotalCare-survey-results-\d{4}-\d\d-\d\d\.pptx$/.test(dl.suggestedFilename()), `PowerPoint downloaded (${dl.suggestedFilename()})`)
execFileSync('unzip', ['-q', '-o', file, '-d', join(dir, 'x')])
const slides = readdirSync(join(dir, 'x/ppt/slides')).filter((f) => /^slide\d+\.xml$/.test(f))
const charts = readdirSync(join(dir, 'x/ppt/charts')).filter((f) => /^chart\d+\.xml$/.test(f))
const allText = slides.map((f) => readFileSync(join(dir, 'x/ppt/slides', f), 'utf8')).join(' ')
check(slides.length >= 12 && charts.length >= 3, `deck has ${slides.length} slides and ${charts.length} editable charts`)
check(/How each department is rated/.test(allText) && /The best at TotalCare/.test(allText) && /Ideas to develop TotalCare/.test(allText), 'deck has rankings, the best and the ideas')
check(/Amr Hakeem/.test(allText), 'deck uses the unified names')

// Full dashboard export button too
await nav('Full dashboard')
check(await page.getByRole('button', { name: /Export to PowerPoint/ }).count() === 1, 'full dashboard has the PowerPoint export')
console.log('errors:', errs.length ? [...new Set(errs)].join('\n') : 'none')
await b.close()
process.exit(failed || errs.length ? 1 : 0)
