// Fills the `ghs` field of the demo cards from the saved PubChem records in
// src/lib/__fixtures__/, through the app's own parser (parseRecord). Nothing is typed by hand.
// Only `ghs` is written; every other value on the cards is left as it is.
// The GHS value keeps the record's retrieval date and stays "pending" until Nitzan approves it.
// Usage: node scripts/add-demo-ghs.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { parseRecord } from '../src/lib/pubchem.ts'
import { FIELD_KEYS, type ChemicalCard } from '../src/types/card.ts'
import { DEMO_FIXTURES } from '../src/data/demo-fixtures.ts'

const path = 'src/data/demo-cards.json'
const cards: ChemicalCard[] = JSON.parse(readFileSync(path, 'utf8'))

for (const card of cards) {
  const name = DEMO_FIXTURES[card.id]
  if (!name) throw new Error(`No saved record for demo card ${card.id}`)
  const note = readFileSync(`src/lib/__fixtures__/${name}.source.txt`, 'utf8')
  const retrieved = /^Retrieved: (\d{4}-\d{2}-\d{2})$/m.exec(note)?.[1]
  if (!retrieved) throw new Error(`No retrieval date in ${name}.source.txt`)
  const record = JSON.parse(readFileSync(`src/lib/__fixtures__/${name}.json`, 'utf8')).Record
  if (record.RecordNumber !== card.pubchem_cid)
    throw new Error(`${name}: CID ${record.RecordNumber} is not the card's ${card.pubchem_cid}`)
  const ghs = parseRecord(record, retrieved).fields.ghs
  const fields: ChemicalCard['fields'] = {}
  for (const k of FIELD_KEYS) {
    const f = k === 'ghs' ? ghs : card.fields[k]
    if (f) fields[k] = f
  }
  card.fields = fields
  console.log(`${card.fields.name?.value}: ${ghs ? ghs.value : '(no GHS statements in the record)'}`)
}

writeFileSync(path, JSON.stringify(cards, null, 1) + '\n')
