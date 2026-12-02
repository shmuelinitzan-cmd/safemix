// The experiment table: same columns and order as the lab's form.
//   name | formula | MW | BP/MP | density | vapour pressure | waste container |
//   NFPA (fire, health, reactivity, special) | exposure (eyes, skin, inhalation, ingestion)
// One function builds the cell text, and the screen, the CSV and the PDF all use it.
import type { ChemicalCard, Field, FieldKey } from '../types/card.ts'
import { FIELD_LABELS, GHS_NOT_CLASSIFIED } from '../types/card.ts'
import { densityForCard, temperatureForCard, vapourPressureForCard, type CardValue } from './units.ts'
import { shortSource } from './sources.ts'
import { documentedReference, isNotVerified, NOT_VERIFIED } from './provenance.ts'

export const EMPTY_CELL = '–' // = "No data from approved sources"

export interface Column {
  id: string
  label: string
  group?: 'NFPA 704' | 'Exposure hazards'
  // NFPA colours for the header cells
  fill?: string
}

export const COLUMNS: Column[] = [
  { id: 'name', label: 'Chemical name' },
  { id: 'formula', label: 'Formula' },
  { id: 'mw', label: 'MW (g/mol)' },
  { id: 'bpmp', label: 'BP / MP (°C)' },
  { id: 'density', label: 'Density (g/mL)' },
  { id: 'vp', label: 'Vapour pressure (mmHg)' },
  { id: 'waste', label: 'Waste container' },
  { id: 'fire', label: 'Fire', group: 'NFPA 704', fill: '#dc2626' },
  { id: 'health', label: 'Health', group: 'NFPA 704', fill: '#2563eb' },
  { id: 'reactivity', label: 'Reactivity', group: 'NFPA 704', fill: '#facc15' },
  { id: 'special', label: 'Special', group: 'NFPA 704', fill: '#ffffff' },
  { id: 'eyes', label: 'Eyes', group: 'Exposure hazards' },
  { id: 'skin', label: 'Skin', group: 'Exposure hazards' },
  { id: 'inhalation', label: 'Inhalation', group: 'Exposure hazards' },
  { id: 'ingestion', label: 'Ingestion', group: 'Exposure hazards' },
]

export const FOOTNOTES = [
  `${EMPTY_CELL} = No data from approved sources.`,
  '† = Rule-based suggestion, confirm with lab instructions.',
  "converted from ... = shown in the table's units; the source's original value follows it and is on the sources page.",
  'GHS = the GHS hazard statements (not converted to NFPA numbers). Shown under the NFPA ratings, or in place of the NFPA columns when the approved sources have no NFPA 704 rating.',
  '(SDS) = typed in from the supplier SDS; the SDS is named on the sources page.',
  `${NOT_VERIFIED} = typed in by hand without a named SDS, or a source entry SafeMix could not read (shown as written).`,
]

// A value as shown in the table. Its condition is added when there is one, then a mark for
// values that did not come from a live source: "(Not verified)", "(SDS)" or the documented
// reference.
function plain(card: ChemicalCard, key: FieldKey, text = card.fields[key]?.value): string {
  const f = card.fields[key]
  if (!f || !text) return EMPTY_CELL
  const reference = documentedReference(card, key)
  const mark = isNotVerified(card, key)
    ? ` (${NOT_VERIFIED})`
    : f.source === 'sds'
      ? ' (SDS)'
      : reference
        ? ` (${reference})`
        : ''
  return text + (f.condition && !text.includes(f.condition) ? ` [applies to: ${f.condition}]` : '') + mark
}

// Converted values lead, in the table's units, followed by what the source said.
function withConverted(card: ChemicalCard, key: FieldKey, v: CardValue | undefined): string {
  if (!v?.shown) return EMPTY_CELL
  return plain(card, key, v.converted ? `${v.converted} (converted from ${v.from})` : v.shown)
}

