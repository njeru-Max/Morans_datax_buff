
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, link, unlink } from 'node:fs/promises'
import path from 'node:path'
import { TextDecoder } from 'node:util'
import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth/server'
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
      throw new Error('Production upload storage must be outside the application directory.')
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

  // Browser uploads must originate from this same application origin.
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError('Cross-origin upload rejected.', 403)
  }

  const institutionId = request.headers.get('x-datax-institution-id') || ''
  const batchId = request.headers.get('x-datax-batch-id') || ''
  const filename = request.headers.get('x-datax-filename') || ''
  const contentType = request.headers.get('content-type') || ''

  if (
    !UUID_PATTERN.test(institutionId) ||
    !UUID_PATTERN.test(batchId) ||
    filename.length < 5 ||
    filename.length > 180 ||
    !/\.csv$/i.test(filename) ||
    /[/\\\u0000-\u001f\u007f]/.test(filename) ||
    !/^text\/csv(?:\s*;|$)/i.test(contentType)
  ) {
    return jsonError('Invalid upload metadata. Supply a CSV file and valid batch IDs.', 400)
  }

  const declaredLength = request.headers.get('content-length')
  if (declaredLength !== null) {
    const size = Number(declaredLength)
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES) {
      return jsonError('The CSV must be between 1 byte and 10 MiB.', 413)
    }
  }

  if (!request.body) {
    return jsonError('The request contains no file data.', 400)
  }

  const pool = getPool()
  if (!pool) {
    return jsonError('Database unavailable.', 503)
  }

  let storageDirectory: string
  try {
    storageDirectory = getUploadDirectory()
    await mkdir(storageDirectory, { recursive: true, mode: 0o700 })
  } catch {
    return jsonError('Private upload storage is not configured correctly.', 500)
  }

  const temporaryPath = path.join(storageDirectory, `${randomUUID()}.part`)
  const finalPath = path.join(storageDirectory, `${batchId}.csv`)

  let client
  let temporaryCreated = false
  let finalCreated = false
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
      return jsonError('Active import permission for this institution is required.', 403)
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

    if (batch.status !== 'draft' || batch.source_checksum !== null) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return jsonError('Only an empty draft batch can receive its first upload.', 409)
    }

    // "wx" prevents accidentally opening an existing temporary file.
    const file = await open(temporaryPath, 'wx', 0o600)
    temporaryCreated = true

    const reader = request.body.getReader()
    const hash = createHash('sha256')
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let totalBytes = 0

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        totalBytes += value.byteLength
        if (totalBytes > MAX_UPLOAD_BYTES) {
          await reader.cancel()
          throw new Error('UPLOAD_TOO_LARGE')
        }

        // Reject invalid UTF-8, binary/NUL content, and empty files.
        const text = decoder.decode(value, { stream: true })
        if (text.includes('\u0000')) {
          throw new Error('INVALID_CSV_TEXT')
        }

        hash.update(value)
        await file.write(value)
      }

      const remainingText = decoder.decode()
      if (remainingText.includes('\u0000')) {
        throw new Error('INVALID_CSV_TEXT')
      }

      if (totalBytes === 0) {
        throw new Error('EMPTY_UPLOAD')
      }

      await file.sync()

      const checksum = hash.digest('hex')

      // Hard-link creation fails if a final file already exists.
      // This prevents replacing an existing stored original.
      await link(temporaryPath, finalPath)
      finalCreated = true

      await unlink(temporaryPath)
      temporaryCreated = false

      const updated = await client.query(
        `UPDATE public.datax_import_batches
            SET original_filename = $1,
               source_checksum = $2
          WHERE id = $3
            AND institution_id = $4
            AND status = 'draft'
            AND source_checksum IS NULL
          RETURNING source_checksum`,
        [filename, checksum, batchId, institutionId],
      )

      if(
        updated.rowCount !== 1 ||
        updated.rows[0].source_checksum !== checksum
      ) {
        throw new Error('BATCH_UPDATE_FAILED')
      }
      await client.query(
        `INSERT INTO public.platform_audit_log
          (actor_user_id, module_key, action, entity_type, entity_id, metadata)
         VALUES ($1, 'data_x', 'import.file.uploaded',
                 'datax_import_batch', $2, $3::jsonb)`,
        [
          user.id,
          batchId,
          JSON.stringify({
            institutionId,
            filename,
            bytes: totalBytes,
            sha256: checksum,
          }),
        ],
      )

      await client.query('COMMIT')
      transactionStarted = false
      finalCreated = false

      return NextResponse.json(
        {
          ok: true,
          batchId,
          filename,
          bytes: totalBytes,
          sha256: checksum,
          status: 'draft',
        },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    } finally {
      await file.close()
    }
  } catch (error) {
    if (transactionStarted && client) {
      try {
        await client.query('ROLLBACK')
      } catch {
        // Preserve the original failure.
      }
    }

    if (temporaryCreated) {
      await unlink(temporaryPath).catch(() => {})
    }

    if (finalCreated) {
      await unlink(finalPath).catch(() => {})
    }

    if (error instanceof Error && error.message === 'UPLOAD_TOO_LARGE') {
      return jsonError('The CSV exceeds the 10 MiB upload limit.', 413)
    }

    if (error instanceof Error && error.message === 'INVALID_CSV_TEXT') {
      return jsonError('The uploaded file is not valid UTF-8 CSV text.', 400)
    }

    if (error instanceof TypeError) {
      return jsonError('The uploaded file contains invalid UTF-8 text.', 400)
    }

    if (error instanceof Error && error.message === 'EMPTY_UPLOAD') {
      return jsonError('The uploaded file is empty.', 400)
    }

    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'EEXIST'
    ) {
      return jsonError('A stored file already exists for this batch. Contact an administrator.', 409)
    }

    console.error(
      '[data-x upload] Upload failed.',
      error instanceof Error ? error.name : 'UnknownError',
    )

    return jsonError('Upload failed. The batch was not marked as validated.', 500)
  } finally {
    client?.release()
  }
}
