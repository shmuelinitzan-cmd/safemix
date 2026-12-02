// "Other GHS listings": hazard codes that only OTHER GHS entries of a PubChem record list.
// Real and made-up data are never mixed in one record:
// - madeUp() is an invented test chemical ("MADE-UP test chemical", CID 0, made-up reference
//   numbers). Every code in it is a test input only: not safety data about any chemical. It names
//   the ECHA source only because the parsing rule depends on that source name.
// - The ethanol checks read the saved PubChem record (src/lib/__fixtures__/ethanol.json) and the
//   demo cards made from it; the expected codes are the ones that record lists.
import { describe, expect, it } from 'vitest'
import demo from '../data/demo-cards.json'
import type { ChemicalCard } from '../types/card.ts'
import { otherGhsCodes, parseRecord } from './pubchem.ts'
import { cardFromLookup } from './cards.ts'
import { ghsBesideNfpa, ghsInsteadOfNfpa, otherGhsText, sourceRows, toCsv } from './table.ts'
import { buildExperimentPdf } from './pdf.ts'
import ethanolJson from './__fixtures__/ethanol.json?raw'

const ECHA = 'European Chemicals Agency (ECHA)'
const entry = (ReferenceNumber: number, lines: string[]) => ({
  Name: 'GHS Hazard Statements',
  ReferenceNumber,
  Value: { StringWithMarkup: lines.map((String) => ({ String })) },
})
function madeUp(...entries: [source: string, lines: string[]][]) {
  return {
    RecordNumber: 0,
    RecordTitle: 'MADE-UP test chemical',
    Reference: entries.map(([SourceName], i) => ({ ReferenceNumber: 900 + i, SourceName })),
    Section: [{ TOCHeading: 'GHS Classification', Information: entries.map(([, lines], i) => entry(900 + i, lines)) }],
  }
}
const line = (code: string, share = '') => `${code}${share}: MADE-UP statement [Warning MADE-UP class]`
const other = (record: object) => parseRecord(record, '2026-01-01').fields.ghs_other

describe('which codes count (made-up records)', () => {
  it('one GHS entry only: no other-listings line', () =>
    expect(other(madeUp([ECHA, [line('H225', ' (100%)')]]))).toBeUndefined())

  it('a code already in the GHS summary is not repeated', () =>
    expect(other(madeUp([ECHA, [line('H225', ' (100%)')]], ['Other Agency (OA)', [line('H225')]]))).toBeUndefined())

  it('lists the extra codes once, sorted by number, with EUH codes last', () => {
    const r = madeUp(
      [ECHA, [line('H225', ' (100%)')]],
      ['Other Agency (OA)', [line('EUH066'), line('H372'), line('H302'), line('H350')]],
      ['Second Agency (SA)', [line('H350'), line('H360FD')]],
    )
    expect(other(r)?.value).toBe('H302, H350, H360FD, H372, EUH066')
  })

  it('splits a combined code into single codes', () =>
    expect(other(madeUp([ECHA, [line('H225', ' (100%)')]], ['Other Agency (OA)', [line('H302+H332')]]))?.value).toBe(
      'H302, H332',
    ))

  it('counts a code in another entry whatever its share', () =>
    expect(other(madeUp([ECHA, [line('H225', ' (100%)')]], [ECHA, [line('H319', ' (10%)')]]))?.value).toBe('H319'))

  it('does not count a code the summary entry lists under half (the 50% rule stays) ...', () =>
    expect(other(madeUp([ECHA, [line('H225', ' (100%)'), line('H319', ' (37.7%)')]]))).toBeUndefined())

  it('... but does when another entry lists it', () =>
    expect(
      other(madeUp([ECHA, [line('H225', ' (100%)'), line('H319', ' (37.7%)')]], ['Other Agency (OA)', [line('H319')]]))
        ?.value,
    ).toBe('H319'))

  it('still lists codes when the summary says "Not classified"', () =>
    expect(other(madeUp([ECHA, ['Not Classified']], ['Other Agency (OA)', [line('H350')]]))?.value).toBe('H350'))

  it('names which source listed which code, and keeps PubChem as the source', () => {
    const f = other(
      madeUp(
        [ECHA, [line('H225', ' (100%)')]],
        ['Other Agency (OA)', [line('H350')]],
        ['Second Agency (SA)', [line('H350'), line('H372')]],
      ),
    )!
    expect(f).toMatchObject({ source: 'pubchem', origin: 'source', status: 'pending', retrieved_at: '2026-01-01' })
    expect(f.upstream).toBe('Other Agency (OA); Second Agency (SA)')
    expect(f.note).toContain('Other Agency (OA): H350; Second Agency (SA): H350, H372.')
    expect(f.source_url).toBe('https://pubchem.ncbi.nlm.nih.gov/compound/0#section=GHS-Classification')
  })
})

