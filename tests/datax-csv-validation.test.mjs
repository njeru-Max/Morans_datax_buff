import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDataXCsv } from '../lib/data-x/csv-validation.mjs'

const header = 'metric_key,programme,cohort_label,period_start,period_end,metric_value'
const goodRow = 'student_completion,ICT,2026 Cohort,2026-01-01,2026-03-31,82.5'

test('accepts a valid CSV and preserves metric values as decimal strings', () => {
  const result = validateDataXCsv(`${header}\n${goodRow}`)

  assert.equal(result.ok, true)
  assert.equal(result.rowsTotal, 1)
  assert.equal(result.rowsValid, 1)
  assert.equal(result.rowsRejected, 0)
  assert.equal(result.rows[0].metric_value, '82.5')
})

test('accepts reordered headers and quoted fields containing commas', () => {
  const reordered = 'programme,metric_key,cohort_label,period_start,period_end,metric_value'
  const row = '"ICT, Computing",student_completion,"2026 Cohort",2026-01-01,2026-03-31,82.5'
  const result = validateDataXCsv(`${reordered}\n${row}`)

  assert.equal(result.ok, true)
  assert.equal(result.rows[0].programme, 'ICT, Computing')
})

test('rejects missing and unexpected headers', () => {
  const result = validateDataXCsv('metric_key,programme\nstudent_completion,ICT')

  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.message.includes('Missing required header')))
})

test('rejects impossible dates and reversed reporting periods', () => {
  const impossible = validateDataXCsv(
    `${header}\nstudent_completion,ICT,Cohort,2026-02-30,2026-03-31,82.5`,
  )
  const reversed = validateDataXCsv(
    `${header}\nstudent_completion,ICT,Cohort,2026-04-01,2026-03-31,82.5`,
  )

  assert.equal(impossible.ok, false)
  assert.equal(reversed.ok, false)
  assert.ok(reversed.errors.some((error) => error.field === 'period_end'))
})

test('rejects values outside numeric(14,4) precision', () => {
  for (const value of ['1.23456', '12345678901', '1e3', 'NaN']) {
    const result = validateDataXCsv(
      `${header}\nstudent_completion,ICT,Cohort,2026-01-01,2026-03-31,${value}`,
    )
    assert.equal(result.ok, false, `Expected ${value} to be rejected`)
  }
})

test('rejects duplicate metric period keys within a file', () => {
  const result = validateDataXCsv(`${header}\n${goodRow}\n${goodRow}`)

  assert.equal(result.ok, false)
  assert.equal(result.rowsTotal, 2)
  assert.equal(result.rowsRejected, 1)
  assert.ok(result.errors.some((error) => error.message.includes('duplicated')))
})

test('rejects missing values and rows with incorrect column counts', () => {
  const result = validateDataXCsv(
    `${header}\nstudent_completion,ICT,Cohort,2026-01-01,2026-03-31,\nstudent_completion,ICT,Cohort,2026-01-01`,
  )

  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.field === 'metric_value'))
  assert.ok(result.errors.some((error) => error.field === 'row'))
})

test('rejects empty files and malformed CSV syntax', () => {
  assert.equal(validateDataXCsv('').ok, false)
  assert.equal(validateDataXCsv('"unclosed').ok, false)
})

test('accepts a UTF-8 BOM and rejects duplicate header names', () => {
  assert.equal(validateDataXCsv(`\uFEFF${header}\n${goodRow}`).ok, true)
  assert.equal(
    validateDataXCsv(`metric_key,metric_key,cohort_label,period_start,period_end,metric_value\n${goodRow}`).ok,
    false,
  )
})

test('rejects input exceeding the 10 MiB limit before parsing', () => {
  const oversized = 'x'.repeat(10 * 1024 * 1024 + 1)
  const result = validateDataXCsv(oversized)

  assert.equal(result.ok, false)
  assert.equal(result.rowsTotal, 0)
  assert.ok(result.errors[0].message.includes('10 MiB'))
})

test('reports a useful line number for an unclosed quoted field', () => {
  const result = validateDataXCsv(
    `${header}\n${goodRow}\n"unclosed`,
  )

  assert.equal(result.ok, false)
  assert.equal(result.errors[0].row, 3)
  assert.ok(result.errors[0].message.includes('not closed'))
  assert.ok(result.errors[0].message.includes('line: 3'))
})