// One BP or MP value as the table shows it (also used by the MCP tool in mcp/).
export function temperatureCell(card: ChemicalCard, key: FieldKey): string {
  const f = card.fields[key]
  return f ? withConverted(card, key, temperatureForCard(f.value)) : EMPTY_CELL
}

// The "Other GHS listings" line as people read it. The stored value is the codes only.
// It is never shortened anywhere: the serious codes (H350, H360, H372 ...) sort to the end.
export function otherGhsSentence(f: Field): string {
  return f.source === 'pubchem'
    ? `Other GHS listings in PubChem add: ${f.value}. Check the full SDS.`
    : `Other GHS listings: ${f.value}`
}
export function otherGhsText(card: ChemicalCard): string | undefined {
  const f = card.fields.ghs_other
  return f ? plain(card, 'ghs_other', otherGhsSentence(f)) : undefined
}
// The GHS summary alone (CSV "GHS hazards" column, MCP tool).
export function ghsSummaryText(card: ChemicalCard): string | undefined {
  return card.fields.ghs ? ghsText(card) : undefined
}
// The orange GHS cell: the summary, then the other-listings line on its own line.
function ghsCellText(card: ChemicalCard): string | undefined {
  const lines = [ghsSummaryText(card), otherGhsText(card)].filter(Boolean)
  return lines.length ? lines.join('\n') : undefined
}

// When a card has no NFPA rating at all but has GHS statements, the four NFPA columns are
// merged into one cell that shows the GHS statements. Returns that text, or undefined.
export function ghsInsteadOfNfpa(card: ChemicalCard): string | undefined {
  const f = card.fields
  if (f.nfpa_fire || f.nfpa_health || f.nfpa_reactivity || f.nfpa_special) return undefined
  return ghsCellText(card)
}
// "Not classified" names its source in the cell, so it is never read as an unsourced all-clear.
function ghsText(card: ChemicalCard): string {
  const f = card.fields.ghs!
  const source = f.value === GHS_NOT_CLASSIFIED && f.upstream ? `, source: ${shortSource(f.upstream)}` : ''
  return `GHS ${plain(card, 'ghs', f.value + source)}`
}
export const NFPA_IDS = ['fire', 'health', 'reactivity', 'special']

// When a card has NFPA data, the GHS cell is shown WITH it, on a second line under the NFPA
// columns. NFPA numbers do not carry hazards such as cancer, so the table must keep both.
export function ghsBesideNfpa(card: ChemicalCard): string | undefined {
  if (ghsInsteadOfNfpa(card)) return undefined
  return ghsCellText(card)
}

export function cellsFor(card: ChemicalCard): Record<string, string> {
  const f = card.fields
  const g = (k: FieldKey) => plain(card, k)
  const vp = f.vapor_pressure && vapourPressureForCard(f.vapor_pressure.value)
  const waste = f.waste_container
  const rel = f.density?.quantity === 'relative_density' ? 'relative density ' : ''
  return {
    name: g('name') + (card.not_verified ? `\n${card.not_verified}` : ''),
    formula: g('formula'),
    mw: g('mw'),
    bpmp: `BP: ${temperatureCell(card, 'bp')}\nMP: ${temperatureCell(card, 'mp')}`,
    density: f.density
      ? withConverted(
          card,
          'density',
          ((v) => ({ ...v, shown: rel + v.shown, converted: v.converted && rel + v.converted }))(
            densityForCard(f.density.value),
          ),
        )
      : EMPTY_CELL,
    vp: f.vapor_pressure && vp ? withConverted(card, 'vapor_pressure', vp) : EMPTY_CELL,
    waste: waste
      ? g('waste_container') + (waste.status === 'pending' && waste.origin === 'rule' ? ' †' : '')
      : EMPTY_CELL,
    fire: g('nfpa_fire'),
    health: g('nfpa_health'),
    reactivity: g('nfpa_reactivity'),
    special: g('nfpa_special'),
    eyes: g('exp_eyes'),
    skin: g('exp_skin'),
    inhalation: g('exp_inhalation'),
    ingestion: g('exp_ingestion'),
  }
}

