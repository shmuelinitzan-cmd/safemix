// Which saved PubChem record (src/lib/__fixtures__/<name>.json) belongs to each demo card.
// Used by scripts/add-demo-ghs.ts and by the test that keeps the demo cards equal to the records.
export const DEMO_FIXTURES: Record<string, string> = {
  'cas-67-64-1': 'acetone',
  'cas-64-17-5': 'ethanol',
  'cas-64-19-7': 'acetic-acid',
  'cas-1310-73-2': 'sodium-hydroxide',
  'cas-7722-84-1': 'hydrogen-peroxide',
}