describe('ethanol (saved PubChem record and demo card)', () => {
  const record = JSON.parse(ethanolJson).Record
  const ETHANOL_OTHER = 'H315, H319, H320, H335, H336, H340, H350, H360, H372, H373, H412'
  it('the record gives exactly these extra codes', () =>
    expect(otherGhsCodes(record)?.codes.join(', ')).toBe(ETHANOL_OTHER))
  it('the demo card carries the same line', () => {
    const card = (demo as unknown as ChemicalCard[]).find((c) => c.id === 'cas-64-17-5')!
    expect(card.fields.ghs_other?.value).toBe(ETHANOL_OTHER)
    expect(card.fields.ghs?.value).toBe('Danger: H225: Highly Flammable liquid and vapor')
  })
})

describe('no demo card repeats a summary code in the other-listings line', () => {
  for (const card of demo as unknown as ChemicalCard[])
    it(card.fields.name!.value, () => {
      for (const code of card.fields.ghs_other?.value.split(', ') ?? [])
        expect(card.fields.ghs!.value).not.toMatch(new RegExp(`(?<![A-Za-z0-9])${code}(?![0-9A-Za-z])`))
    })
})

// The line is never shortened: the serious codes sort to the END, so a cut would hide them.
describe('the other-listings line is shown in full everywhere', () => {
  const cards = demo as unknown as ChemicalCard[]
  const ethanol = cards.find((c) => c.id === 'cas-64-17-5')!
  const SENTENCE =
    'Other GHS listings in PubChem add: H315, H319, H320, H335, H336, H340, H350, H360, H372, H373, H412. Check the full SDS.'

  // A made-up card with a very long line (60 codes), to check that length never cuts it.
  const many = Array.from({ length: 60 }, (_, i) => `H${300 + i}`)
  const long = cardFromLookup(
    parseRecord(
      madeUp([ECHA, [line('H225', ' (100%)')]], ['Other Agency (OA)', many.map((c) => line(c))]),
      '2026-01-01',
    ),
  )

  it('experiment table and PDF cell: under the NFPA ratings, on its own line', () =>
    expect(ghsBesideNfpa(ethanol)!.split('\n')).toEqual([
      'GHS Danger: H225: Highly Flammable liquid and vapor',
      SENTENCE,
    ]))

  it('experiment table and PDF cell: in place of the NFPA columns, every one of 60 codes', () => {
    const cell = ghsInsteadOfNfpa(long)!
    expect(cell.split('\n')[1]).toBe(`Other GHS listings in PubChem add: ${many.join(', ')}. Check the full SDS.`)
  })

  it('CSV: its own column, whole', () => {
    const csv = toCsv([ethanol, long])
    const [header, ethanolRow, longRow] = csv.replace('﻿', '').trim().split('\r\n')
    expect(header.endsWith(',GHS hazards,Other GHS listings')).toBe(true)
    expect(ethanolRow.endsWith(`,GHS Danger: H225: Highly Flammable liquid and vapor,"${SENTENCE}"`)).toBe(true)
    expect(longRow).toContain(`${many.join(', ')}. Check the full SDS.`)
  })

  it('PDF: the whole sentence is in the table, wrapped over lines, and the sources page names it', async () => {
    const pdf = new TextDecoder('latin1').decode(await buildExperimentPdf('T', [ethanol, long], '2026-12-02'))
    const text = [...pdf.matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1]).join(' ')
    expect(text.replace(/\s+/g, ' ')).toContain(SENTENCE)
    expect(text.replace(/\s+/g, ' ')).toContain(`${many.join(', ')}. Check the full SDS.`)
    expect(sourceRows([ethanol]).find((r) => r.field === 'Other GHS listings')?.value).toBe(
      ethanol.fields.ghs_other!.value,
    )
  })

  it('a card with no other listings gets no line', () => {
    const { ghs_other: _o, ...fields } = ethanol.fields
    const plain = { ...ethanol, fields }
    expect(otherGhsText(plain)).toBeUndefined()
    expect(ghsBesideNfpa(plain)).toBe('GHS Danger: H225: Highly Flammable liquid and vapor')
  })
})
