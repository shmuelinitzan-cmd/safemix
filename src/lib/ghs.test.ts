import { describe, expect, it } from 'vitest'
import { ghsStatements, parseRecord } from './pubchem.ts'
import { cardFromLookup } from './cards.ts'
import { cellsFor, ghsInsteadOfNfpa, toCsv } from './table.ts'
import { densityForCard, temperatureForCard, tidy, vapourPressureForCard } from './units.ts'
import iodoformJson from './__fixtures__/iodoform.json?raw'

// Minimal PubChem records shaped like the real PUG View answer. Test data only, used to check
// the parsing rule. Real and made-up data are never mixed in one record:
// - iodoformRecord() holds only text copied word for word from the saved iodoform record
//   (src/lib/__fixtures__/iodoform.json, CID 6374): the whole ECHA entry (reference 22) and the
//   whole NITE-CMC entry (reference 48), under iodoform's real title, CID and reference numbers.
// - madeUpRecord() is an invented test chemical ("MADE-UP test chemical", CID 0, made-up
//   reference numbers). Every line in it is a MADE_UP_... placeholder: not from any record and
//   not safety data about any chemical. It names the ECHA source only because the parsing rule
//   depends on that source name.
const swm = (lines: string[]) => ({ Value: { StringWithMarkup: lines.map((String) => ({ String })) } })
const ghsEntry = (ReferenceNumber: number, lines: string[]) => ({
  Name: 'GHS Hazard Statements',
  ReferenceNumber,
  ...swm(lines),
})

// Real: the whole ECHA entry (reference 22) of iodoform.json, word for word.
const IODOFORM_ECHA = [
  'H302 (> 99.9%): Harmful if swallowed [Warning Acute toxicity, oral]',
  'H312 (99.1%): Harmful in contact with skin [Warning Acute toxicity, dermal]',
  'H315 (99.9%): Causes skin irritation [Warning Skin corrosion/irritation]',
  'H319 (99.9%): Causes serious eye irritation [Warning Serious eye damage/eye irritation]',
  'H332 (99%): Harmful if inhaled [Warning Acute toxicity, inhalation]',
  'H335 (99.8%): May cause respiratory irritation [Warning Specific target organ toxicity, single exposure; Respiratory tract irritation]',
]
// Real: the whole NITE-CMC entry (reference 48) of iodoform.json, word for word.
const IODOFORM_NITE = [
  'H302: Harmful if swallowed [Warning Acute toxicity, oral]',
  'H312: Harmful in contact with skin [Warning Acute toxicity, dermal]',
  'H315: Causes skin irritation [Warning Skin corrosion/irritation]',
  'H319: Causes serious eye irritation [Warning Serious eye damage/eye irritation]',
  'H332: Harmful if inhaled [Warning Acute toxicity, inhalation]',
  'H336: May cause drowsiness or dizziness [Warning Specific target organ toxicity, single exposure; Narcotic effects]',
]
function iodoformRecord() {
  return {
    RecordNumber: 6374,
    RecordTitle: 'Iodoform',
    Reference: [
      { ReferenceNumber: 22, SourceName: 'European Chemicals Agency (ECHA)' },
      { ReferenceNumber: 48, SourceName: 'NITE-CMC' },
    ],
    Section: [
      { TOCHeading: 'GHS Classification', Information: [ghsEntry(22, IODOFORM_ECHA), ghsEntry(48, IODOFORM_NITE)] },
    ],
  }
}
// Made up: an invented chemical whose ECHA entry holds `ghsLines`.
function madeUpRecord(ghsLines: string[], extra: object[] = []) {
  return {
    RecordNumber: 0,
    RecordTitle: 'MADE-UP test chemical',
    Reference: [
      { ReferenceNumber: 1, SourceName: 'European Chemicals Agency (ECHA)' },
      { ReferenceNumber: 2, SourceName: 'MADE-UP source' },
    ],
    Section: [{ TOCHeading: 'GHS Classification', Information: [ghsEntry(1, ghsLines)] }, ...extra],
  }
}
const MADE_UP_MAJORITY = 'H319 (80%): MADE-UP majority statement [Warning MADE-UP class]'
const MADE_UP_MINORITY = 'H372 (20%): MADE-UP minority statement [Danger MADE-UP class]'

