
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { TextDecoder } from 'node:util'
import { NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import { getSessionUser } from '@/lib/auth/server'
import { validateDataXCsv } from '@/lib/data-x/csv-validation.mjs'
import { getPool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const IMPORT_ROLES = new Set([
  'institution_admin',
  'programme_lead',
  'analyst',
])

function jsonError(error: string, status: number) {
  return NextResponse.json(
    { error },
    { status, headers: { 'Cache-Control': 'no-store' } },
  )
}

function getUploadDirectory() {
  const configured = process.env.DATAX_UPLOAD_DIR

  if (process.env.NODE_ENV === 'production') {
    if (!configured || !path.isAbsolute(configured)) {
      throw new Error('DATAX_UPLOAD_DIR must be an absolute path in production.')
    }

    const root = path.resolve(/* turbopackIgnore: true */ process.cwd())
    const directory = path.resolve(configured)
    const relative = path.relative(root, directory)

    if (
      relative === '' ||
      (!relative.startsWith('..' + path.sep) &&
        relative !== '..' &&
        !path.isAbsolute(relative))
    ) {
      throw new Error(
        'Production upload storage must be outside the application directory.',
      )
    }

    return directory
  }

  return path.resolve(configured || '.datax-uploads')
}

export async function POST(request: Request) {
  const user = await getSessionUser()

  if (!user) {
    return jsonError('Authentication required.', 401)
  }

  const origin = request.headers.get('origin')

  if (origin && origin !== new URL(request.url).origin) {
    return jsonError('Cross-origin commit rejected.', 403)
  }

  const institutionId =
    request.headers.get('x-datax-institution-id') || ''
  const batchId = request.headers.get('x-datax-batch-id') || ''

  if (
    !UUID_PATTERN.test(institutionId) ||
    !UUID_PATTERN.test(batchId)
  ) {
    return jsonError('Valid institution and batch IDs are required.', 400)
  }

  const pool = getPool()

  if (!pool) {
    return jsonError('Database unavailable.', 503)
  }

  let storageDirectory: string

  try {
    storageDirectory = getUploadDirectory()
  } catch {
    return jsonError('Private upload storage is not configured correctly.', 500)
  }

  let client: PoolClient | undefined
  let transactionStarted = false

  try {
    client = await pool.connect()
    await client.query('BEGIN')
    transactionStarted = true

    const membership = await client.query(
      `SELECT role
         FROM public.datax_institution_memberships
        WHERE institution_id = $1
          AND user_id = $2
          AND status = 'active'
        LIMIT 1`,
      [institutionId, user.id],
    )

    if (
      membership.rowCount !== 1 ||
      !IMPORT_ROLES.has(membership.rows[0].role)
    ) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError(
        'Active import permission for this institution is required.',
        403,
      )
    }

    // Serialize commits for this institution before locking a batch.
    const institutionResult = await client.query(
      `SELECT id
         FROM public.datax_institutions
        WHERE id = $1
        FOR UPDATE`,
      [institutionId],
    )

    if (institutionResult.rowCount !== 1) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError('Institution not found.', 404)
    }

    const batchResult = await client.query(
      `SELECT id, institution_id, status, source_checksum,
              rows_total, rows_valid, rows_rejected
         FROM public.datax_import_batches
        WHERE id = $1 AND institution_id = $2
        FOR UPDATE`,
      [batchId, institutionId],
    )

    if (batchResult.rowCount !== 1) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError('Import batch not found for this institution.', 404)
    }

    const batch = batchResult.rows[0]

    if (batch.status !== 'validated' || !batch.source_checksum) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError(
        'Only a validated batch with an uploaded CSV can be committed.',
        409,
      )
    }

    if (
      Number(batch.rows_total) < 1 ||
      Number(batch.rows_valid) !== Number(batch.rows_total) ||
      Number(batch.rows_rejected) !== 0
    ) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError(
        'Batch row counts are inconsistent. Validate a fresh draft.',
        409,
      )
    }

    const filePath = path.join(storageDirectory, `${batchId}.csv`)
    const fileBuffer = await readFile(filePath)

    if (fileBuffer.length === 0 || fileBuffer.length > MAX_UPLOAD_BYTES) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError(
        'The stored CSV is empty or exceeds the 10 MiB limit.',
        422,
      )
    }

    const checksum = createHash('sha256')
      .update(fileBuffer)
      .digest('hex')

    if (checksum !== batch.source_checksum) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError(
        'The stored CSV checksum does not match its upload record.',
        409,
      )
    }

    let csvText: string

    try {
      csvText = new TextDecoder('utf-8', { fatal: true }).decode(fileBuffer)

      if (csvText.includes('\u0000')) {
        throw new Error('NUL_BYTE')
      }
    } catch {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError('The stored file is not valid UTF-8 CSV text.', 422)
    }

    // Revalidate the exact file immediately before committing.
    const result = validateDataXCsv(csvText)

    if (
      !result.ok ||
      result.rows.length !== Number(batch.rows_total) ||
      result.rowsValid !== Number(batch.rows_valid) ||
      result.rowsRejected !== Number(batch.rows_rejected)
    ) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError(
        'The CSV no longer matches its validated batch. Create a fresh draft.',
        409,
      )
    }

    // Reject the entire batch if any tuple already exists in a committed batch.
    const duplicateResult = await client.query(
      `WITH incoming AS (
         SELECT *
           FROM jsonb_to_recordset($1::jsonb) AS item(
             metric_key text,
             programme text,
             cohort_label text,
             period_start date,
             period_end date,
             metric_value numeric
           )
       )
       SELECT incoming.metric_key,
              incoming.programme,
              incoming.cohort_label,
              incoming.period_start,
              incoming.period_end
         FROM incoming
         JOIN public.datax_metric_records existing
           ON existing.institution_id = $2
          AND existing.metric_key = incoming.metric_key
          AND existing.programme = incoming.programme
          AND existing.cohort_label = incoming.cohort_label
          AND existing.period_start = incoming.period_start
          AND existing.period_end = incoming.period_end
         JOIN public.datax_import_batches existing_batch
           ON existing_batch.id = existing.source_batch_id
          AND existing_batch.institution_id = existing.institution_id
          AND existing_batch.status = 'committed'
        LIMIT 1`,
      [JSON.stringify(result.rows), institutionId],
    )

    if (duplicateResult.rowCount && duplicateResult.rowCount > 0) {
      const duplicate = duplicateResult.rows[0]

      await client.query('ROLLBACK')
      transactionStarted = false

      return NextResponse.json(
        {
          error:
            'This batch contains a metric tuple already present in a committed batch for this institution. No rows were committed.',
          duplicate: {
            metric_key: duplicate.metric_key,
            programme: duplicate.programme,
            cohort_label: duplicate.cohort_label,
            period_start: duplicate.period_start,
            period_end: duplicate.period_end,
          },
        },
        { status: 409, headers: { 'Cache-Control': 'no-store' } },
      )
    }

    const insertResult = await client.query(
      `INSERT INTO public.datax_metric_records
         (institution_id, source_batch_id, metric_key, programme,
          cohort_label, period_start, period_end, metric_value)
       SELECT $2, $3, incoming.metric_key, incoming.programme,
              incoming.cohort_label, incoming.period_start,
              incoming.period_end, incoming.metric_value
         FROM jsonb_to_recordset($1::jsonb) AS incoming(
           metric_key text,
           programme text,
           cohort_label text,
           period_start date,
           period_end date,
           metric_value numeric
         )`,
      [JSON.stringify(result.rows), institutionId, batchId],
    )

    if (insertResult.rowCount !== result.rows.length) {
      throw new Error('Unexpected metric insert count.')
    }

    const updateResult = await client.query(
      `UPDATE public.datax_import_batches
          SET status = 'committed',
              committed_at = now()
        WHERE id = $1
          AND institution_id = $2
          AND status = 'validated'
          AND source_checksum = $3`,
      [batchId, institutionId, checksum],
    )

    if (updateResult.rowCount !== 1) {
      throw new Error('Batch status changed during commit.')
    }

    await client.query(
      `INSERT INTO public.platform_audit_log
        (actor_user_id, module_key, action, entity_type, entity_id, metadata)
       VALUES ($1, 'data_x', 'import.batch.committed',
               'datax_import_batch', $2, $3::jsonb)`,
      [
        user.id,
        batchId,
        JSON.stringify({
          institutionId,
          sha256: checksum,
          rowsCommitted: insertResult.rowCount,
        }),
      ],
    )

    await client.query('COMMIT')
    transactionStarted = false

    return NextResponse.json(
      {
        ok: true,
        batchId,
        status: 'committed',
        rowsCommitted: insertResult.rowCount,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    if (transactionStarted && client) {
      try {
        await client.query('ROLLBACK')
      } catch {
        // Preserve the original error.
      }
    }

    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return jsonError(
        'The uploaded CSV was not found in private storage.',
        409,
      )
    }

    console.error(
      '[data-x commit] Commit failed.',
      error instanceof Error ? error.name : 'UnknownError',
    )

    return jsonError(
      'Commit failed. The database transaction was rolled back.',
      500,
    )
  } finally {
    client?.release()
  }
}
