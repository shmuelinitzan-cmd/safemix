import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { SafeMixDB, seedDemo } from './db.ts'
import demo from '../data/demo-cards.json'
import type { ChemicalCard } from '../types/card.ts'
import { approveCard, editField, matches } from './cards.ts'
import { cellsFor, toCsv } from './table.ts'
import { exportLibrary, parseLibraryFile } from './library-io.ts'

describe('storage', () => {
  it('seeds the 5 demo cards once', async () => {
    const d = new SafeMixDB('test-seed')
    expect(await seedDemo(d)).toBe(true)
    expect(await d.cards.count()).toBe(5)
    await d.cards.delete('cas-67-64-1')
    expect(await seedDemo(d)).toBe(false) // a deleted demo card is not brought back
    expect(await d.cards.count()).toBe(4)
  })
})

describe('GHS line on demo cards stored before 2026-12-01', () => {
  const cards = demo as unknown as ChemicalCard[]
  const withoutGhs = (c: ChemicalCard): ChemicalCard => {
    const { ghs: _ghs, ...fields } = c.fields
    return { ...c, fields }
  }
  // A browser that loaded the demo cards before they had GHS: old cards stored, no marker yet.
  async function oldBrowser(name: string, stored = cards.map(withoutGhs)) {
    const d = new SafeMixDB(name)
    await d.cards.bulkPut(stored)
    await d.meta.put({ key: 'demo_seeded', value: '2026-11-20T00:00:00.000Z' })
    return d
  }
  it('every demo card has a GHS line to add', () => expect(cards.every((c) => c.fields.ghs)).toBe(true))
  it('adds the GHS line, pending, and changes nothing else', async () => {
    const d = await oldBrowser('test-ghs-add')
    expect(await seedDemo(d)).toBe(false)
    for (const c of cards) {
      const stored = (await d.cards.get(c.id))!
      expect(stored.fields.ghs).toEqual({ ...c.fields.ghs, status: 'pending' })
      expect(withoutGhs(stored)).toEqual(withoutGhs(c))
    }
  })
  it('leaves a stored GHS line as it is', async () => {
    const own = { ...cards[0].fields.ghs!, value: 'TEST', status: 'approved' as const }
    const d = await oldBrowser(
      'test-ghs-keep',
      cards.map((c, i) => (i === 0 ? { ...c, fields: { ...c.fields, ghs: own } } : withoutGhs(c))),
    )
    await seedDemo(d)
    expect((await d.cards.get(cards[0].id))!.fields.ghs).toEqual(own)
  })
  it('adds it only once: a GHS line removed later stays removed', async () => {
    const d = await oldBrowser('test-ghs-once')
    await seedDemo(d)
    await d.cards.update(cards[0].id, withoutGhs((await d.cards.get(cards[0].id))!))
    await seedDemo(d)
    expect((await d.cards.get(cards[0].id))!.fields.ghs).toBeUndefined()
  })
  it('does not bring back a deleted card', async () => {
    const d = await oldBrowser('test-ghs-deleted', cards.slice(1).map(withoutGhs))
    await seedDemo(d)
    expect(await d.cards.get(cards[0].id)).toBeUndefined()
  })
})

describe('"Other GHS listings" line on demo cards stored before 2026-12-02', () => {
  const cards = demo as unknown as ChemicalCard[]
  const withoutOther = (c: ChemicalCard): ChemicalCard => {
    const { ghs_other: _other, ...fields } = c.fields
    return { ...c, fields }
  }
  // A browser that already got the GHS line (2026-12-01) but not the other-listings line.
  async function oldBrowser(name: string, stored = cards.map(withoutOther)) {
    const d = new SafeMixDB(name)
    await d.cards.bulkPut(stored)
    await d.meta.put({ key: 'demo_seeded', value: '2026-11-20T00:00:00.000Z' })
    await d.meta.put({ key: 'demo_ghs_added', value: '2026-12-01T00:00:00.000Z' })
    return d
  }
  it('adds the line, pending, and changes nothing else', async () => {
    const d = await oldBrowser('test-ghs-other-add')
    await seedDemo(d)
    for (const c of cards) {
      const stored = (await d.cards.get(c.id))!
      expect(stored.fields.ghs_other).toEqual(c.fields.ghs_other && { ...c.fields.ghs_other, status: 'pending' })
      expect(withoutOther(stored)).toEqual(withoutOther(c))
    }
  })
  it('adds it only once: a line removed later stays removed', async () => {
    const d = await oldBrowser('test-ghs-other-once')
    await seedDemo(d)
    await d.cards.update(cards[0].id, withoutOther((await d.cards.get(cards[0].id))!))
    await seedDemo(d)
    expect((await d.cards.get(cards[0].id))!.fields.ghs_other).toBeUndefined()
  })
  it('does not bring back a deleted card', async () => {
    const d = await oldBrowser('test-ghs-other-deleted', cards.slice(1).map(withoutOther))
    await seedDemo(d)
    expect(await d.cards.get(cards[0].id)).toBeUndefined()
  })
})

