export type DataXCsvRow = {
  sourceRow: number
  metric_key: string
  programme: string
  cohort_label: string
  period_start: string
  period_end: string
  metric_value: string
}

export type DataXCsvError = {
  row: number
  field: string
  message: string
}

export type DataXCsvValidation = {
  ok: boolean
  rows: DataXCsvRow[]
  errors: DataXCsvError[]
  rowsTotal: number
  rowsValid: number
  rowsRejected: number
}

export function validateDataXCsv(csvText: string): DataXCsvValidation
