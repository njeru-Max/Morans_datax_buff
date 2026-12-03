 'use server'

import { and, eq, inArray } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireDashboardAdmin } from '@/lib/auth/session'
import { getDb } from '@/lib/db'
import {
  appUsers,
  moransHackathons,
  moransHostOrganizations,
  moransJudgeAssignments,
  platformAuditLog,
} from '@/lib/db/schema'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function formText(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

async function getActiveUser(
  tx: Parameters<Parameters<NonNullable<ReturnType<typeof getDb>>['transaction']>[0]>[0],
  userId: string,
) {
  const [user] = await tx
    .select({ id: appUsers.id })
    .from(appUsers)
    .where(and(eq(appUsers.id, userId), eq(appUsers.status, 'active')))
    .limit(1)

  return user
}

export async function reviewMoransHostOrganization(formData: FormData) {
  const admin = await requireDashboardAdmin('morans_admin', '/morans/admin')
  const organizationId = formText(formData, 'organizationId')
  const decision = formText(formData, 'decision')
  const db = getDb()

  if (
    !UUID_PATTERN.test(organizationId) ||
    !['approved', 'needs_information', 'rejected'].includes(decision)
  ) {
    redirect('/morans/admin?status=invalid-host-review')
  }

  if (!db) redirect('/morans/admin?status=database-unavailable')

  const outcome = await db.transaction(async (tx) => {
    const [organization] = await tx
      .update(moransHostOrganizations)
      .set({
        verificationStatus: decision,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(moransHostOrganizations.id, organizationId),
          inArray(moransHostOrganizations.verificationStatus, [
            'submitted',
            'needs_information',
          ]),
        ),
      )
      .returning({ id: moransHostOrganizations.id })

    if (!organization) return 'conflict' as const

    await tx.insert(platformAuditLog).values({
      actorUserId: admin.id,
      moduleKey: 'morans',
      action: `host.application.${decision}`,
      entityType: 'morans_host_organization',
      entityId: organization.id,
      metadata: { decision },
    })

    return 'success' as const
  })

  if (outcome === 'conflict') {
    redirect('/morans/admin?status=host-review-conflict')
  }

  revalidatePath('/morans/admin')
  revalidatePath('/platform/admin')
  revalidatePath('/morans/workspace')
  redirect('/morans/admin?status=host-reviewed')
}

export async function reviewMoransHackathon(formData: FormData) {
  const admin = await requireDashboardAdmin('morans_admin', '/morans/admin')
  const hackathonId = formText(formData, 'hackathonId')
  const decision = formText(formData, 'decision')
  const db = getDb()

  if (
    !UUID_PATTERN.test(hackathonId) ||
    !['approve', 'needs_information', 'reject'].includes(decision)
  ) {
    redirect('/morans/admin?status=invalid-event-review')
  }

  if (!db) redirect('/morans/admin?status=database-unavailable')

  const outcome = await db.transaction(async (tx) => {
    const [event] = await tx
      .select({
        id: moransHackathons.id,
        status: moransHackathons.status,
        hostType: moransHackathons.hostType,
        hostOrganizationId: moransHackathons.hostOrganizationId,
      })
      .from(moransHackathons)
      .where(eq(moransHackathons.id, hackathonId))
      .limit(1)

    if (
      !event ||
      !['submitted', 'under_review', 'needs_information'].includes(event.status)
    ) {
      return 'invalid-status' as const
    }

    if (decision === 'approve' && event.hostType === 'external') {
      if (!event.hostOrganizationId) return 'host-not-approved' as const

      const [organization] = await tx
        .select({
          verificationStatus: moransHostOrganizations.verificationStatus,
        })
        .from(moransHostOrganizations)
        .where(eq(moransHostOrganizations.id, event.hostOrganizationId))
        .limit(1)

      if (organization?.verificationStatus !== 'approved') {
        return 'host-not-approved' as const
      }
    }

    const status =
      decision === 'approve'
        ? 'published'
        : decision === 'reject'
          ? 'rejected'
          : 'needs_information'

    const [updatedEvent] = await tx
      .update(moransHackathons)
      .set({
        status,
        publishedAt: decision === 'approve' ? new Date() : undefined,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(moransHackathons.id, event.id),
          inArray(moransHackathons.status, [
            'submitted',
            'under_review',
            'needs_information',
          ]),
        ),
      )
      .returning({ id: moransHackathons.id })

    if (!updatedEvent) return 'invalid-status' as const

    await tx.insert(platformAuditLog).values({
      actorUserId: admin.id,
      moduleKey: 'morans',
      action: `hackathon.review.${decision}`,
      entityType: 'morans_hackathon',
      entityId: updatedEvent.id,
      metadata: { decision },
    })

    return 'reviewed' as const
  })

  if (outcome === 'invalid-status') {
    redirect('/morans/admin?status=event-review-conflict')
  }
  if (outcome === 'host-not-approved') {
    redirect('/morans/admin?status=host-not-approved')
  }

  revalidatePath('/morans/admin')
  revalidatePath('/platform/admin')
  revalidatePath('/morans')
  revalidatePath('/morans/workspace')
  redirect('/morans/admin?status=event-reviewed')
}

export async function assignMoransJudge(formData: FormData) {
  const admin = await requireDashboardAdmin('morans_admin', '/morans/admin')
  const hackathonId = formText(formData, 'hackathonId')
  const judgeUserId = formText(formData, 'judgeUserId')
  const db = getDb()

  if (!UUID_PATTERN.test(hackathonId) || !UUID_PATTERN.test(judgeUserId)) {
    redirect('/morans/admin?status=invalid-judge-assignment')
  }

  if (!db) redirect('/morans/admin?status=database-unavailable')

  const outcome = await db.transaction(async (tx) => {
    const targetUser = await getActiveUser(tx, judgeUserId)
    if (!targetUser) return 'user-not-found' as const

    const [event] = await tx
      .select({
        id: moransHackathons.id,
        status: moransHackathons.status,
      })
      .from(moransHackathons)
      .where(eq(moransHackathons.id, hackathonId))
      .limit(1)

    if (!event) return 'event-not-found' as const
    if (event.status !== 'published') return 'event-not-published' as const

    const [assignment] = await tx
      .insert(moransJudgeAssignments)
      .values({
        hackathonId,
        judgeUserId,
        assignedByUserId: admin.id,
        status: 'pending',
      })
      .onConflictDoNothing({
        target: [
          moransJudgeAssignments.hackathonId,
          moransJudgeAssignments.judgeUserId,
        ],
      })
      .returning({ id: moransJudgeAssignments.id })

    if (!assignment) return 'already-assigned' as const

    await tx.insert(platformAuditLog).values({
      actorUserId: admin.id,
      moduleKey: 'morans',
      action: 'judge.assignment.created',
      entityType: 'morans_judge_assignment',
      entityId: assignment.id,
      metadata: { hackathonId, judgeUserId },
    })

    return 'assigned' as const
  })

  if (outcome === 'user-not-found') {
    redirect('/morans/admin?status=user-not-found')
  }
  if (outcome === 'event-not-found') {
    redirect('/morans/admin?status=event-not-found')
  }
  if (outcome === 'event-not-published') {
    redirect('/morans/admin?status=event-not-published')
  }
  if (outcome === 'already-assigned') {
    redirect('/morans/admin?status=judge-already-assigned')
  }

  revalidatePath('/morans/admin')
  revalidatePath('/platform/admin')
  revalidatePath('/morans/workspace')
  redirect('/morans/admin?status=judge-assigned')
}