// The "real" entries above must stay exactly what the saved iodoform record has.
it("the iodoform entries are the saved record's entries, word for word", () => {
  const saved = JSON.parse(iodoformJson).Record
  const find = (list: any[] | undefined): any[] =>
    (list ?? []).flatMap((x) =>
      // eslint-disable-line @typescript-eslint/no-explicit-any
      [...(x.TOCHeading === 'GHS Classification' ? x.Information : []), ...find(x.Section)],
    )
  const entry = (ref: number) =>
    find(saved.Section)
      .find((i) => i.Name === 'GHS Hazard Statements' && i.ReferenceNumber === ref)
      .Value.StringWithMarkup.map((x: { String: string }) => x.String)
  expect(entry(22)).toEqual(IODOFORM_ECHA)
  expect(entry(48)).toEqual(IODOFORM_NITE)
  const ref = (n: number) =>
    saved.Reference.find((r: { ReferenceNumber: number }) => r.ReferenceNumber === n).SourceName
  expect([ref(22), ref(48)]).toEqual(['European Chemicals Agency (ECHA)', 'NITE-CMC'])
})

describe('GHS fallback for exposure columns', () => {
  it('uses the ECHA entry, and keeps every statement of the real iodoform entry (all at least 50%)', () => {
    const g = ghsStatements(iodoformRecord())!
    expect(g.info.ReferenceNumber).toBe(22)
    expect(g.statements.map((s) => s.code)).toEqual(['H302', 'H312', 'H315', 'H319', 'H332', 'H335'])
  })
  it('drops codes fewer than half of the notifiers reported', () => {
    const g = ghsStatements(madeUpRecord([MADE_UP_MAJORITY, MADE_UP_MINORITY]))!
    expect(g.statements.map((s) => s.text)).toEqual(['H319: MADE-UP majority statement'])
  })
  it('the note mentions notifiers only for the ECHA entry', () => {
    const f = parseRecord(iodoformRecord(), '2026-11-17').fields
    expect(f.ghs?.note).toContain('ECHA notifiers, or listed with no percentage')
    expect(f.exp_eyes?.note).toContain('ECHA notifiers')
  })
  it('without an ECHA entry, the note names the real source', () => {
    const r = iodoformRecord()
    r.Section[0].Information.splice(0, 1) // leaves only the NITE-CMC entry
    const f = parseRecord(r, '2026-11-17').fields
    expect(f.exp_inhalation?.value).toBe('H332: Harmful if inhaled; H336: May cause drowsiness or dizziness')
    for (const note of [f.ghs?.note, f.exp_inhalation?.note]) {
      expect(note).toContain('from NITE-CMC')
      expect(note).not.toContain('notifiers')
    }
  })
  it('sorts statements to routes, text copied without percentage or class', () => {
    const f = parseRecord(iodoformRecord(), '2026-11-17').fields
    expect(f.exp_eyes?.value).toBe('H319: Causes serious eye irritation')
    expect(f.exp_skin?.value).toBe('H312: Harmful in contact with skin; H315: Causes skin irritation')
    expect(f.exp_inhalation?.value).toBe('H332: Harmful if inhaled; H335: May cause respiratory irritation')
    expect(f.exp_ingestion?.value).toBe('H302: Harmful if swallowed')
    expect(f.exp_eyes?.upstream).toBe('European Chemicals Agency (ECHA)')
    expect(f.exp_eyes?.source_url).toContain('#section=GHS-Classification')
  })
  it('leaves a route empty when no kept statement belongs to it', () => {
    const MADE_UP_FLAMMABLE = 'H225 (100%): MADE-UP flammability statement [Danger MADE-UP class]'
    const f = parseRecord(madeUpRecord([MADE_UP_FLAMMABLE]), '2026-11-17').fields
    expect(f.exp_eyes).toBeUndefined()
    expect(f.exp_ingestion).toBeUndefined()
  })
  it('ICSC symptoms win over GHS when both exist', () => {
    const MADE_UP_SYMPTOMS = 'MADE-UP eye symptoms.'
    const icsc = {
      TOCHeading: 'Signs and Symptoms',
      Information: [{ Name: 'Eye Exposure', ReferenceNumber: 2, ...swm([MADE_UP_SYMPTOMS]) }],
    }
    expect(parseRecord(madeUpRecord([MADE_UP_MAJORITY], [icsc]), '2026-11-17').fields.exp_eyes?.value).toBe(
      MADE_UP_SYMPTOMS,
    )
  })
})