// ---- CSV ---------------------------------------------------------------------------
const csvCell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

// Empty cells stay empty in the CSV (not "–"), so a spreadsheet sees a real blank.
export function toCsv(cards: ChemicalCard[]): string {
  const header = [
    ...COLUMNS.map((c) => (c.group ? `${c.group}: ${c.label}` : c.label)),
    'GHS hazards',
    FIELD_LABELS.ghs_other,
  ]
  const rows = cards.map((card) => {
    const cells = cellsFor(card)
    // every GHS summary and every other-listings line has its own cell, in full
    return [
      ...COLUMNS.map((c) => (cells[c.id] === EMPTY_CELL ? '' : cells[c.id].replace(/\n/g, '; '))),
      ghsSummaryText(card) ?? '',
      otherGhsText(card) ?? '',
    ].map(csvCell)
  })
  // BOM so Excel reads the degree signs correctly.
  return '\ufeff' + [header.map(csvCell), ...rows].map((r) => r.join(',')).join('\r\n') + '\r\n'
}

// ---- Sources list (last pages of the PDF) -------------------------------------------
export interface SourceRow {
  chemical: string
  field: string
  value: string // the value as stored, in full
  source: string
  detail: string // citation or note
  retrieved: string
  url: string
}

const SOURCE_NAMES: Record<string, string> = {
  pubchem: 'PubChem',
  niosh: 'NIOSH',
  cameo: 'CAMEO',
  user: `${NOT_VERIFIED} (entered by hand)`,
  app: 'Rule in SafeMix',
  sds: 'Supplier SDS',
}
const FIELD_ORDER: FieldKey[] = [
  'name',
  'formula',
  'mw',
  'bp',
  'mp',
  'density',
  'vapor_pressure',
  'waste_container',
  'nfpa_fire',
  'nfpa_health',
  'nfpa_reactivity',
  'nfpa_special',
  'ghs',
  'ghs_other',
  'exp_eyes',
  'exp_skin',
  'exp_inhalation',
  'exp_ingestion',
]

export function sourceRows(cards: ChemicalCard[]): SourceRow[] {
  const out: SourceRow[] = []
  for (const card of cards) {
    const chemical = `${card.fields.name?.value ?? 'Unnamed'}${card.cas ? ` (CAS ${card.cas.value})` : ''}`
    for (const k of FIELD_ORDER) {
      const f = card.fields[k]
      if (!f) continue
      const short = shortSource(f.upstream)
      const via =
        f.source === 'sds'
          ? `: ${f.upstream ?? 'not named'}`
          : f.upstream && f.upstream !== 'PubChem' && f.upstream !== 'PubChem record title'
            ? ` via ${short === f.upstream ? f.upstream : `${short} (${f.upstream})`}`
            : ''
      const detail = [
        f.upstream_citation,
        f.note,
        f.source_value ? `Previous value: ${f.source_value}` : undefined,
        f.origin === 'rule' && f.status === 'pending' ? 'Rule-based suggestion, not yet confirmed.' : undefined,
      ]
        .filter(Boolean)
        .join(' ')
      const reference = documentedReference(card, k)
      const sourceName =
        reference ??
        (isNotVerified(card, k) && f.source === 'sds'
          ? `${NOT_VERIFIED} (SDS not named)`
          : f.unverified
            ? `${NOT_VERIFIED}: ${SOURCE_NAMES[f.source]}${via}`
            : `${SOURCE_NAMES[f.source]}${via}`)
      out.push({
        chemical,
        field: FIELD_LABELS[k],
        value: f.value.replace(/\n/g, ' / '),
        // a hand-entered value gets no link: an older source's link would not back it
        source: sourceName,
        detail,
        retrieved: f.retrieved_at,
        url: f.source === 'user' ? '' : f.source_url,
      })
    }
  }
  return out
}
