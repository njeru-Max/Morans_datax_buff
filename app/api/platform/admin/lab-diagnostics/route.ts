import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth/server'
import { hasDashboardRole } from '@/lib/auth/session'
import { getPool } from '@/lib/db'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const checks = [
  {
    name: 'institution_lab_access_columns',
    sql: `SELECT lab_access_granted, lab_access_granted_at,
                 lab_access_granted_by_user_id
          FROM public.datax_institutions LIMIT 0`,
  },
  {
    name: 'institution_memberships',
    sql: 'SELECT 1 FROM public.datax_institution_memberships LIMIT 0',
  },
  {
    name: 'lab_rooms',
    sql: 'SELECT 1 FROM public.datax_lab_rooms LIMIT 0',
  },
  {
    name: 'lab_messages',
    sql: 'SELECT 1 FROM public.datax_lab_messages LIMIT 0',
  },
  {
    name: 'lab_chat_clears',
    sql: 'SELECT 1 FROM public.datax_lab_chat_clears LIMIT 0',
  },
  {
    name: 'lab_projects',
    sql: 'SELECT 1 FROM public.datax_lab_projects LIMIT 0',
  },
  {
    name: 'lab_project_files',
    sql: 'SELECT 1 FROM public.datax_lab_project_files LIMIT 0',
  },
  {
    name: 'lab_project_folders',
    sql: 'SELECT 1 FROM public.datax_lab_project_folders LIMIT 0',
  },
] as const

export async function GET() {
  const headers = { 'Cache-Control': 'no-store' }

  const user = await getSessionUser()

  if (!user) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401, headers },
    )
  }

  if (
    !hasDashboardRole(user, 'data_x_admin') &&
    !hasDashboardRole(user, 'platform_admin')
  ) {
    return NextResponse.json(
      { error: 'Administrator access required.' },
      { status: 403, headers },
    )
  }

  const pool = getPool()

  if (!pool) {
    return NextResponse.json(
      { status: 'not-configured' as const, checks: [] },
      { status: 503, headers },
    )
  }

  const results = []

  for (const check of checks) {
    try {
      await pool.query(check.sql)
      results.push({ name: check.name, status: 'ok' })
    } catch (error) {
      const rawCode = (error as { code?: unknown })?.code
      const code =
        typeof rawCode === 'string' && /^[0-9A-Z]{5}$/.test(rawCode)
          ? rawCode
          : 'UNKNOWN'

      console.error('[lab-diagnostics] Schema check failed.', {
        check: check.name,
        code,
      })

      results.push({ name: check.name, status: 'failed', code })
    }
  }

  return NextResponse.json(
    {
      status: results.every((result) => result.status === 'ok')
        ? 'ready'
        : 'issues-found',
      checks: results,
    },
    { headers },
  )
}
