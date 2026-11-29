import { afterEach, describe, expect, it } from 'vitest'
import { answerGroup, groupVariants, nameGroup, nameResolver, setMerges, soundKey } from './unify'
import { companyResults, nominations, topMentions } from './results'
import type { Submission } from './types'

afterEach(() => setMerges({}))
const sub = (answers: object) => ({ id: Math.random().toString(), status: 'submitted', answers: { v: 2, ...answers } } as unknown as Submission)

describe('names: the same person written differently', () => {
  it('matches spelling, doubled letters, titles and Arabic/English script', () => {
    const k = nameGroup('amr hakem')
    for (const v of ['Amr Hakeem', 'AMR  HAKEM', 'عمرو حاكم', 'م. عمرو حاكم', 'Eng. Amr Hakem']) expect(nameGroup(v)).toBe(k)
    expect(soundKey('Mohamed Omar')).toBe(soundKey('محمد عمر'))
    expect(soundKey('Mohammed')).toBe(soundKey('Mohamed'))
    expect(soundKey('Fatma')).toBe(soundKey('فاطمة'))
    expect(soundKey('Mostafa Kamal')).toBe(soundKey('مصطفى كمال'))
    expect(soundKey('Abdelrahman')).toBe(soundKey('عبد الرحمن'))
  })

  it('keeps clearly different names apart', () => {
    expect(nameGroup('Amr Hakem')).not.toBe(nameGroup('Amr Hassan'))
    expect(nameGroup('Mona Adel')).not.toBe(nameGroup('Karim Adel'))
  })

  it('recalculates the ranking with the unified names', () => {
    const n = nominations([
      sub({ best_managers: [{ name: 'amr hakem' }, { name: 'Mona' }] }),
      sub({ best_managers: [{ name: 'Amr Hakeem' }] }),
      sub({ best_managers: [{ name: 'Mona' }, { name: 'عمرو حاكم' }] }),
    ])
    expect(n.managers[0]).toMatchObject({ points: 8, votes: 3, firsts: 2 })
    expect(n.managers[1]).toMatchObject({ label: 'Mona', points: 5 })
  })

  it('lets the super admin keep sound-alikes apart or join any two spellings', () => {
    expect(nameGroup('Omar')).toBe(nameGroup('Amr')) // sound-alikes join automatically…
    setMerges({ names: { omar: 'Omar', amr: 'Amr' } }) // …and can be kept apart
    expect(nameGroup('Omar')).not.toBe(nameGroup('Amr'))
    setMerges({ names: { 'mo salah': 'Mohamed Salah', 'mohamed salah': 'Mohamed Salah' } })
    expect(nameGroup('Mo Salah')).toBe(nameGroup('Mohamed Salah'))
    const n = nominations([sub({ best_employees: [{ name: 'Mo Salah' }] }), sub({ best_employees: [{ name: 'mohamed salah' }] })])
    expect(n.employees[0]).toMatchObject({ label: 'Mohamed Salah', votes: 2 })
  })
})

