// Runs every TotalCare migration in an in-memory Postgres with Supabase stand-ins (auth, vault, net, cron),
// then checks the access and privacy rules as real, non-superuser users.
//   cd tests/db && npm install && npm test
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'

const dir = process.argv[2] ?? '../../supabase/migrations'
const db = new PGlite()
let passed = 0
const ok = (m) => { passed++; console.log('ok  ', m) }
const fail = (m) => { console.log('FAIL', m); process.exitCode = 1 }
const check = (cond, m, detail = '') => (cond ? ok(m) : fail(`${m} ${detail}`))

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', is_anonymous boolean default false);
  grant anon to authenticated;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
  create schema net; create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ select 1::bigint $$;
  create schema cron; create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ select 1::bigint $$;
  grant usage on schema public to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated;
  alter default privileges in schema public grant all on sequences to authenticated;
`)

for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(`${dir}/${f}`, 'utf8').replace(/create extension[^;]*;/gi, '-- extension stubbed'))
    ok(`migration ${f}`)
  } catch (e) {
    fail(`migration ${f}: ${e.message}`)
    process.exit(1)
  }
}

async function as(user, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated;`)
  try { return await db.query(sql, params) } finally { await db.exec('reset role') }
}
const one = async (user, sql, params) => (await as(user, sql, params)).rows[0]
async function expectError(label, fn, re) {
  try { await fn(); fail(`${label} (no error)`) } catch (e) { re.test(e.message) ? ok(label) : fail(`${label}: ${e.message}`) }
}
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const signUp = (uid, email) => db.query('insert into auth.users (id, email) values ($1, $2)', [uid, email])
const guest = (uid) => db.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid])

// ---------------- People ----------------
const O = id(1), S = id(2), T = id(3), M = id(4)
await signUp(O, 'Mohamed.Omar@totalcareegypt.com')
check((await one(O, 'select role, active from profiles where id = $1', [O])).role === 'admin', 'the owner e-mail is super admin on first sign-in')

// Invite-only: a company e-mail without an invitation can't take part
await signUp(S, 'shared.box@totalcareegypt.com')
check((await one(O, 'select active from profiles where id = $1', [S])).active === false, 'invite-only: an uninvited company e-mail is inactive')
await expectError('invite-only: so it can’t start a survey', () => as(S, 'insert into submissions default values'), /row-level security/)
await as(O, `insert into invitations (code, full_name, email) values ('MAILS00001', 'Sara Ali', 'shared.box@totalcareegypt.com')`)
await as(S, 'select claim_email_invitation()')
check((await one(O, 'select active from profiles where id = $1', [S])).active === true, 'invited afterwards: the next visit activates the account')

// Survey admin, invited by e-mail with the role
await as(O, `insert into invitations (code, full_name, email, role) values ('MAILT00001', 'Nour Hassan', 'nour@totalcareegypt.com', 'distributor')`)
await signUp(T, 'nour@totalcareegypt.com')
check((await one(O, 'select role, active from profiles where id = $1', [T])).role === 'distributor', 'a company e-mail invited as survey admin gets that role')
await as(O, `insert into invitations (code, full_name, email, role) values ('MAILM00001', 'Hala Manager', 'hala@totalcareegypt.com', 'management')`)
await signUp(M, 'hala@totalcareegypt.com')

await expectError('nobody can demote the super admin', () => as(O, `update profiles set role = 'staff' where id = $1`, [O]), /super admin/)
await expectError('a survey admin can’t promote themself', () => as(T, `update profiles set role = 'admin' where id = $1`, [T]), /Only an admin/)

// ---------------- One person, one link, one vote ----------------
await expectError('shared links are switched off', () => as(O, `insert into invitations (code, full_name, max_uses) values ('TEAM000001', '', 40)`), /check constraint|personal_only/)
await as(T, `insert into invitations (code, full_name, phone) values ('LINK000001', 'Hassan Mahmoud', '01012345678')`)
await expectError('survey admin can only invite staff', () => as(T, `insert into invitations (code, full_name, role) values ('LINKMGMT01', 'Boss', 'management')`), /row-level security/)
const G = id(10), G2 = id(11)
await guest(G); await guest(G2)
await as(G, `select redeem_invite('link000001', '')`)
const hassan = await one(O, 'select full_name, active from profiles where id = $1', [G])
check(hassan.active && hassan.full_name === 'Hassan Mahmoud', 'a personal link joins in one tap with the invited name')
await expectError('a forwarded link is refused on another phone', () => as(G2, `select redeem_invite('LINK000001', 'Someone')`), /not valid any more/)
await expectError('an e-mail invitation can’t be used through its link', () => as(G2, `select redeem_invite('MAILM00001', '')`), /not valid any more|Sign in with that e-mail/)

