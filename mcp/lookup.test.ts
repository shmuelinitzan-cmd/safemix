// Tests for the MCP tool's lookup. No network: `fetch` is replaced by a fake that serves the
// saved real PubChem records in src/lib/__fixtures__/ (see fixtures.test.ts), or placeholder
// records ("T", CID 1) that are not chemical data.
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cardFromLookup } from '../src/lib/cards.ts'
import { ghsSignal, ghsStatements, parseRecord } from '../src/lib/pubchem.ts'
import { cellsFor, temperatureCell } from '../src/lib/table.ts'
import { NO_DATA_LABEL } from '../src/types/card.ts'
import { lookupChemical, NOT_A_CARD_FIELD, type GhsValue, type LookupResult } from './lookup.ts'

/* eslint-disable @typescript-eslint/no-explicit-any */
const DATE = '2026-01-01'
const fixture = (name: string): any =>
  JSON.parse(readFileSync(new URL(`../src/lib/__fixtures__/${name}.json`, import.meta.url), 'utf8')).Record

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
type Answer = () => Response
function fakeNetwork(answers: { cid?: Answer; record?: Answer }) {
  const mock = vi.fn(async (url: string | URL | Request) => {
    const u = String(url)
    if (u.includes('/cids/JSON')) return answers.cid!()
    if (u.includes('/pug_view/')) return answers.record!()
    throw new Error(`unexpected request: ${u}`)
  })
  vi.stubGlobal('fetch', mock)
  return mock
}
const serve = (record: any, cids: number[] = [record.RecordNumber]) =>
  fakeNetwork({ cid: () => json({ IdentifierList: { CID: cids } }), record: () => json({ Record: record }) })

const found = (r: LookupResult) => {
  if (r.status !== 'found') throw new Error(`expected found, got ${r.status}: ${r.message}`)
  return r
}

afterEach(() => vi.unstubAllGlobals())

describe('found: the tool shows what the app shows', () => {
  it('acetone: every value equals the experiment-table text for the same card', async () => {
    const record = fixture('acetone')
    serve(record)
    const r = found(await lookupChemical('  acetone ', DATE))
    const card = cardFromLookup(parseRecord(record, DATE))
    const cells = cellsFor(card)
    const v = r.values

    expect(r.query).toBe('acetone')
    expect(r.lookup_date).toBe(DATE)
    expect(r.pubchem).toEqual({
      cid: 180,
      url: 'https://pubchem.ncbi.nlm.nih.gov/compound/180',
      matches: 1,
      match_note: null,
    })
    expect(v.name.shown).toBe(cells.name)
    expect(v.formula.shown).toBe(cells.formula)
    expect(v.mw.shown).toBe(cells.mw)
    expect(`BP: ${v.boiling_point.shown}\nMP: ${v.melting_point.shown}`).toBe(cells.bpmp)
    expect(v.boiling_point.shown).toBe(temperatureCell(card, 'bp'))
    expect(v.density.shown).toBe(cells.density)
    expect(v.vapour_pressure.shown).toBe(cells.vp)
    expect(v.waste_container.shown).toBe(cells.waste)
    expect([v.nfpa_fire.shown, v.nfpa_health.shown, v.nfpa_reactivity.shown]).toEqual([
      cells.fire,
      cells.health,
      cells.reactivity,
    ])
    expect([
      v.exposure_eyes.shown,
      v.exposure_skin.shown,
      v.exposure_inhalation.shown,
      v.exposure_ingestion.shown,
    ]).toEqual([cells.eyes, cells.skin, cells.inhalation, cells.ingestion])
  })

  it('acetone: each value carries the stored value, its source, link and the lookup date', async () => {
    const record = fixture('acetone')
    serve(record)
    const r = found(await lookupChemical('acetone', DATE))
    const parsed = parseRecord(record, DATE)
    for (const [key, out] of [
      ['bp', 'boiling_point'],
      ['density', 'density'],
      ['vapor_pressure', 'vapour_pressure'],
      ['nfpa_fire', 'nfpa_fire'],
    ] as const) {
      const value = r.values[out]
      expect(value.stored_value).toBe(parsed.fields[key]!.value)
      expect(value.source).toMatch(/^PubChem/)
      expect(value.source_url).toBe(parsed.fields[key]!.source_url)
      expect(value.retrieved_at).toBe(DATE)
      expect(value.not_verified).toBe(false)
    }
    expect(r.values.waste_container.source).toBe('Rule in SafeMix')
    expect(r.values.waste_container.detail).toContain('Rule-based suggestion')
    expect(r.cas).toMatchObject({ value: '67-64-1', retrieved_at: DATE })
  })

  it('a value with no data reads "No data from approved sources" and nothing else', async () => {
    serve(fixture('acetone'))
    const r = found(await lookupChemical('acetone', DATE))
    expect(r.values.nfpa_special).toEqual({ shown: NO_DATA_LABEL })
  })

  it("iodoform (no NFPA rating): no NFPA values; GHS codes and signal word follow the card's rule", async () => {
    const record = fixture('iodoform')
    serve(record)
    const r = found(await lookupChemical('iodoform', DATE))
    for (const k of ['nfpa_fire', 'nfpa_health', 'nfpa_reactivity', 'nfpa_special'])
      expect(r.values[k]).toEqual({ shown: NO_DATA_LABEL })
    const ghs = r.values.ghs as GhsValue
    const statements = ghsStatements(record)!.statements
    expect(ghs.shown).toMatch(/^GHS /)
    expect(ghs.signal_word).toBe(ghsSignal(statements) ?? null)
    expect(ghs.h_codes).toEqual([...new Set(statements.flatMap((s) => s.codes))])
    expect(ghs.h_codes!.length).toBeGreaterThan(0)
  })

  it('ethanol: the GHS summary alone, and the other GHS listings as their own value, in full', async () => {
    serve(fixture('ethanol'))
    const r = found(await lookupChemical('ethanol', DATE))
    expect(r.values.ghs.shown).toBe('GHS Danger: H225: Highly Flammable liquid and vapor')
    expect(r.values.ghs_other_listings).toMatchObject({
      shown:
        'Other GHS listings in PubChem add: H315, H319, H320, H335, H336, H340, H350, H360, H372, H373, H412. Check the full SDS.',
      stored_value: 'H315, H319, H320, H335, H336, H340, H350, H360, H372, H373, H412',
      not_verified: false,
      retrieved_at: DATE,
    })
  })

  it('flash point is listed as not a card field and never given a value', async () => {
    serve(fixture('acetone'))
    const r = found(await lookupChemical('acetone', DATE))
    expect(r.not_card_fields).toEqual({ flash_point: NOT_A_CARD_FIELD })
    expect(Object.keys(r.values).some((k) => /flash/i.test(k))).toBe(false)
  })
})

