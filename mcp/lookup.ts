// The lookup behind the MCP tool `lookup_chemical`. It runs the SAME steps as the app's search
// (src/App.tsx: lookup -> cardFromLookup) and reads every value back through the SAME code the
// experiment table and the PDF sources pages use. Nothing here reads PubChem text itself, and
// nothing is filled in: a value the app has no data for comes back as "No data from approved
// sources". No AI is involved.
import { cardFromLookup } from '../src/lib/cards.ts'
import { isNotVerified } from '../src/lib/provenance.ts'
import {
  fetchCids,
  fetchRecord,
  ghsSignal,
  ghsStatements,
  parseRecord,
  PubChemNotFoundError,
  PubChemUnavailableError,
} from '../src/lib/pubchem.ts'
import {
  cellsFor,
  EMPTY_CELL,
  FOOTNOTES,
  ghsSummaryText,
  otherGhsText,
  sourceRows,
  temperatureCell,
} from '../src/lib/table.ts'
import { FIELD_LABELS, NO_DATA_LABEL, type ChemicalCard, type FieldKey } from '../src/types/card.ts'

export interface Value {
  shown: string // exactly as the experiment table shows it, incl. " (Not verified)" and conversions
  // The value as saved on the card: the source's text for most fields; for GHS, the kept statements
  // joined by the card's rule; for the waste container, the rule's suggestion.
  stored_value?: string
  not_verified?: boolean // the app's own rule (src/lib/provenance.ts)
  source?: string // as on the PDF sources page
  detail?: string // citation or note, as on the PDF sources page
  source_url?: string
  retrieved_at?: string
}
export interface GhsValue extends Value {
  signal_word?: 'Danger' | 'Warning' | null
  h_codes?: string[]
}

export type LookupResult =
  | {
      status: 'found'
      query: string
      lookup_date: string
      pubchem: { cid: number; url: string; matches: number; match_note: string | null }
      cas: { value: string; source_url: string; via?: string; retrieved_at: string } | null
      values: Record<string, Value>
      not_card_fields: { flash_point: string }
      table_legend: string[]
    }
  | { status: 'not_found' | 'unavailable' | 'error'; query: string; message: string }

// Output name for each card field, in card order.
const OUTPUT_NAMES: Record<FieldKey, string> = {
  name: 'name',
  formula: 'formula',
  mw: 'mw',
  bp: 'boiling_point',
  mp: 'melting_point',
  density: 'density',
  vapor_pressure: 'vapour_pressure',
  waste_container: 'waste_container',
  nfpa_fire: 'nfpa_fire',
  nfpa_health: 'nfpa_health',
  nfpa_reactivity: 'nfpa_reactivity',
  nfpa_special: 'nfpa_special',
  ghs: 'ghs',
  ghs_other: 'ghs_other_listings',
  exp_eyes: 'exposure_eyes',
  exp_skin: 'exposure_skin',
  exp_inhalation: 'exposure_inhalation',
  exp_ingestion: 'exposure_ingestion',
}

export const NOT_A_CARD_FIELD = 'Not a SafeMix card field'
export const NO_OTHER_GHS_CODES = 'No other GHS entry in the record adds a hazard code'

// The table text for one field (the table joins BP and MP in one cell; here they are separate).
function shownFor(card: ChemicalCard, key: FieldKey, cells: Record<string, string>): string {
  switch (key) {
    case 'bp':
    case 'mp':
      return temperatureCell(card, key)
    case 'vapor_pressure':
      return cells.vp
    case 'waste_container':
      return cells.waste
    case 'nfpa_fire':
      return cells.fire
    case 'nfpa_health':
      return cells.health
    case 'nfpa_reactivity':
      return cells.reactivity
    case 'nfpa_special':
      return cells.special
    case 'ghs':
      return ghsSummaryText(card) ?? EMPTY_CELL
    case 'ghs_other':
      return otherGhsText(card) ?? EMPTY_CELL
    case 'exp_eyes':
      return cells.eyes
    case 'exp_skin':
      return cells.skin
    case 'exp_inhalation':
      return cells.inhalation
    case 'exp_ingestion':
      return cells.ingestion
    default:
      return cells[key]
  }
}

export async function lookupChemical(name: string, date: string): Promise<LookupResult> {
  const query = name.trim()
  let cids: number[]
  let record
  try {
    cids = await fetchCids(query)
    record = await fetchRecord(cids[0])
  } catch (e) {
    const message = (e as Error).message
    if (e instanceof PubChemNotFoundError)
      return { status: 'not_found', query, message: `${message} No card was made. Nothing was guessed.` }
    if (e instanceof PubChemUnavailableError)
      return { status: 'unavailable', query, message: `PubChem unavailable: ${message} Nothing was looked up.` }
    return { status: 'error', query, message }
  }

  const parsed = parseRecord(record, date)
  const card = cardFromLookup(parsed)
  const cells = cellsFor(card)
  const rows = sourceRows([card])

  const values: Record<string, Value> = {}
  for (const key of Object.keys(OUTPUT_NAMES) as FieldKey[]) {
    const f = card.fields[key]
    if (!f) {
      // no other GHS entry adds a code: that is not missing data
      values[OUTPUT_NAMES[key]] = {
        shown: key === 'ghs_other' && card.fields.ghs ? NO_OTHER_GHS_CODES : NO_DATA_LABEL,
      }
      continue
    }
    const row = rows.find((r) => r.field === FIELD_LABELS[key])
    values[OUTPUT_NAMES[key]] = {
      shown: shownFor(card, key, cells),
      stored_value: f.value,
      not_verified: isNotVerified(card, key),
      source: row?.source,
      detail: row?.detail || undefined,
      source_url: row?.url,
      retrieved_at: f.retrieved_at,
    }
  }

  // H-codes and signal word from the same statements the card's GHS value was built from.
  const ghs = values.ghs as GhsValue
  if (card.fields.ghs) {
    const statements = ghsStatements(record)?.statements ?? []
    ghs.signal_word = ghsSignal(statements) ?? null
    ghs.h_codes = [...new Set(statements.flatMap((s) => s.codes))]
  }

  const cid = parsed.cid
  return {
    status: 'found',
    query,
    lookup_date: date,
    pubchem: {
      cid,
      url: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
      matches: cids.length,
      match_note:
        cids.length > 1
          ? `PubChem returned ${cids.length} matches; this is the first, CID ${cid} (the app does the same).`
          : null,
    },
    cas: parsed.cas
      ? {
          value: parsed.cas.value,
          source_url: parsed.cas.source_url,
          via: parsed.cas.upstream,
          retrieved_at: parsed.cas.retrieved_at,
        }
      : null,
    values,
    not_card_fields: { flash_point: NOT_A_CARD_FIELD },
    table_legend: FOOTNOTES,
  }
}
