
import 'server-only'

import { and, asc, eq, inArray } from 'drizzle-orm'
import { hasDashboardRole } from '@/lib/auth/session'
import type { SessionUser } from '@/lib/auth/session'
import { getDb } from '@/lib/db'
import {
  dataxInstitutionMemberships,
  dataxInstitutions,
  dataxLabRooms,
} from '@/lib/db/schema'

export type DataXLabStatus =
  | 'ready'
  | 'not-configured'
  | 'schema-not-ready'
  | 'unavailable'

export async function getDataXLabWorkspace(user: SessionUser) {
  const db = getDb()

  if (!db) {
    return {
      status: 'not-configured' as const,
      institutions: [],
      rooms: [],
    }
  }

  const isGlobalLabAdmin =
    hasDashboardRole(user, 'data_x_admin')

  try {
    const eligibleStatuses = ['pilot', 'active']

    const institutions = isGlobalLabAdmin
      ? await db
          .select({
            institutionId: dataxInstitutions.id,
            institutionName: dataxInstitutions.name,
            institutionSlug: dataxInstitutions.slug,
            institutionStatus: dataxInstitutions.status,
            role: dataxInstitutionMemberships.role,
          })
          .from(dataxInstitutions)
          .leftJoin(
            dataxInstitutionMemberships,
            and(
              eq(
                dataxInstitutionMemberships.institutionId,
                dataxInstitutions.id,
              ),
              eq(dataxInstitutionMemberships.userId, user.id),
              eq(dataxInstitutionMemberships.status, 'active'),
            ),
          )
          .where(and(inArray(dataxInstitutions.status, eligibleStatuses), eq(dataxInstitutions.labAccessGranted, true)))
          .orderBy(asc(dataxInstitutions.name))
      : await db
          .select({
            institutionId: dataxInstitutions.id,
            institutionName: dataxInstitutions.name,
            institutionSlug: dataxInstitutions.slug,
            institutionStatus: dataxInstitutions.status,
            role: dataxInstitutionMemberships.role,
          })
          .from(dataxInstitutionMemberships)
          .innerJoin(
            dataxInstitutions,
            eq(
              dataxInstitutionMemberships.institutionId,
              dataxInstitutions.id,
            ),
          )
          .where(
            and(
              eq(dataxInstitutionMemberships.userId, user.id),
              eq(dataxInstitutionMemberships.status, 'active'),
              inArray(dataxInstitutions.status, eligibleStatuses),
              eq(dataxInstitutions.labAccessGranted, true),
            ),
          )
          .orderBy(asc(dataxInstitutions.name))

    const institutionIds = institutions.map(
      (institution) => institution.institutionId,
    )

    const rooms =
      institutionIds.length > 0
        ? await db
            .select({
              id: dataxLabRooms.id,
              institutionId: dataxLabRooms.institutionId,
              name: dataxLabRooms.name,
              description: dataxLabRooms.description,
              status: dataxLabRooms.status,
              createdAt: dataxLabRooms.createdAt,
            })
            .from(dataxLabRooms)
            .where(
              and(
                inArray(dataxLabRooms.institutionId, institutionIds),
                eq(dataxLabRooms.status, 'active'),
              ),
            )
            .orderBy(asc(dataxLabRooms.name))
        : []

    return { status: 'ready' as const, institutions, rooms }
  } catch (error) {
    const code = (error as { code?: string })?.code

    if (code === '42P01') {
      return {
        status: 'schema-not-ready' as const,
        institutions: [],
        rooms: [],
      }
    }

    console.error(
      '[data-x-lab] Workspace lookup failed.',
      error instanceof Error ? error.name : 'UnknownError',
    )

    return {
      status: 'unavailable' as const,
      institutions: [],
      rooms: [],
    }
  }
}
