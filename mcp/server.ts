// SafeMix MCP server: one tool, `lookup_chemical`. Start: `npm run mcp` (or `node mcp/server.ts`).
// It talks over stdio, so it must never print anything else to stdout.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { lookupChemical } from './lookup.ts'

const today = () => new Date().toISOString().slice(0, 10)

export function createServer(date: () => string = today): McpServer {
  const server = new McpServer({ name: 'safemix', version: '0.1.0' })
  server.registerTool(
    'lookup_chemical',
    {
      title: 'Look up a chemical (SafeMix card values)',
      description:
        "Looks up a chemical in PubChem with SafeMix's own code and returns the values a SafeMix card shows: " +
        'name, CID, CAS, formula, MW, boiling/melting point, density, vapour pressure, waste container, NFPA 704, ' +
        'GHS signal word and H-codes, and exposure by route. Every value has its source and the lookup date; ' +
        '"Not verified" is set exactly where the app shows it. Missing values read "No data from approved sources" ' +
        'and must not be filled in from elsewhere. Flash point is not a SafeMix card field. ' +
        'status is "found", "not_found" (PubChem has no such compound), "unavailable" (PubChem could not be reached; ' +
        'says nothing about the chemical) or "error".',
      inputSchema: {
        name: z.string().trim().min(1).describe('Chemical name or CAS number, e.g. "acetone" or "67-64-1"'),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ name }) => {
      const result = await lookupChemical(name, date())
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result as unknown as Record<string, unknown>,
        isError: result.status === 'unavailable' || result.status === 'error',
      }
    },
  )
  return server
}

// Started directly (not imported by a test): connect over stdio.
if (import.meta.url === `file://${process.argv[1]}`) {
  await createServer().connect(new StdioServerTransport())
}
