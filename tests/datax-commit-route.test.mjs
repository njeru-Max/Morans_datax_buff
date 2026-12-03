
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('DataX commit requires authentication and an authorised institution membership', async () => {
  const route = await read('app/api/data-x/commit/route.ts')

  assert.match(route, /getSessionUser\(\)/)
  assert.match(route, /if\s*\(!user\)/)
  assert.match(route, /Cross-origin commit rejected/)
  assert.match(route, /x-datax-institution-id/)
  assert.match(route, /x-datax-batch-id/)
  assert.match(route, /institution_id\s*=\s*\$1/)
  assert.match(route, /user_id\s*=\s*\$2/)
  assert.match(route, /status\s*=\s*'active'/)
  assert.match(route, /institution_admin/)
  assert.match(route, /programme_lead/)
  assert.match(route, /analyst/)
})

test('DataX commit locks the institution before the batch', async () => {
  const route = await read('app/api/data-x/commit/route.ts')

  const institutionLock = route.indexOf(
    'FROM public.datax_institutions',
  )
  const batchLock = route.indexOf(
    'FROM public.datax_import_batches',
  )

  assert.ok(institutionLock !== -1, 'Institution lock query must exist')
  assert.ok(batchLock > institutionLock, 'Institution must be locked first')
  assert.match(route, /WHERE id = \$1\s+FOR UPDATE/)
  assert.match(
    route,
    /WHERE id = \$1 AND institution_id = \$2\s+FOR UPDATE/,
  )
})

test('DataX commit only accepts validated batches with consistent row counts', async () => {
  const route = await read('app/api/data-x/commit/route.ts')

  assert.match(route, /batch\.status !== 'validated'/)
  assert.match(route, /!batch\.source_checksum/)
  assert.match(route, /Number\(batch\.rows_valid\)\s*!==\s*Number\(batch\.rows_total\)/)
  assert.match(route, /Number\(batch\.rows_rejected\)\s*!==\s*0/)
  assert.match(route, /Only a validated batch/)
})

test('DataX commit verifies the stored file checksum and UTF-8 content', async () => {
  const route = await read('app/api/data-x/commit/route.ts')

  assert.match(route, /MAX_UPLOAD_BYTES\s*=\s*10\s*\*\s*1024\s*\*\s*1024/)
  assert.match(route, /readFile\(filePath\)/)
  assert.match(route, /createHash\('sha256'\)/)
  assert.match(route, /checksum !== batch\.source_checksum/)
  assert.match(route, /new TextDecoder\('utf-8',\s*\{\s*fatal:\s*true\s*\}\)/)
  assert.match(route, /validateDataXCsv\(csvText\)/)
  assert.match(route, /result\.ok/)
})

test('DataX commit rejects tuples already present in committed batches', async () => {
  const route = await read('app/api/data-x/commit/route.ts')

  assert.match(route, /WITH incoming AS/)
  assert.match(route, /jsonb_to_recordset/)
  assert.match(route, /existing\.institution_id = \$2/)
  assert.match(route, /existing\.metric_key = incoming\.metric_key/)
  assert.match(route, /existing\.programme = incoming\.programme/)
  assert.match(route, /existing\.cohort_label = incoming\.cohort_label/)
  assert.match(route, /existing\.period_start = incoming\.period_start/)
  assert.match(route, /existing\.period_end = incoming\.period_end/)
  assert.match(route, /existing_batch\.status = 'committed'/)
  assert.match(route, /status:\s*409/)
  assert.match(route, /No rows were committed/)
})

test('DataX metric insertion, batch update and audit logging share one transaction', async () => {
  const route = await read('app/api/data-x/commit/route.ts')

  const begin = route.indexOf("await client.query('BEGIN')")
  const insert = route.indexOf('INSERT INTO public.datax_metric_records')
  const update = route.indexOf('UPDATE public.datax_import_batches')
  const audit = route.indexOf('INSERT INTO public.platform_audit_log')
  const commit = route.indexOf("await client.query('COMMIT')")

  assert.ok(begin !== -1, 'Transaction must begin explicitly')
  assert.ok(insert > begin, 'Metric insertion must occur in the transaction')
  assert.ok(update > insert, 'Batch status updates after metric insertion')
  assert.ok(audit > update, 'Audit logging follows the batch update')
  assert.ok(commit > audit, 'Transaction commits only after audit logging')

  assert.match(route, /status = 'committed'/)
  assert.match(route, /updateResult\.rowCount !== 1/)
  assert.match(route, /insertResult\.rowCount !== result\.rows\.length/)
  assert.match(route, /await client\.query\('ROLLBACK'\)/)
  assert.match(route, /import\.batch\.committed/)
})

test('DataX commit rejects repeated commits and avoids caching responses', async () => {
  const route = await read('app/api/data-x/commit/route.ts')

  assert.match(route, /batch\.status !== 'validated'/)
  assert.match(route, /status = 'validated'/)
  assert.match(route, /Cache-Control.*no-store/)
  assert.match(route, /client\?\.release\(\)/)
})

test('DataX commit returns bounded errors without exposing internal details', async () => {
  const route = await read('app/api/data-x/commit/route.ts')

  assert.match(route, /Commit failed\. The database transaction was rolled back\./)
  assert.match(route, /error instanceof Error \? error\.name : 'UnknownError'/)
  assert.match(route, /The uploaded CSV was not found in private storage/)
})
