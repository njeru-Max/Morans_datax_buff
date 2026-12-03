import { parse } from 'csv-parse/sync'

const REQUIRED_HEADERS = [
  'metric_key',
  'programme',
  'cohort_label',
  'period_start',
  'period_end',
  'metric_value',
]

const MAX_ROWS = 100000
const MAX_FILE_BYTES = 10 * 1024 * 1024

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false

  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))

  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
}

function decimalFitsDatabase(value) {
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) return false

  const unsigned = value.startsWith('-') ? value.slice(1) : value
  const [integerPart, fraction = ''] = unsigned.split('.')
  const significantInteger = integerPart.replace(/^0+/, '')

  return significantInteger.length <= 10 && fraction.length <= 4
}

export function validateDataXCsv(csvText) {
  const errors = []
  const rows = []
  const seen = new Set()

  const addError = (row, field, message) => {
    errors.push({ row, field, message })
  }

  if (typeof csvText !== 'string' || csvText.trim() === '') {
    return {
      ok: false,
      rows,
      errors: [{ row: 1, field: 'file', message: 'The CSV file is empty.' }],
      rowsTotal: 0,
      rowsValid: 0,
      rowsRejected: 0,
    }
  }

  const fileBytes = Buffer.byteLength(csvText, 'utf8')

  if (fileBytes > MAX_FILE_BYTES) {
    return {
      ok: false,
      rows: [],
      errors: [{
        row: 1,
        field: 'file',
        message: 'The CSV exceeds the 10 MiB file-size limit.',
      }],
      rowsTotal: 0,
      rowsValid: 0,
      rowsRejected: 0,
    }
  }

  let records

  try {
    records = parse(csvText, {
      bom: true,
      columns: false,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
      max_record_size: 1024 * 1024,
    })
    } catch (error) {
    const code = error?.code
    const line = Number.isInteger(error?.lines) && error.lines > 0
      ? error.lines
      : null

    let message = 'The CSV could not be parsed. Check its quoting and delimiters.'

    if (code === 'CSV_QUOTE_NOT_CLOSED') {
      message = 'A quoted field was not closed properly.'
    } else if (code === 'CSV_INVALID_CLOSING_QUOTE') {
      message = 'A quoted field contains an invalid closing quote.'
    } else if (code === 'CSV_RECORD_INCONSISTENT_FIELDS_LENGTH') {
      message = 'A CSV record has an inconsistent number of columns.'
    } else if (code === 'CSV_MAX_RECORD_SIZE') {
      message = 'A CSV record exceeds the 1 MiB record-size limit.'
    }

    if (line !== null) {
        message += ` Approximate line: ${line}.`
      }

      return {
        ok: false,
        rows: [],
        errors: [{
          row: line ?? 1,
          field: 'file',
          message,
        }],
        rowsTotal: 0,
        rowsValid: 0,
        rowsRejected: 0,
    }
  }

  if (records.length === 0) {
    return {
      ok: false,
      rows,
      errors: [{ row: 1, field: 'file', message: 'The CSV file has no header row.' }],
      rowsTotal: 0,
      rowsValid: 0,
      rowsRejected: 0,
    }
  }

  const headers = records[0].map((value) => String(value ?? '').trim())
  const headerSet = new Set(headers)
  let headersValid = true

  if (headers.some((header) => !header)) {
    addError(1, 'header', 'Header names cannot be empty.')
    headersValid = false
  }

  if (headerSet.size !== headers.length) {
    addError(1, 'header', 'Duplicate header names are not allowed.')
    headersValid = false
  }

  for (const required of REQUIRED_HEADERS) {
    if (!headerSet.has(required)) {
      addError(1, required, `Missing required header: ${required}.`)
      headersValid = false
    }
  }

  for (const header of headers) {
    if (!REQUIRED_HEADERS.includes(header)) {
      addError(1, header, `Unexpected header: ${header}.`)
      headersValid = false
    }
  }

  if (!headersValid) {
    return {
      ok: false,
      rows,
      errors,
      rowsTotal: Math.max(0, records.length - 1),
      rowsValid: 0,
      rowsRejected: Math.max(0, records.length - 1),
    }
  }

  const index = Object.fromEntries(headers.map((header, i) => [header, i]))
  const dataRecords = records.slice(1)

  if (dataRecords.length > MAX_ROWS) {
    return {
      ok: false,
      rows,
      errors: [{
        row: 1,
        field: 'file',
        message: `The CSV exceeds the ${MAX_ROWS} data-row limit.`,
      }],
      rowsTotal: dataRecords.length,
      rowsValid: 0,
      rowsRejected: dataRecords.length,
    }
  }

  dataRecords.forEach((record, recordIndex) => {
    const rowNumber = recordIndex + 2
    const rowErrors = []
    const value = (field) => String(record[index[field]] ?? '').trim()

    if (record.length !== headers.length) {
      rowErrors.push({
        row: rowNumber,
        field: 'row',
        message: `Expected ${headers.length} columns but found ${record.length}.`,
      })
    }

    const metricKey = value('metric_key')
    const programme = value('programme')
    const cohortLabel = value('cohort_label')
    const periodStart = value('period_start')
    const periodEnd = value('period_end')
    const metricValue = value('metric_value')

    for (const [field, fieldValue] of [
      ['metric_key', metricKey],
      ['programme', programme],
      ['cohort_label', cohortLabel],
      ['period_start', periodStart],
      ['period_end', periodEnd],
      ['metric_value', metricValue],
    ]) {
      if (!fieldValue) {
        rowErrors.push({ row: rowNumber, field, message: `${field} is required.` })
      }
    }

    if (periodStart && !validDate(periodStart)) {
      rowErrors.push({
        row: rowNumber,
        field: 'period_start',
        message: 'Use a real date in YYYY-MM-DD format.',
      })
    }

    if (periodEnd && !validDate(periodEnd)) {
      rowErrors.push({
        row: rowNumber,
        field: 'period_end',
        message: 'Use a real date in YYYY-MM-DD format.',
      })
    }

    if (
      validDate(periodStart) &&
      validDate(periodEnd) &&
      periodStart > periodEnd
    ) {
      rowErrors.push({
        row: rowNumber,
        field: 'period_end',
        message: 'period_end must be on or after period_start.',
      })
    }

    if (metricValue && !decimalFitsDatabase(metricValue)) {
      rowErrors.push({
        row: rowNumber,
        field: 'metric_value',
        message: 'Use a decimal number that fits numeric(14,4), with at most four decimal places.',
      })
    }

    const duplicateKey = JSON.stringify([
      metricKey, programme, cohortLabel, periodStart, periodEnd,
    ])

    if (seen.has(duplicateKey)) {
      rowErrors.push({
        row: rowNumber,
        field: 'metric_key',
        message: 'This metric/programme/cohort/reporting-period combination is duplicated in the file.',
      })
    } else {
      seen.add(duplicateKey)
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors)
      return
    }

    rows.push({
      sourceRow: rowNumber,
      metric_key: metricKey,
      programme,
      cohort_label: cohortLabel,
      period_start: periodStart,
      period_end: periodEnd,
      metric_value: metricValue,
    })
  })

  const rowsTotal = dataRecords.length
  const rejectedRowNumbers = new Set(errors
    .filter((error) => error.row > 1)
    .map((error) => error.row))
  const rowsRejected = rejectedRowNumbers.size

  return {
    ok: errors.length === 0 && rows.length === rowsTotal,
    rows,
    errors,
    rowsTotal,
    rowsValid: rows.length,
    rowsRejected,
  }
}
