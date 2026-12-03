
'use server'

import { and, eq, inArray } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireDashboardAdmin, requireSessionUser } from '@/lib/auth/session'
import { getDb } from '@/lib/db'
import {
  appUsers,
  dataxImportBatches,
  dataxInstitutionMemberships,
  dataxInstitutions,
  platformAuditLog,
} from '@/lib/db/schema'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const DATA_X_ROLES = new Set([
  'institution_admin',
  'programme_lead',
  'analyst',
  'instructor',
  'viewer',
])

const IMPORT_ROLES = new Set([
  'institution_admin',
  'programme_lead',
  'analyst',
])

function formText(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

function validDate(value: string) {
  if (!DATE_PATTERN.test(value)) return false

  const parsed = new Date(`${value}T00:00:00.000Z`)

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  )
}

function refreshDataXPages() {
  revalidatePath('/data-x/admin')
  revalidatePath('/data-x')
  revalidatePath('/platform/admin')
}

// Existing import-draft workflow. Preserved.
export async function createDataXImportBatch(formData: FormData) {
  const user = await requireSessionUser('/data-x')
  const institutionId = formText(formData, 'institutionId')
  const filename = formText(formData, 'filename')
  const periodStart = formText(formData, 'periodStart')
  const periodEnd = formText(formData, 'periodEnd')
  const db = getDb()

  if (
    !UUID_PATTERN.test(institutionId) ||
    filename.length < 1 ||
    filename.length > 180 ||
    (periodStart && !validDate(periodStart)) ||
    (periodEnd && !validDate(periodEnd)) ||
    (periodStart && periodEnd && periodStart > periodEnd)
  ) {
    redirect('/data-x?status=invalid-import')
  }

  if (!db) {
    redirect('/data-x?status=database-unavailable')
  }

  const outcome = await db.transaction(async (tx) => {
    const [membership] = await tx
      .select({ role: dataxInstitutionMemberships.role })
      .from(dataxInstitutionMemberships)
      .where(
        and(
          eq(dataxInstitutionMemberships.institutionId, institutionId),
          eq(dataxInstitutionMemberships.userId, user.id),
          eq(dataxInstitutionMemberships.status, 'active'),
        ),
      )
      .limit(1)

    if (!membership || !IMPORT_ROLES.has(membership.role)) {
      return 'access-denied' as const
    }

    const [batch] = await tx
      .insert(dataxImportBatches)
      .values({
        institutionId,
        createdByUserId: user.id,
        originalFilename: filename,
        status: 'draft',
        periodStart: periodStart || null,
        periodEnd: periodEnd || null,
      })
      .returning({ id: dataxImportBatches.id })

    if (!batch) {
      throw new Error('Import draft could not be created.')
    }

    await tx.insert(platformAuditLog).values({
      actorUserId: user.id,
      moduleKey: 'data_x',
      action: 'import.draft.created',
      entityType: 'datax_import_batch',
      entityId: batch.id,
      metadata: { institutionId, filename },
    })

    return 'created' as const
  })

  if (outcome === 'access-denied') {
    redirect('/data-x?status=access-denied')
  }

  revalidatePath('/data-x')
  redirect('/data-x?status=batch-created')
}

// Activate a pilot institution or restore a suspended one;
// suspend a pilot or active institution without deleting its data.
export async function updateDataXInstitutionStatus(formData: FormData) {
  const admin = await requireDashboardAdmin(
    'data_x_admin',
    '/data-x/admin',
  )

  const institutionId = formText(formData, 'institutionId')
  const decision = formText(formData, 'decision')
  const db = getDb()

  if (
    !UUID_PATTERN.test(institutionId) ||
    !['activate', 'suspend'].includes(decision)
  ) {
    redirect('/data-x/admin?status=invalid-institution-action')
  }

  if (!db) {
    redirect('/data-x/admin?status=database-unavailable')
  }

  const nextStatus = decision === 'activate' ? 'active' : 'paused'
  const allowedCurrentStatuses =
    decision === 'activate' ? ['pilot', 'paused'] : ['pilot', 'active']

  const outcome = await db.transaction(async (tx) => {
    const [institution] = await tx
      .update(dataxInstitutions)
      .set({
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(dataxInstitutions.id, institutionId),
          inArray(dataxInstitutions.status, allowedCurrentStatuses),
        ),
      )
      .returning({ id: dataxInstitutions.id })

    if (!institution) return 'conflict' as const

    await tx.insert(platformAuditLog).values({
      actorUserId: admin.id,
      moduleKey: 'data_x',
      action: `institution.${decision === 'activate' ? 'activated' : 'suspended'}`,
      entityType: 'datax_institution',
      entityId: institution.id,
      metadata: { previousAllowedStatuses: allowedCurrentStatuses, nextStatus },
    })

    return 'updated' as const
  })

  if (outcome === 'conflict') {
    redirect('/data-x/admin?status=institution-status-conflict')
  }

  refreshDataXPages()
  redirect('/data-x/admin?status=institution-updated')
}

