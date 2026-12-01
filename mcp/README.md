# SafeMix MCP server

Lets Claude (Claude Code, in this folder only) look up a chemical with SafeMix's own code.
One tool: **`lookup_chemical(name)`**, where `name` is a chemical name or CAS number.

It runs the same steps as the app's search (`src/lib/pubchem.ts` → `src/lib/cards.ts`) and reads
every value back through the code the experiment table and the PDF sources pages use
(`src/lib/table.ts`, `src/lib/provenance.ts`). It has no lookup or parsing logic of its own, and no AI.

## What it returns
JSON with `status`:
- **`found`**: `query`, `lookup_date`, `pubchem` (CID, link, number of matches, and a note when the
  name matched more than one compound; the first is used, as in the app), `cas`, and `values`.
  - `values` holds: name, formula, mw, boiling_point, melting_point, density, vapour_pressure,
    waste_container, nfpa_fire / health / reactivity / special, ghs (plus `signal_word` and
    `h_codes`), and exposure_eyes / skin / inhalation / ingestion.
  - Each value has `shown` (exactly the experiment-table text), `stored_value`, `not_verified`,
    `source`, `detail`, `source_url` and `retrieved_at`.
  - A value with no data is `{ "shown": "No data from approved sources" }`.
  - `not_card_fields.flash_point` = "Not a SafeMix card field".
  - `table_legend` explains marks such as † and "converted from".
- **`not_found`**: PubChem has no compound by that name. No values, nothing guessed.
- **`unavailable`**: PubChem could not be reached or answered with an error. This says nothing
  about the chemical.
- **`error`**: PubChem sent an empty or incomplete record.

## Run, register, test
- Start by hand: `npm run mcp` (it waits silently for an MCP client; stop with Ctrl+C).
- Registered for this project only:
  `claude mcp add --scope local safemix -- node /Users/nitzan/Desktop/SafeMix/mcp/server.ts`.
  Check with `claude mcp get safemix`; remove with `claude mcp remove safemix -s local`.
- Tests (no network, saved PubChem records): `npm run test:mcp`. They also run in `npm test`.
