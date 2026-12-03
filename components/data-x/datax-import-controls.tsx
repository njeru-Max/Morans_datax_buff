
'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

type ValidationError = {
  row: number
  field: string
  message: string
}

type ApiResult = {
  ok?: boolean
  error?: string
  message?: string
  filename?: string
  status?: string
  rowsTotal?: number
  rowsValid?: number
  rowsRejected?: number
  rowsCommitted?: number
  errors?: ValidationError[]
  errorsTruncated?: boolean
}

export function DataXImportControls({
  institutionId,
  batchId,
  status,
  hasUpload,
}: {
  institutionId: string
  batchId: string
  status: string
  hasUpload: boolean
}) {
  const router = useRouter()
  const [batchStatus, setBatchStatus] = useState(status)
  const [uploaded, setUploaded] = useState(hasUpload)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<ValidationError[]>([])
  const [errorsTruncated, setErrorsTruncated] = useState(false)
  const [summary, setSummary] = useState('')

  useEffect(() => {
    setBatchStatus(status)
    setUploaded(hasUpload)
  }, [status, hasUpload])

  async function readResult(response: Response): Promise<ApiResult> {
    try {
      return (await response.json()) as ApiResult
    } catch {
      return { error: 'The server returned an unreadable response.' }
    }
  }

  async function uploadFile() {
    if (!file) {
      setMessage('Choose a CSV file first.')
      return
    }

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setMessage('Choose a file with the .csv extension.')
      return
    }

    if (file.size < 1 || file.size > 10 * 1024 * 1024) {
      setMessage('The CSV must be between 1 byte and 10 MiB.')
      return
    }

    setBusy(true)
    setMessage('')
    setErrors([])
    setSummary('')

    try {
      const response = await fetch('/api/data-x/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'text/csv',
          'x-datax-institution-id': institutionId,
          'x-datax-batch-id': batchId,
          'x-datax-filename': file.name,
        },
        body: file,
      })

      const result = await readResult(response)

      if (!response.ok) {
        setMessage(result.error || 'The upload failed.')
        return
      }

      setUploaded(true)
      setMessage(`Uploaded ${result.filename || file.name}. You can now validate the CSV.`)
      setFile(null)
      router.refresh()
    } catch {
      setMessage('The upload request failed. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function validateFile() {
    setBusy(true)
    setMessage('')
    setErrors([])
    setErrorsTruncated(false)
    setSummary('')

    try {
      const response = await fetch('/api/data-x/validate', {
        method: 'POST',
        headers: {
          'x-datax-institution-id': institutionId,
          'x-datax-batch-id': batchId,
        },
      })

      const result = await readResult(response)

      if (result.status) {
        setBatchStatus(result.status)
      }

      if (Array.isArray(result.errors)) {
        setErrors(result.errors)
      }

      setErrorsTruncated(Boolean(result.errorsTruncated))

      if (result.status === 'validated') {
        setMessage('Validation passed. Review the batch, then commit it when ready.')
        setSummary(
          `Rows: ${result.rowsTotal ?? 0} total, ${result.rowsValid ?? 0} valid, ${result.rowsRejected ?? 0} rejected.`,
        )
      } else if (result.status === 'failed') {
        setMessage('Validation failed. Correct the CSV and create a fresh draft batch before uploading again.')
        setSummary(
          `Rows: ${result.rowsTotal ?? 0} total, ${result.rowsValid ?? 0} valid, ${result.rowsRejected ?? 0} rejected.`,
        )
      } else if (!response.ok) {
        setMessage(result.error || 'The server could not validate this batch.')
      } else {
        setMessage(result.error || result.message || 'Validation finished.')
      }

      router.refresh()
    } catch {
      setMessage('The validation request failed. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function commitBatch() {
    const confirmed = window.confirm(
      'Commit this validated batch? This will permanently add its metric records. The whole batch will be rejected if its records duplicate metrics already committed for this institution.',
    )

    if (!confirmed) return

    setBusy(true)
    setMessage('')
    setErrors([])
    setSummary('')

    try {
      const response = await fetch('/api/data-x/commit', {
        method: 'POST',
        headers: {
          'x-datax-institution-id': institutionId,
          'x-datax-batch-id': batchId,
        },
      })

      const result = await readResult(response)

      if (!response.ok) {
        setMessage(result.error || 'The batch could not be committed. No success is assumed.')
        return
      }

      setBatchStatus('committed')
      setMessage(`Batch committed successfully. ${result.rowsCommitted ?? 0} metric records were added.`)
      setSummary('Analytics will include this batch now that it is committed.')
      router.refresh()
    } catch {
      setMessage('The commit request failed. Refresh the page and check the batch status before retrying.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="workflow-form" aria-label="CSV import workflow">
      <h3>CSV import workflow</h3>
      <p className="form-note">
        Upload a CSV, validate every row, then commit only if validation passes.
        Maximum file size: 10 MiB.
      </p>

      {batchStatus === 'draft' && !uploaded ? (
        <>
          <label className="workflow-field">
            <span>Choose CSV file</span>
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          {file ? (
            <p className="form-note">
              Selected: {file.name} ({(file.size / 1024).toFixed(1)} KiB)
            </p>
          ) : null}
          <button type="button" disabled={busy || !file} onClick={uploadFile}>
            {busy ? 'Working…' : 'Upload CSV'}
          </button>
        </>
      ) : null}

      {batchStatus === 'draft' && uploaded ? (
        <button type="button" disabled={busy} onClick={validateFile}>
          {busy ? 'Working…' : 'Validate CSV'}
        </button>
      ) : null}

      {batchStatus === 'validated' ? (
        <>
          <p className="form-note">
            Validation passed. Committing will add the batch to the institution’s analytics.
          </p>
          <button type="button" disabled={busy} onClick={commitBatch}>
            {busy ? 'Working…' : 'Commit validated batch'}
          </button>
        </>
      ) : null}

      {batchStatus === 'failed' ? (
        <p className="form-note">
          This batch failed validation. Create a new draft after correcting the CSV.
        </p>
      ) : null}

      {batchStatus === 'committed' ? (
        <p className="form-note">This batch has been committed.</p>
      ) : null}

      {message ? (
        <p className="operation-status" role="status" aria-live="polite">
          {message}
        </p>
      ) : null}

      {summary ? <p className="form-note">{summary}</p> : null}

      {errors.length > 0 ? (
        <div>
          <h4>Validation errors</h4>
          <p className="form-note">
            Fix the reported issues in your source CSV. Row numbers refer to the CSV file.
          </p>
          <ul className="record-list">
            {errors.map((error, index) => (
              <li className="record-list-item" key={`${error.row}-${error.field}-${index}`}>
                <div>
                  <strong>Row {error.row} · {error.field}</strong>
                  <span>{error.message}</span>
                </div>
              </li>
            ))}
          </ul>
          {errorsTruncated ? (
            <p className="form-note">
              Only the first set of errors is shown. Additional errors were omitted from the response.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