// Add a member or restore an existing suspended membership.
// User accounts and historical records are never deleted.
export async function grantDataXMembership(formData: FormData) {
  const admin = await requireDashboardAdmin(
    'data_x_admin',
    '/data-x/admin',
  )

  const institutionId = formText(formData, 'institutionId')
  const userId = formText(formData, 'userId')
  const role = formText(formData, 'role')
  const db = getDb()

  if (
    !UUID_PATTERN.test(institutionId) ||
    !UUID_PATTERN.test(userId) ||
    !DATA_X_ROLES.has(role)
  ) {
    redirect('/data-x/admin?status=invalid-membership')
  }

  if (!db) {
    redirect('/data-x/admin?status=database-unavailable')
  }

  const outcome = await db.transaction(async (tx) => {
    const [targetUser] = await tx
      .select({ id: appUsers.id })
      .from(appUsers)
      .where(
        and(
          eq(appUsers.id, userId),
          eq(appUsers.status, 'active'),
        ),
      )
      .limit(1)

    if (!targetUser) return 'user-not-found' as const

    const [institution] = await tx
      .select({
        id: dataxInstitutions.id,
        status: dataxInstitutions.status,
      })
      .from(dataxInstitutions)
      .where(eq(dataxInstitutions.id, institutionId))
      .limit(1)

    if (!institution) return 'institution-not-found' as const
    if (institution.status === 'paused') {
      return 'institution-suspended' as const
    }

    const [membership] = await tx
      .insert(dataxInstitutionMemberships)
      .values({
        institutionId,
        userId,
        role,
        status: 'active',
      })
      .onConflictDoUpdate({
        target: [
          dataxInstitutionMemberships.institutionId,
          dataxInstitutionMemberships.userId,
        ],
        set: { role, status: 'active' },
      })
      .returning({ id: dataxInstitutionMemberships.id })

    if (!membership) throw new Error('Membership could not be saved.')

    await tx.insert(platformAuditLog).values({
      actorUserId: admin.id,
      moduleKey: 'data_x',
      action: 'institution.membership.granted',
      entityType: 'datax_institution_membership',
      entityId: membership.id,
      metadata: { institutionId, userId, role },
    })

    return 'granted' as const
  })

  if (outcome === 'user-not-found') {
    redirect('/data-x/admin?status=user-not-found')
  }
  if (outcome === 'institution-not-found') {
    redirect('/data-x/admin?status=institution-not-found')
  }
  if (outcome === 'institution-suspended') {
    redirect('/data-x/admin?status=institution-suspended')
  }

  refreshDataXPages()
  redirect('/data-x/admin?status=membership-granted')
}

// Change the role of an existing active or suspended member.
export async function changeDataXMembershipRole(formData: FormData) {
  const admin = await requireDashboardAdmin(
    'data_x_admin',
    '/data-x/admin',
  )

  const membershipId = formText(formData, 'membershipId')
  const role = formText(formData, 'role')
  const db = getDb()

  if (
    !UUID_PATTERN.test(membershipId) ||
    !DATA_X_ROLES.has(role)
  ) {
    redirect('/data-x/admin?status=invalid-membership-role')
  }

  if (!db) {
    redirect('/data-x/admin?status=database-unavailable')
  }

  const outcome = await db.transaction(async (tx) => {
    const [membership] = await tx
      .update(dataxInstitutionMemberships)
      .set({ role })
      .where(
        and(
          eq(dataxInstitutionMemberships.id, membershipId),
          inArray(dataxInstitutionMemberships.status, ['active', 'suspended']),
        ),
      )
      .returning({
        id: dataxInstitutionMemberships.id,
        institutionId: dataxInstitutionMemberships.institutionId,
        userId: dataxInstitutionMemberships.userId,
      })

    if (!membership) return 'not-found' as const

    await tx.insert(platformAuditLog).values({
      actorUserId: admin.id,
      moduleKey: 'data_x',
      action: 'institution.membership.role_changed',
      entityType: 'datax_institution_membership',
      entityId: membership.id,
      metadata: {
        institutionId: membership.institutionId,
        userId: membership.userId,
        newRole: role,
      },
    })

    return 'updated' as const
  })

  if (outcome === 'not-found') {
    redirect('/data-x/admin?status=membership-not-found')
  }

  refreshDataXPages()
  redirect('/data-x/admin?status=membership-role-updated')
}

// Suspend or restore membership access without deleting its history.
export async function setDataXMembershipStatus(formData: FormData) {
  const admin = await requireDashboardAdmin(
    'data_x_admin',
    '/data-x/admin',
  )

  const membershipId = formText(formData, 'membershipId')
  const decision = formText(formData, 'decision')
  const db = getDb()

  if (
    !UUID_PATTERN.test(membershipId) ||
    !['suspend', 'restore'].includes(decision)
  ) {
    redirect('/data-x/admin?status=invalid-membership-status')
  }

  if (!db) {
    redirect('/data-x/admin?status=database-unavailable')
  }

  const nextStatus = decision === 'suspend' ? 'suspended' : 'active'
  const expectedStatus = decision === 'suspend' ? 'active' : 'suspended'

  const outcome = await db.transaction(async (tx) => {
    const [membership] = await tx
      .update(dataxInstitutionMemberships)
      .set({ status: nextStatus })
      .where(
        and(
          eq(dataxInstitutionMemberships.id, membershipId),
          eq(dataxInstitutionMemberships.status, expectedStatus),
        ),
      )
      .returning({
        id: dataxInstitutionMemberships.id,
        institutionId: dataxInstitutionMemberships.institutionId,
        userId: dataxInstitutionMemberships.userId,
      })

    if (!membership) return 'conflict' as const

    await tx.insert(platformAuditLog).values({
      actorUserId: admin.id,
      moduleKey: 'data_x',
      action: `institution.membership.${decision === 'suspend' ? 'suspended' : 'restored'}`,
      entityType: 'datax_institution_membership',
      entityId: membership.id,
      metadata: {
        institutionId: membership.institutionId,
        userId: membership.userId,
        previousStatus: expectedStatus,
        nextStatus,
      },
    })

    return 'updated' as const
  })

  if (outcome === 'conflict') {
    redirect('/data-x/admin?status=membership-status-conflict')
  }

  refreshDataXPages()
  redirect('/data-x/admin?status=membership-status-updated')
}
