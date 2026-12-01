// The demo cards may never drift from the saved PubChem records (src/lib/__fixtures__/).
// Each record is parsed with the app's own parser, and every value the demo card stores must be
// what the parser gives, with the same source. The only exceptions are the documented hand
// corrections in manual-corrections.ts: there the card keeps PubChem's value as `source_value`.
// The other way round too: a value the parser finds may not be missing from the demo card
// (that is how the GHS hazards went missing before, audit finding 1).
import { describe, expect, it } from 'vitest'
import demoCards from './demo-cards.json'
import { DEMO_FIXTURES } from './demo-fixtures.ts'
import { MANUAL_CORRECTIONS } from './manual-corrections.ts'
import { parseRecord } from '../lib/pubchem.ts'
import type { ChemicalCard, Field, FieldKey } from '../types/card.ts'

const raw = import.meta.glob<string>('../lib/__fixtures__/*.json', { query: '?raw', import: 'default', eager: true })
const cards = demoCards as ChemicalCard[]

// Everything about a value except when it was retrieved and whether it was approved.
const content = ({ retrieved_at: _r, status: _s, ...rest }: Field) => rest

it('every demo card has a saved record, and every listed record a demo card', () => {
  expect(cards.map((c) => c.id).sort()).toEqual(Object.keys(DEMO_FIXTURES).sort())
})

describe.each(cards.map((c) => [c.fields.name?.value, c] as const))('demo card %s', (_name, card) => {
  const record = JSON.parse(raw[`../lib/__fixtures__/${DEMO_FIXTURES[card.id]}.json`]).Record
  const parsed = parseRecord(record, '2026-01-01')
  const fixes = MANUAL_CORRECTIONS[card.cas?.value ?? ''] ?? {}

  it('belongs to the same PubChem record', () => {
    expect(card.pubchem_cid).toBe(parsed.cid)
    expect(content(card.cas!)).toEqual(content(parsed.cas!))
  })

  it('stores every value the parser finds, and nothing the parser does not find', () => {
    expect(Object.keys(card.fields).sort()).toEqual(Object.keys(parsed.fields).sort())
  })

  it('every stored value equals the parser output (including GHS)', () => {
    for (const [key, field] of Object.entries(card.fields) as [FieldKey, Field][]) {
      const fromRecord = parsed.fields[key]!
      const fix = fixes[key]
      if (fix) {
        // A documented hand correction: the corrected value, with PubChem's value kept beside it.
        expect(field.value, key).toBe(fix.value)
        expect(field.source_value, key).toBe(fromRecord.value)
        expect(field.origin, key).toBe('user')
      } else {
        expect(content(field), key).toEqual(content(fromRecord))
      }
    }
  })

  it('has the GHS hazards of the record', () => {
    expect(parsed.fields.ghs?.value).toBeTruthy()
    expect(card.fields.ghs?.value).toBe(parsed.fields.ghs?.value)
  })
})
