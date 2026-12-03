
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync('lib/data/data-x.ts', 'utf8')

test('institution metric counts include committed batches only', () => {
  const sectionStart = source.indexOf(
    '// 3. Count only metrics from validated or committed batches.',
  )
  const sectionEnd = source.indexOf(
    '// 4. Recent batches for the user',
    sectionStart,
  )

  assert.notEqual(sectionStart, -1, 'metric-count query should exist')
  assert.notEqual(sectionEnd, -1, 'recent-batches query should follow it')

  const section = source.slice(sectionStart, sectionEnd)

  assert.match(
    section,
    /eq\(dataxImportBatches\.status,\s*'committed'\)/,
    'metric counts must include committed batches only',
  )
  assert.doesNotMatch(
    section,
    /inArray\(dataxImportBatches\.status,\s*\['validated',\s*'committed'\]\)/,
    'metric counts must not include merely validated batches',
  )
})

test('chartable metric records include committed batches only', () => {
  const start = source.indexOf('metricValue: dataxMetricRecords.metricValue')
  const end = source.indexOf('.limit(1000)', start)

  assert.notEqual(start, -1, 'chartable metric query should exist')
  assert.notEqual(end, -1, 'chartable metric query should have a limit')

  const section = source.slice(start, end)

  assert.match(
    section,
    /eq\(dataxImportBatches\.status,\s*'committed'\)/,
  )
})


test('DataX Admin metric count joins batches and filters committed status', () => {
  const start = source.indexOf('.from(dataxMetricRecords)', source.indexOf('const ['))
  const end = source.indexOf(
    ".where(eq(dataxImportBatches.status, 'committed'))",
    start,
  )

  assert.notEqual(start, -1, 'admin metric count query should exist')
  assert.notEqual(end, -1, 'admin metric count should filter committed batches')

  const section = source.slice(start, end + 80)

  assert.match(section, /\.innerJoin\(\s*dataxImportBatches/)
  assert.match(section, /eq\(dataxMetricRecords\.sourceBatchId,\s*dataxImportBatches\.id\)/)
  assert.match(section, /eq\(dataxMetricRecords\.institutionId,\s*dataxImportBatches\.institutionId\)/)
  assert.match(section, /eq\(dataxImportBatches\.status,\s*'committed'\)/)
})


test('validated batch counts and complete batch history remain available', () => {
  assert.match(
    source,
    /inArray\(dataxImportBatches\.status,\s*\['validated',\s*'committed'\]\)/,
    'workflow count should include validated and committed batches',
  )

  assert.match(
    source,
    /\.from\(dataxImportBatches\)\s*\.innerJoin\(\s*dataxInstitutions/,
    'admin batch history should continue listing batches across statuses',
  )
})
