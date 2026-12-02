// Browser storage (IndexedDB via Dexie). Cards stay on this computer; no server.
import Dexie, { type Table } from 'dexie'
import type { ChemicalCard } from '../types/card.ts'
import type { Experiment } from '../types/experiment.ts'
import demoCards from '../data/demo-cards.json'

class SafeMixDB extends Dexie {
  cards!: Table<ChemicalCard, string>
  meta!: Table<{ key: string; value: string }, string>
  experiments!: Table<Experiment, string>
  constructor(name = 'safemix') {
    super(name)
    this.version(1).stores({ cards: 'id', meta: 'key' })
    // v2 adds saved experiments; existing cards are kept.
    this.version(2).stores({ cards: 'id', meta: 'key', experiments: 'id' })
  }
}

export const db = new SafeMixDB()

// Demo cards are added once, on first start. Deleting one later keeps it deleted.
export async function seedDemo(target: SafeMixDB = db, cards: ChemicalCard[] = demoCards as ChemicalCard[]) {
  await markStoredDemoCards(target, cards)
  if (await target.meta.get('demo_seeded')) return false
  await target.cards.bulkPut(cards)
  await target.meta.put({ key: 'demo_seeded', value: new Date().toISOString() })
  return true
}

// Browsers that loaded the demo cards earlier get the "not verified" marks too. Only the mark
// is added: stored values are not touched, and deleted cards are not brought back.
async function markStoredDemoCards(target: SafeMixDB, cards: ChemicalCard[]) {
  for (const demo of cards) {
    if (!demo.not_verified) continue
    await target.cards
      .where('id')
      .equals(demo.id)
      .modify((c) => {
        c.not_verified = demo.not_verified
      })
  }
  await addStoredDemoField(target, cards, 'ghs', 'demo_ghs_added')
  await addStoredDemoField(target, cards, 'ghs_other', 'demo_ghs_other_added')
}

// The demo cards had no GHS hazards before 2026-12-01. Browsers that loaded them earlier get the
// GHS line added, once: only to a stored demo card that has none, as "pending" (to be approved
// on the card), with nothing else changed. Done once, so a GHS line the user removes later stays
// removed. Deleted cards are not brought back.
// The "Other GHS listings" line (2026-12-02) is added the same way, once, with its own key.
async function addStoredDemoField(target: SafeMixDB, cards: ChemicalCard[], key: 'ghs' | 'ghs_other', metaKey: string) {
  if (await target.meta.get(metaKey)) return
  for (const demo of cards) {
    const value = demo.fields[key]
    if (!value) continue
    await target.cards
      .where('id')
      .equals(demo.id)
      .modify((c) => {
        if (!c.fields[key]) c.fields[key] = { ...value, status: 'pending' }
      })
  }
  await target.meta.put({ key: metaKey, value: new Date().toISOString() })
}

export { SafeMixDB }