describe('Not verified exactly where the app shows it', () => {
  it('an NFPA rating SafeMix cannot read is Not verified; the other values are not', async () => {
    serve({
      RecordNumber: 1,
      RecordTitle: 'T',
      Reference: [],
      Section: [
        {
          TOCHeading: 'Molecular Formula',
          Information: [{ ReferenceNumber: 1, Value: { StringWithMarkup: [{ String: 'C' }] } }],
        },
        {
          TOCHeading: 'NFPA Hazard Classification',
          Information: [
            { ReferenceNumber: 1, Name: 'NFPA Fire Rating', Value: { StringWithMarkup: [{ String: '1-2' }] } },
          ],
        },
      ],
    })
    const r = found(await lookupChemical('t', DATE))
    expect(r.values.nfpa_fire.not_verified).toBe(true)
    expect(r.values.nfpa_fire.shown).toMatch(/\(Not verified\)$/)
    expect(r.values.nfpa_fire.stored_value).toBe('1-2')
    const others = Object.entries(r.values).filter(([k]) => k !== 'nfpa_fire')
    for (const [, v] of others) expect(v.not_verified ?? false).toBe(false)
    for (const [, v] of others) expect(v.shown).not.toContain('Not verified')
  })
})

describe('several matches', () => {
  it('uses the first CID, like the app, and says how many there were', async () => {
    const mock = serve(fixture('acetone'), [180, 999])
    const r = found(await lookupChemical('acetone', DATE))
    expect(r.pubchem.cid).toBe(180)
    expect(r.pubchem.matches).toBe(2)
    expect(r.pubchem.match_note).toBe('PubChem returned 2 matches; this is the first, CID 180 (the app does the same).')
    expect(mock.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('/pug_view/'))).toEqual([
      'https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/180/JSON',
    ])
  })
})

describe('not found vs PubChem unavailable (issue #3)', () => {
  it.each([
    ['404', () => json({}, 404)],
    ['an empty CID list', () => json({ IdentifierList: { CID: [] } })],
  ])('%s: not found, no values, no guess', async (_, cid) => {
    const mock = fakeNetwork({ cid })
    const r = await lookupChemical('xyzzy', DATE)
    expect(r.status).toBe('not_found')
    expect(r).not.toHaveProperty('values')
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['503 on the name search', { cid: () => json({}, 503) }],
    ['429 on the name search', { cid: () => json({}, 429) }],
    ['500 on the record', { cid: () => json({ IdentifierList: { CID: [1] } }), record: () => json({}, 500) }],
    ['a name answer that is not JSON', { cid: () => new Response('<html>busy</html>') }],
  ])('%s: unavailable, never "not found"', async (_, answers) => {
    fakeNetwork(answers)
    const r = await lookupChemical('acetone', DATE)
    expect(r.status).toBe('unavailable')
    expect(r).toMatchObject({ message: expect.stringMatching(/^PubChem unavailable/) })
    expect(r).not.toHaveProperty('values')
  })

  it('no connection: unavailable', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    const r = await lookupChemical('acetone', DATE)
    expect(r.status).toBe('unavailable')
    expect(r).toMatchObject({ message: expect.stringContaining('fetch failed') })
  })

  it('an incomplete record is an error, not a card', async () => {
    fakeNetwork({
      cid: () => json({ IdentifierList: { CID: [1] } }),
      record: () => json({ Record: { RecordNumber: 1 } }),
    })
    const r = await lookupChemical('acetone', DATE)
    expect(r.status).toBe('error')
    expect(r).not.toHaveProperty('values')
  })
})