// ---------------- Answers ----------------
const answers = (my, extra = {}) => JSON.stringify({
  v: 2, my_dept: my,
  depts: { maintenance: { score: 9, strengths: 'Fast response', weaknesses: 'Delays' }, accounting: { score: 3, weaknesses: 'Slow to reply' }, sales: { score: 10 } },
  best_managers: [{ name: 'Amr Hakem', reason: 'Listens to the team' }], best_employees: [{ name: 'Mona' }], best_departments: ['maintenance'],
  company_problems: ['Late payments & collections'], company_strengths: ['Strong brands and suppliers'], company_ideas: ['Secret idea text', ''],
  reward_code: 'IDEA-SECRET', started_at: '2026-11-01T10:00:00Z', ...extra,
})
// Named answer from Sara, anonymous answer from Hassan
const d1 = (await one(S, 'insert into submissions default values returning id')).id
await as(S, 'update submissions set answers = $2::jsonb where id = $1', [d1, answers('sales')])
await as(S, `select submit_survey($1, false, '{"score":90}')`, [d1])
const d2 = (await one(G, 'insert into submissions default values returning id')).id
await as(G, 'update submissions set answers = $2::jsonb where id = $1', [d2, answers('installations', { best_managers: [{ name: 'عمرو حاكم' }] })])
const anonId = (await one(G, `select submit_survey($1, true, '{"minutes":7}') as id`, [d2])).id
const anon = await one(O, 'select author_id, anonymous, answers, quality from submissions where id = $1', [anonId])
check(anon.author_id === null && anon.anonymous, 'anonymous answers are stored with no author')
check(!('started_at' in anon.answers) && !('minutes' in anon.quality), 'anonymous answers drop timing details')
check((await one(G, 'select count(*)::int n from submissions')).n === 0, 'the author can’t read their anonymous answers either')
await expectError('one survey per person', () => as(S, 'insert into submissions default values'), /already shared/)
check((await one(T, 'select count(*)::int n from submissions')).n === 0, 'a survey admin can’t read anyone’s answers')

// ---------------- Results ----------------
const rd = (await one(T, 'select results_data() d')).d
const flat = JSON.stringify(rd)
check(rd.allowed && rd.answers.length === 2 && rd.ideas === 2, 'a survey admin can read the results data', JSON.stringify({ allowed: rd.allowed, n: rd.answers?.length, ideas: rd.ideas }))
check(!/author|submitted_at|created_at|reward_code|IDEA-SECRET|company_ideas|Secret idea|Listens to the team|started_at|quality/.test(flat), 'results data has no authors, dates, idea texts, reward codes or reasons', flat.slice(0, 200))
check((await one(S, 'select results_data() d')).d.allowed === false, 'staff can’t read the results data')
check((await one(M, 'select results_data() d')).d.allowed === true, 'management can read the results data')
const comp = (await one(T, 'select survey_completion() c')).c
check(comp && comp.sent === 2 && Object.keys(comp).sort().join() === 'in_progress,invited,joined,sent', 'survey admins see completion counts')
check((await one(S, 'select survey_completion() c')).c === null, 'staff don’t get completion counts')

// ---------------- Survey wording ----------------
check((await as(S, 'select content from survey_content where id = 1')).rows.length === 1, 'everyone signed in can read the survey wording')
check((await as(T, `update survey_content set content = '{}' where id = 1 returning id`)).rows.length === 0, 'a survey admin can’t change the wording')
const w = await one(O, `update survey_content set content = '{"merges":{"names":{"omar":"Omar"}}}' where id = 1 returning content, updated_by`)
check(w.content.merges.names.omar === 'Omar' && w.updated_by === O, 'the super admin saves wording and merges; who is recorded')

// ---------------- Deleting ----------------
check((await as(T, 'delete from submissions returning id')).rows.length === 0, 'a survey admin can’t delete answers')
await expectError('only the super admin can start fresh', () => as(T, `select admin_start_fresh('DELETE', true)`), /Only the super admin/)
const fresh = (await one(O, `select admin_start_fresh('DELETE', true, false, false, true, false) r`)).r
const left = await one(O, `select (select count(*) from submissions)::int s, (select count(*) from invitations)::int i, (select count(*) from profiles where email like '%@invite.local')::int g`)
check(left.s === 0 && left.g === 0 && left.i > 0 && fresh.answers === 2, 'start fresh deletes only what was chosen')
check((await one(O, 'select role from profiles where id = $1', [O])).role === 'admin', 'start fresh keeps the super admin')

console.log(`\n${passed} checks passed${process.exitCode ? ' — SOME FAILED' : ''}`)
