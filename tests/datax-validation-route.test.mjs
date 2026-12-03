
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('DataX validation requires authentication and an active authorised membership', async () => {
  const route = await read('app/api/data-x/validate/route.ts')

  assert.match(route, /getSessionUser\(\)/)
  assert.match(route, /if\s*\(!user\)/)
  assert.match(route, /Cross-origin validation rejected/)
  assert.match(route, /x-datax-institution-id/)
  assert.match(route, /x-datax-batch-id/)
  assert.match(route, /institution_id\s*=\s*\$1/)
  assert.match(route, /user_id\s*=\s*\$2/)
  assert.match(route, /status\s*=\s*'active'/)
  assert.match(route, /institution_admin/)
  assert.match(route, /programme_lead/)
  assert.match(route, /analyst/)
})

test('DataX validation locks and verifies the correct draft batch', async () => {
  const route = await read('app/api/data-x/validate/route.ts')

  assert.match(route, /WHERE id = \$1 AND institution_id = \$2\s+FOR UPDATE/)
  assert.match(route, /batch\.status !== 'draft'/)
  assert.match(route, /!batch\.source_checksum/)
  assert.match(route, /Only a draft batch with an uploaded CSV can be validated/)
})

test('DataX validation verifies file size, checksum and UTF-8 content', async () => {
  const route = await read('app/api/data-x/validate/route.ts')

  assert.match(route, /MAX_UPLOAD_BYTES\s*=\s*10\s*\*\s*1024\s*\*\s*1024/)
  assert.match(route, /readFile\(filePath\)/)
  assert.match(route, /createHash\('sha256'\)/)
  assert.match(route, /batch\.source_checksum/)
  assert.match(route, /checksum !== batch\.source_checksum/)
  assert.match(route, /new TextDecoder\('utf-8',\s*\{\s*fatal:\s*true\s*\}\)/)
  assert.match(route, /csvText\.includes\('\\u0000'\)/)
})

test('DataX validation records valid and invalid batch outcomes', async () => {
  const route = await read('app/api/data-x/validate/route.ts')

  assert.match(route, /validateDataXCsv\(csvText\)/)
  assert.match(route, /result\.ok \? 'validated' : 'failed'/)
  assert.match(route, /rows_total\s*=\s*\$2/)
  assert.match(route, /rows_valid\s*=\s*\$3/)
  assert.match(route, /rows_rejected\s*=\s*\$4/)
  assert.match(route, /validated_at\s*=\s*CASE/)
  assert.match(route, /updateResult\.rowCount !== 1/)
})

test('DataX validation writes audit events within the transaction', async () => {
  const route = await read('app/api/data-x/validate/route.ts')

  const begin = route.indexOf("await client.query('BEGIN')")
  const audit = route.indexOf('INSERT INTO public.platform_audit_log')
  const commit = route.indexOf("await client.query('COMMIT')")

  assert.ok(begin !== -1, 'Transaction must begin explicitly')
  assert.ok(audit > begin, 'Audit event must follow transaction start')
  assert.ok(commit > audit, 'Transaction commits only after audit logging')
  assert.match(route, /import\.validation\.passed/)
  assert.match(route, /import\.validation\.failed/)
  assert.match(route, /ROLLBACK/)
})

test('DataX validation bounds returned errors and avoids caching responses', async () => {
  const route = await read('app/api/data-x/validate/route.ts')

  assert.match(route, /MAX_RETURNED_ERRORS\s*=\s*200/)
  assert.match(route, /result\.errors\.slice\(0,\s*MAX_RETURNED_ERRORS\)/)
  assert.match(route, /errorsTruncated/)
  assert.match(route, /Cache-Control.*no-store/)
})