describe('display clean-up', () => {
  it('vapour pressure: picks the value closest to 20 °C', () => {
    expect(vapourPressureForCard('40 mmHg at 41 °F ; 80.1 mmHg at 68 °F (NTP, 1992)')).toEqual({
      shown: '80.1 mmHg at 68 °F',
      converted: '80.1 mmHg at 20 °C',
      from: '68 °F',
    })
  })
  it('vapour pressure: ICSC "kPa at 20 °C: 2 - 2.5" becomes a mmHg range', () => {
    expect(vapourPressureForCard('Vapor pressure, kPa at 20 °C: 2 - 2.5')).toEqual({
      shown: '2 - 2.5 kPa at 20 °C',
      converted: '15 - 18.8 mmHg at 20 °C',
      from: '2 - 2.5 kPa',
    })
  })
  it('tidies source notes', () => {
    expect(tidy('1 [mm Hg] @745 °C')).toBe('1 mmHg at 745 °C')
    expect(tidy('8.94 (NIOSH, 2024) - Denser than water; will sink')).toBe('8.94')
    expect(temperatureForCard('Boiling point: 111 °C in solution').shown).toBe('111 °C in solution')
  })
  it('density: °F measuring temperature converted, number untouched', () => {
    expect(densityForCard('4.008 at 68 °F (NTP, 1992) - Denser than water; will sink')).toEqual({
      shown: '4.008 at 68 °F',
      converted: '4.008 at 20 °C',
      from: '68 °F',
    })
  })
})

describe('GHS shown when there is no NFPA rating', () => {
  // Made up: placeholder lines, not from any record and not data about any chemical.
  const MADE_UP_NO_NFPA = [
    'H272 (97.4%): MADE-UP statement A [Danger MADE-UP class]',
    'H314 (99.9%): MADE-UP statement B [Danger MADE-UP class]',
    'H360 (12%): MADE-UP statement C [Danger MADE-UP class]',
  ]
  const r = parseRecord(madeUpRecord(MADE_UP_NO_NFPA), '2026-11-17')
  const card = cardFromLookup({ ...r, cid: 1 })
  it('stores the kept statements with the strongest signal word among them', () => {
    expect(r.fields.ghs?.value).toBe('Danger: H272: MADE-UP statement A · H314: MADE-UP statement B')
  })
  it('signal word comes only from kept statements', () => {
    const MADE_UP_MIXED = [
      'H315 (90%): MADE-UP statement D [Warning MADE-UP class]',
      'H350 (5%): MADE-UP statement E [Danger MADE-UP class]',
    ]
    const w = parseRecord(madeUpRecord(MADE_UP_MIXED), '2026-11-17')
    expect(w.fields.ghs?.value).toBe('Warning: H315: MADE-UP statement D')
  })
  it('merges the NFPA columns into one GHS cell, never NFPA numbers', () => {
    expect(ghsInsteadOfNfpa(card)).toMatch(/^GHS Danger: H272/)
    expect(cellsFor(card).fire).toBe('–')
    expect(toCsv([card]).split('\r\n')[1]).toContain('GHS Danger: H272')
  })
  it('a card WITH an NFPA rating keeps the NFPA columns', () => {
    const withNfpa = { ...card, fields: { ...card.fields, nfpa_health: { ...card.fields.ghs!, value: '3' } } }
    expect(ghsInsteadOfNfpa(withNfpa)).toBeUndefined()
  })
})
