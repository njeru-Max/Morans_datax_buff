import 'server-only'

import { and, asc, eq, inArray } from 'drizzle-orm'
import { hasDashboardRole } from '@/lib/auth/session'
import type { SessionUser } from '@/lib/auth/session'
import { getDb } from '@/lib/db'
import {
  dataxInstitutionMemberships,
  dataxInstitutions,
  dataxLabProjectFiles,
  dataxLabProjectFolders,
  dataxLabProjects,
} from '@/lib/db/schema'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function getDataXLabProject(
  user: SessionUser,
  projectId: string,
) {
  if (!UUID_PATTERN.test(projectId)) {
    return { status: 'not-found' as const }
  }

  const db = getDb()

  if (!db) {
    return { status: 'unavailable' as const }
  }

  const isGlobalAdmin = hasDashboardRole(user, 'data_x_admin')

  const [project] = await db
    .select({
      id: dataxLabProjects.id,
      institutionId: dataxLabProjects.institutionId,
      createdByUserId: dataxLabProjects.createdByUserId,
      name: dataxLabProjects.name,
      description: dataxLabProjects.description,
      updatedAt: dataxLabProjects.updatedAt,
      institutionName: dataxInstitutions.name,
    })
    .from(dataxLabProjects)
    .innerJoin(
      dataxInstitutions,
      eq(dataxInstitutions.id, dataxLabProjects.institutionId),
    )
    .where(
      and(
        eq(dataxLabProjects.id, projectId),
        eq(dataxLabProjects.status, 'active'),
        inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
      ),
    )
    .limit(1)

  if (!project) {
    return { status: 'not-found' as const }
  }

  let membershipRole: string | null = null

  if (!isGlobalAdmin) {
    const [membership] = await db
      .select({ role: dataxInstitutionMemberships.role })
      .from(dataxInstitutionMemberships)
      .where(
        and(
          eq(
            dataxInstitutionMemberships.institutionId,
            project.institutionId,
          ),
          eq(dataxInstitutionMemberships.userId, user.id),
          eq(dataxInstitutionMemberships.status, 'active'),
        ),
      )
      .limit(1)

    if (!membership) {
      return { status: 'access-denied' as const }
    }

    membershipRole = membership.role
  }

  const canManageAnyProject =
    isGlobalAdmin ||
    membershipRole === 'institution_admin' ||
    membershipRole === 'programme_lead'


  const [files, folders, canEdit] = await Promise.all([
    db
      .select({
        id: dataxLabProjectFiles.id,
        filename: dataxLabProjectFiles.filename,
        language: dataxLabProjectFiles.language,
        content: dataxLabProjectFiles.content,
        updatedAt: dataxLabProjectFiles.updatedAt,
      })
      .from(dataxLabProjectFiles)
      .where(eq(dataxLabProjectFiles.projectId, project.id))
      .orderBy(asc(dataxLabProjectFiles.filename)),

    db
      .select({
        id: dataxLabProjectFolders.id,
        path: dataxLabProjectFolders.path,
        updatedAt: dataxLabProjectFolders.updatedAt,
      })
      .from(dataxLabProjectFolders)
      .where(eq(dataxLabProjectFolders.projectId, project.id))
      .orderBy(asc(dataxLabProjectFolders.path)),

    Promise.resolve(
      project.createdByUserId === user.id || canManageAnyProject,
    ),
  ])

  return {
    status: 'ready' as const,
    project,
    files,
    folders,
    canEdit,
  }
}

export async function getDataXLabProjects(
  user: SessionUser,
  institutionIds: string[],
) {
  if (institutionIds.length === 0) {
    return []
  }

  const db = getDb()

  if (!db) {
    return []
  }

  const isGlobalAdmin = hasDashboardRole(user, 'data_x_admin')

  const conditions = [
    inArray(dataxLabProjects.institutionId, institutionIds),
    eq(dataxLabProjects.status, 'active'),
    inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
  ]

  const query = db
    .select({
      id: dataxLabProjects.id,
      institutionId: dataxLabProjects.institutionId,
      createdByUserId: dataxLabProjects.createdByUserId,
      name: dataxLabProjects.name,
      description: dataxLabProjects.description,
      updatedAt: dataxLabProjects.updatedAt,
    })
    .from(dataxLabProjects)
    .innerJoin(
      dataxInstitutions,
      eq(dataxInstitutions.id, dataxLabProjects.institutionId),
    )

  if (isGlobalAdmin) {
    return query
      .where(and(...conditions))
      .orderBy(asc(dataxLabProjects.name))
  }

  return db
    .select({
      id: dataxLabProjects.id,
      institutionId: dataxLabProjects.institutionId,
      createdByUserId: dataxLabProjects.createdByUserId,
      name: dataxLabProjects.name,
      description: dataxLabProjects.description,
      updatedAt: dataxLabProjects.updatedAt,
    })
    .from(dataxLabProjects)
    .innerJoin(
      dataxInstitutions,
      eq(dataxInstitutions.id, dataxLabProjects.institutionId),
    )
    .innerJoin(
      dataxInstitutionMemberships,
      and(
        eq(
          dataxInstitutionMemberships.institutionId,
          dataxLabProjects.institutionId,
        ),
        eq(dataxInstitutionMemberships.userId, user.id),
        eq(dataxInstitutionMemberships.status, 'active'),
      ),
    )
    .where(and(...conditions))
    .orderBy(asc(dataxLabProjects.name))
}
