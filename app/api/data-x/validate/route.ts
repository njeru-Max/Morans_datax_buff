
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
const MAX_RETURNED_ERRORS = 200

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
    return jsonError('Cross-origin validation rejected.', 403)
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

    const batchResult = await client.query(
      `SELECT id, institution_id, status, source_checksum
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

    if (batch.status !== 'draft' || !batch.source_checksum) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError(
        'Only a draft batch with an uploaded CSV can be validated.',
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
        'The stored CSV checksum does not match its upload record. Contact an administrator.',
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

    const result = validateDataXCsv(csvText)
    const nextStatus = result.ok ? 'validated' : 'failed'


    const updateResult = await client.query(
      `UPDATE public.datax_import_batches
          SET status = $1,
              rows_total = $2,
              rows_valid = $3,
              rows_rejected = $4,
              validated_at = CASE WHEN $1 = 'validated' THEN now() ELSE NULL END
        WHERE id = $5
          AND institution_id = $6
          AND status = 'draft'
          AND source_checksum = $7`,
      [
        nextStatus,
        result.rowsTotal,
        result.rowsValid,
        result.rowsRejected,
        batchId,
        institutionId,
        checksum,
      ],
    )

    if (updateResult.rowCount !== 1) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError(
        'The batch changed during validation. Please create a fresh draft and retry.',
        409,
      )
    }

    await client.query(
      `INSERT INTO public.platform_audit_log
        (actor_user_id, module_key, action, entity_type, entity_id, metadata)
       VALUES ($1, 'data_x', $2, 'datax_import_batch', $3, $4::jsonb)`,
      [
        user.id,
        result.ok ? 'import.validation.passed' : 'import.validation.failed',
        batchId,
        JSON.stringify({
          institutionId,
          sha256: checksum,
          rowsTotal: result.rowsTotal,
          rowsValid: result.rowsValid,
          rowsRejected: result.rowsRejected,
          errorCount: result.errors.length,
        }),
      ],
    )

    await client.query('COMMIT')
    transactionStarted = false

    return NextResponse.json(
      {
        ok: result.ok,
        batchId,
        status: nextStatus,
        rowsTotal: result.rowsTotal,
        rowsValid: result.rowsValid,
        rowsRejected: result.rowsRejected,
        errorCount: result.errors.length,
        errors: result.errors.slice(0, MAX_RETURNED_ERRORS),
        errorsTruncated: result.errors.length > MAX_RETURNED_ERRORS,
      },
      {
        status: result.ok ? 200 : 422,
        headers: { 'Cache-Control': 'no-store' },
      },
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
      '[data-x validate] Validation failed.',
      error instanceof Error ? error.name : 'UnknownError',
    )

    return jsonError('Validation failed. The batch was not committed.', 500)
  } finally {
    client?.release()
  }
}
