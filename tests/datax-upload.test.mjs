import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('DataX upload requires a session and an authorised institution role', async () => {
  const route = await read('app/api/data-x/upload/route.ts')

  assert.match(route, /getSessionUser\(\)/)
  assert.match(route, /if\s*\(!user\)/)
  assert.match(route, /institution_id\s*=\s*\$1/)
  assert.match(route, /user_id\s*=\s*\$2/)
  assert.match(route, /status\s*=\s*'active'/)
  assert.match(route, /institution_admin/)
  assert.match(route, /programme_lead/)
  assert.match(route, /analyst/)
  assert.match(route, /FOR UPDATE/)
})

test('DataX upload validates metadata, origin, size and UTF-8 text', async () => {
  const route = await read('app/api/data-x/upload/route.ts')

  assert.match(route, /Cross-origin upload rejected/)
  assert.match(route, /MAX_UPLOAD_BYTES\s*=\s*10\s*\*\s*1024\s*\*\s*1024/)
  assert.match(route, /text\\\/csv/)
  assert.match(route, /\\.csv\$/i)
  assert.match(route, /totalBytes\s*>\s*MAX_UPLOAD_BYTES/)
  assert.match(route, /new TextDecoder\('utf-8',\s*\{\s*fatal:\s*true\s*\}\)/)
  assert.match(route, /INVALID_CSV_TEXT/)
  assert.match(route, /EMPTY_UPLOAD/)
})

test('DataX upload uses private storage and avoids overwriting an existing batch file', async () => {
  const route = await read('app/api/data-x/upload/route.ts')

  assert.match(route, /DATAX_UPLOAD_DIR/)
  assert.match(route, /Production upload storage must be outside the application directory/)
  assert.match(route, /open\(temporaryPath,\s*'wx',\s*0o600\)/)
  assert.match(route, /await link\(temporaryPath,\s*finalPath\)/)
  assert.match(route, /createHash\('sha256'\)/)
  assert.match(route, /hash\.digest\('hex'\)/)
})

test('DataX upload updates batch metadata and records an audit entry', async () => {
  const route = await read('app/api/data-x/upload/route.ts')

  assert.match(route, /UPDATE public\.datax_import_batches/)
  assert.match(route, /RETURNING source_checksum/)
  assert.match(route, /source_checksum IS NULL/)
  assert.match(route, /INSERT INTO public\.platform_audit_log/)
  assert.match(route, /import\.file\.uploaded/)
  assert.match(route, /'sha256': checksum|sha256:\s*checksum/)
})

test('DataX upload does not validate or commit imported data', async () => {
  const route = await read('app/api/data-x/upload/route.ts')

  assert.doesNotMatch(
    route,
    /SET\s+status\s*=\s*'(?:validated|committed)'/i,
  )
  assert.match(route, /status:\s*'draft'/)

  const commitIndex = route.indexOf("await client.query('COMMIT')")
  assert.notEqual(commitIndex, -1, 'Upload transaction must commit explicitly')

  const cleanupGuardIndex = route.indexOf('finalCreated = false', commitIndex)
  assert.ok(
    cleanupGuardIndex > commitIndex,
    'Successful commit should disable final-file cleanup',
  )
})

test('DataX upload includes failure cleanup and bounded error responses', async () => {
  const route = await read('app/api/data-x/upload/route.ts')

  assert.match(route, /ROLLBACK/)
  assert.match(route, /if\s*\(temporaryCreated\)/)
  assert.match(route, /if\s*\(finalCreated\)/)
  assert.match(route, /The CSV exceeds the 10 MiB upload limit/)
  assert.match(route, /Cache-Control.*no-store/)
})