describe('"not verified" mark', () => {
  const cards = demo as unknown as ChemicalCard[]
  const peroxide = cards.find((c) => c.cas?.value === '7722-84-1')!
  it('is on the hydrogen peroxide demo card only', () => {
    expect(cards.filter((c) => c.not_verified).map((c) => c.id)).toEqual([peroxide.id])
    expect(peroxide.not_verified).toBe('Concentration not verified')
  })
  it('is added to a card stored before the mark existed, without changing its values', async () => {
    const d = new SafeMixDB('test-mark')
    await seedDemo(
      d,
      cards.map((c) => ({ ...c, not_verified: undefined })),
    )
    await seedDemo(d)
    expect(await d.cards.get(peroxide.id)).toEqual(peroxide)
  })
  it('does not bring back a deleted card', async () => {
    const d = new SafeMixDB('test-mark-deleted')
    await seedDemo(d)
    await d.cards.delete(peroxide.id)
    await seedDemo(d)
    expect(await d.cards.get(peroxide.id)).toBeUndefined()
  })
  it('stays through approval, tables and library export / import', () => {
    expect(approveCard(peroxide).not_verified).toBe(peroxide.not_verified)
    expect(cellsFor(peroxide).name).toContain('Concentration not verified')
    expect(toCsv([peroxide])).toContain('Concentration not verified')
    expect(parseLibraryFile(exportLibrary([peroxide], [])).cards[0].not_verified).toBe(peroxide.not_verified)
  })
})

describe('demo cards', () => {
  const cards = demo as unknown as ChemicalCard[]
  const acetone = cards.find((c) => c.cas?.value === '67-64-1')!
  it('has the 5 chosen chemicals', () => {
    expect(cards.map((c) => c.cas?.value).sort()).toEqual(['1310-73-2', '64-17-5', '64-19-7', '67-64-1', '7722-84-1'])
  })
  it('keeps the manual acetone density correction with the PubChem value', () => {
    const f = acetone.fields.density!
    expect(f.value).toBe('0.7902 g/cm³ at 20 °C')
    expect(f.origin).toBe('user')
    expect(f.source_value).toBe('0.7845 g/cu cm at 20 °C')
    expect(f.note).toContain('CRC Handbook 107th ed.')
  })
  it('leaves empty special-hazard fields empty', () => {
    expect(acetone.fields.nfpa_special).toBeUndefined()
  })
  it('keeps the waste container pending', () => {
    for (const c of cards) expect(c.fields.waste_container?.status).toBe('pending')
  })
})

describe('card helpers', () => {
  const card = (demo as unknown as ChemicalCard[])[0]
  it('editing marks a value as user-set and keeps what the source said', () => {
    const e = editField(card, 'bp', '57 °C')
    expect(e.fields.bp).toMatchObject({
      value: '57 °C',
      origin: 'user',
      status: 'pending',
      source_value: card.fields.bp!.value,
    })
  })
  it('emptying a field removes it', () => expect(editField(card, 'bp', '  ').fields.bp).toBeUndefined())
  it('approve accepts everything on the card', () => {
    const a = approveCard(editField(card, 'bp', '57 °C'))
    expect(Object.values(a.fields).every((f) => f!.status === 'approved')).toBe(true)
  })
  it('search matches name, formula and CAS', () => {
    expect(matches(card, 'aceto')).toBe(true)
    expect(matches(card, 'c3h6o')).toBe(true)
    expect(matches(card, '67-64')).toBe(true)
    expect(matches(card, 'zzz')).toBe(false)
  })
})