describe('names as people really write them', () => {
  const groupsOf = (names: string[]) => { const r = nameResolver(names); const m = new Map<string, string[]>(); for (const n of names) m.set(r(n), [...(m.get(r(n)) ?? []), n]); return [...m.values()] }

  it('ignores titles, notes after a dash and the Arabic "ال"', () => {
    const k = nameGroup('Hesham Fawzy')
    for (const v of ['البشمهندس هشام فوزي', 'بشمهندس هشام فوزي', 'Eng. Hesham Fawzy', 'Hesham Fawzy - Maintenance', 'Mr. Hesham Fawzy -Sales', 'دكتور هشام فوزي']) expect(nameGroup(v)).toBe(k)
    expect(nameGroup('أيمن السيد')).toBe(nameGroup('Ayman Sayed'))
    expect(nameGroup('Ayman El Sayed')).toBe(nameGroup('Ayman Sayed'))
    expect(nameGroup('عبد الرحمن')).toBe(nameGroup('Abdelrahman'))
    expect(nameGroup('Abd El Rahman')).toBe(nameGroup('عبدالرحمن'))
    expect(nameGroup('محمد عبد العظيم')).toBe(nameGroup('Mohamed Abdul Azim'))
    expect(nameGroup('محمدسعيد')).toBe(nameGroup('محمد سعيد'))
  })

  it('joins a first name to the one full name it fits, never to several', () => {
    const g = groupsOf(['Karim', 'Karim Fawzy', 'كريم فوزي', 'Nadia', 'Nadia Samir', 'Nadia Samir Hassan', 'Ahmed', 'Ahmed Ali', 'Ahmed Omar', 'Soliman', 'Tamer Soliman'])
    expect(g).toContainEqual(['Karim', 'Karim Fawzy', 'كريم فوزي'])
    expect(g).toContainEqual(['Nadia', 'Nadia Samir', 'Nadia Samir Hassan'])
    expect(g).toContainEqual(['Ahmed']) // could be Ahmed Ali or Ahmed Omar
    expect(g).toContainEqual(['Soliman', 'Tamer Soliman'])
    expect(groupsOf(['Iman', 'Ahmed Amin'])).toEqual([['Iman'], ['Ahmed Amin']]) // a short last name alone doesn't join
  })

  it('counts a first name with the full name in the ranking', () => {
    const n = nominations([sub({ best_managers: [{ name: 'Karim' }] }), sub({ best_managers: [{ name: 'Karim Fawzy' }] }), sub({ best_managers: [{ name: 'م. كريم فوزي' }] })])
    expect(n.managers).toHaveLength(1)
    expect(n.managers[0]).toMatchObject({ votes: 3, points: 9 })
  })
})

describe('answers: the same meaning in English or Arabic', () => {
  it('unifies department names in both languages', () => {
    const sales = answerGroup('Sales')
    for (const v of ['sales', 'مبيعات', 'المبيعات', 'قسم المبيعات', 'Sales department', 'ادارة المبيعات']) expect(answerGroup(v)).toEqual(sales)
    expect(sales.label).toBe('Sales')
    expect(answerGroup('الصيانة').label).toBe('Maintenance')
    expect(answerGroup('HR').label).toBe('HR & Legal')
  })

  it('counts an Arabic answer with the matching ready choice', () => {
    expect(answerGroup('تأخير التحصيل والمدفوعات')).toEqual(answerGroup('Late payments & collections'))
    const c = companyResults([
      sub({ company_problems: ['Late payments & collections'] }),
      sub({ company_problems: ['تأخير التحصيل والمدفوعات'] }),
      sub({ company_problems: ['late payments & collections '] }),
    ])
    expect(c.problems).toEqual([{ text: 'Late payments & collections', count: 3 }])
  })

  it('applies to the most-mentioned points too, and to manual merges', () => {
    expect(topMentions([{ text: 'Fast response' }, { text: 'سرعة في الرد' }])).toEqual([{ text: 'Fast response', count: 2 }])
    setMerges({ answers: { 'slow approvals': 'Too many signatures / approvals' } })
    expect(companyResults([sub({ company_problems: ['Slow approvals'] }), sub({ company_problems: ['Too many signatures / approvals'] })]).problems)
      .toEqual([{ text: 'Too many signatures / approvals', count: 2 }])
  })
})

describe('review groups', () => {
  it('shows which spellings were joined, joined groups first', () => {
    const g = groupVariants(['amr hakem', 'Amr Hakeem', 'عمرو حاكم', 'Mona', 'Mona'], 'names')
    expect(g[0]).toMatchObject({ count: 3, check: true })
    expect(g[0].variants.map((v) => v.text).sort()).toEqual(['Amr Hakeem', 'amr hakem', 'عمرو حاكم'].sort())
    expect(g[1]).toMatchObject({ label: 'Mona', count: 2, check: false })
  })
})
