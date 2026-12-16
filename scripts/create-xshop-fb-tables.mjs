// Explicit one-off provisioning only. LIKE copies the schema and options, not the rows.
import assert from 'node:assert/strict';
import { getBigQueryClient } from '../src/services/bigQueryService.ts';
import { FB_TABLES, TABLES, CLUB_DATASET } from '../server/xshopBigQuerySchema.ts';
const bq = getBigQueryClient();
const metadata = async name => (await bq.dataset(CLUB_DATASET).table(name.split('.').pop()).getMetadata())[0];
for (const [key, dest] of Object.entries(FB_TABLES)) {
  const source = TABLES[key];
  assert.match(dest, /^ticketing-migration\.ticketing_migration\.xshop_fb_(orders|order_lines|customers|products)$/);
  const original = await metadata(source);
  await bq.query({ location: 'EU', query: `CREATE TABLE IF NOT EXISTS \`${dest}\` LIKE \`${source}\` OPTIONS(description=@description)`, params: { description: original.description } });
  const actual = await metadata(dest);
  const columns = m => m.schema.fields.map(f => ({mode:'NULLABLE', ...f}));
  assert.deepEqual(columns(actual), columns(original));
  for (const field of ['timePartitioning','clustering','description','location']) assert.deepEqual(actual[field], original[field], `${dest} ${field}`);
  console.log(`${dest}: ${actual.schema.fields.length} columns, matching metadata, ${actual.numRows} rows`);
}
