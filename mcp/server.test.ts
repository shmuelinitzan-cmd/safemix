// The MCP server as Claude sees it: a real MCP client talks to it in memory (no separate
// program, no network; `fetch` is faked with the saved acetone record).
import { readFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lookupChemical } from './lookup.ts'
import { createServer } from './server.ts'

const DATE = '2026-01-01'
const acetone = readFileSync(new URL('../src/lib/__fixtures__/acetone.json', import.meta.url), 'utf8')

function fakePubChem(cidStatus = 200) {
  const mock = vi.fn(async (url: string | URL | Request) => {
    const u = String(url)
    if (u.includes('/cids/JSON'))
      return new Response(JSON.stringify({ IdentifierList: { CID: [180] } }), { status: cidStatus })
    if (u.includes('/pug_view/')) return new Response(acetone)
    throw new Error(`unexpected request: ${u}`)
  })
  vi.stubGlobal('fetch', mock)
  return mock
}

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await createServer(() => DATE).connect(serverSide)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(clientSide)
  return client
}

afterEach(() => vi.unstubAllGlobals())

describe('MCP server', () => {
  it('offers exactly one tool, lookup_chemical, which only reads', async () => {
    const client = await connect()
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toEqual(['lookup_chemical'])
    expect(tools[0].annotations?.readOnlyHint).toBe(true)
    expect(Object.keys(tools[0].inputSchema.properties ?? {})).toEqual(['name'])
  })

  it('a call returns the same result as lookupChemical, as text and as structured content', async () => {
    fakePubChem()
    const client = await connect()
    const res = await client.callTool({ name: 'lookup_chemical', arguments: { name: 'acetone' } })
    const expected = await lookupChemical('acetone', DATE)
    const content = res.content as { type: string; text: string }[]
    expect(res.isError).toBe(false)
    expect(JSON.parse(content[0].text)).toEqual(expected)
    expect(res.structuredContent).toEqual(expected)
  })

  it('PubChem unavailable is reported as an error result', async () => {
    fakePubChem(503)
    const client = await connect()
    const res = await client.callTool({ name: 'lookup_chemical', arguments: { name: 'acetone' } })
    expect(res.isError).toBe(true)
    expect(res.structuredContent).toMatchObject({ status: 'unavailable' })
  })

  it('an empty name is rejected before anything is looked up', async () => {
    const mock = fakePubChem()
    const client = await connect()
    const res = await client
      .callTool({ name: 'lookup_chemical', arguments: { name: '   ' } })
      .catch(() => ({ isError: true }))
    expect(res.isError).toBe(true)
    expect(mock).not.toHaveBeenCalled()
  })
})
