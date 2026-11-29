// Core browser checks on the demo build: every page for every role, the invitation link, a full survey.
//   npm run build:demo && (cd dist-demo && python3 -m http.server 4190) & node tests/e2e/core.mjs
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const BASE = process.env.BASE ?? 'http://localhost:4190/index.html'
const b = await chromium.launch()
const errs = []
let failed = 0
const check = (ok, what) => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', what) }
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } })
const page = await ctx.newPage(); page.setDefaultTimeout(8000)
page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
page.on('dialog', (d) => d.accept())
await page.goto(BASE)
await page.getByRole('button', { name: 'Reset' }).click()

const menus = {
  'Super admin': ['Home', 'My survey', 'Speak up safely', 'You said, we did', 'Results summary', 'Invitations', 'Coverage', 'Full dashboard', 'Responses', 'Speak-up inbox', 'Survey questions', 'Same names & answers', 'Departments & people', 'Users & roles', 'E-mail', 'Settings'],
  'Survey admin': ['Home', 'My survey', 'Speak up safely', 'You said, we did', 'Results summary', 'Invitations', 'Coverage'],
}
for (const [view, expected] of Object.entries(menus)) {
  await page.getByRole('button', { name: view, exact: true }).click()
  await page.locator('.sidebar nav').waitFor()
  const links = (await page.locator('.sidebar nav a').allInnerTexts()).map((t) => t.replace(/\s*\d+$/, '').trim())
  check(JSON.stringify(links) === JSON.stringify(expected), `${view}: menu is exactly ${expected.length} pages`)
  for (const label of links) {
    await page.locator('.sidebar nav a', { hasText: label }).first().click()
    await page.waitForTimeout(500)
    const h1 = (await page.locator('main h1').first().innerText().catch(() => '')).split('\n')[0]
    const bad = (await page.getByText(/^Loading/).count()) + (await page.locator('main .error').count())
    check(h1.length > 0 && !bad, `${view} → ${label}: “${h1}”`)
  }
}

// Invitation link on a phone: one tap, survey only
const phone = await ctx.newPage(); phone.setDefaultTimeout(8000); await phone.setViewportSize({ width: 390, height: 844 })
phone.on('pageerror', (e) => errs.push(e.message))
await phone.goto(BASE)
await phone.getByRole('button', { name: 'Invitation link', exact: true }).click()
await phone.getByRole('button', { name: /I’m Hassan/ }).click()
await phone.getByText('Which department are you in?').waitFor()
check(!(await phone.locator('.sidebar').count()) && !(await phone.getByRole('button', { name: 'Sign out' }).count()), 'invited person: survey only, no menu, no sign-out')
await phone.getByRole('button', { name: 'Invitation link', exact: true }).click()
await phone.getByText(/already opened on another phone/).waitFor()
check(true, 'a forwarded link is refused on another phone')

// Employee sends a full survey
await phone.getByRole('button', { name: 'Employee', exact: true }).click()
await phone.getByText('Start the survey · ابدأ الاستبيان').click()
const next = () => phone.getByRole('button', { name: /^Next/ }).last().click()
await next()
check(await phone.getByText('Please answer every question').isVisible(), 'every question is required')
await phone.getByRole('button', { name: /^Sales/ }).first().click(); await next()
const q = phone.locator('.dept-card .quick-add')
for (let i = 0; i < 8; i++) { await phone.locator('.dept-tab').nth(i).click(); await phone.locator('.score-btn').nth(4 + (i % 5)).click(); for (const k of [0, 1, 2]) await q.nth(k).selectOption({ index: 1 }) }
await next()
const inp = phone.locator('.top-three-row .name-input'); for (const [i, n] of ['Marian', 'Amr Hakim', 'Ola', 'Ahmed', 'Mona', 'Karim'].entries()) await inp.nth(i).fill(n)
for (const d of [/Maintenance/, /Installations/, /Marketing/]) await phone.getByRole('button', { name: d }).first().click()
await next()
const rows = phone.locator('.numbered select'); for (let i = 0; i < 6; i++) await rows.nth(i).selectOption({ index: 1 })
await next()
for (let i = 0; i < 5; i++) await phone.locator('.numbered-row input').nth(i).fill(`Idea ${i + 1}`)
await next()
await phone.getByRole('button', { name: /^Send/ }).click()
await phone.getByText(/Last step: choose how to send/).waitFor()
await phone.getByRole('button', { name: /Anonymously/ }).click()
await phone.getByRole('button', { name: /Send anonymously/ }).click()
await phone.getByText('Thank you!').waitFor()
check(true, 'a full survey is sent anonymously')
const w = await phone.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
check(w[0] <= w[1], 'fits a phone screen')
console.log('errors:', errs.length ? [...new Set(errs)].join('\n') : 'none')
await b.close()
process.exit(failed || errs.length ? 1 : 0)
