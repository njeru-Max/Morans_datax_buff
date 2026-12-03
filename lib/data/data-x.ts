import 'server-only'

import { and, asc, count, desc, eq, inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'

import {
  appUsers,
  dataxImportBatches,
  dataxInstitutionMemberships,
  dataxInstitutions,
  dataxMetricRecords,
  platformAuditLog,
} from '@/lib/db/schema'

export type DataXWorkspaceStatus =
  | 'ready'
  | 'not-configured'
  | 'schema-not-ready'
  | 'unavailable'

export async function getDataXWorkspace(userId: string) {
  const db = getDb()

  if (!db) {
    return {
      status: 'not-configured' as const,
      institutions: [],
      recentBatches: [],
      memberships: [],
      eligibleUsers: [],
      metricRecords: [],
    }
  }

  try {
    const memberships = await db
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
        eq(dataxInstitutionMemberships.institutionId, dataxInstitutions.id),
      )
      .where(
        and(
          eq(dataxInstitutionMemberships.userId, userId),
          eq(dataxInstitutionMemberships.status, 'active'),
        ),
      )
      .orderBy(asc(dataxInstitutions.name))

    const institutionIds = memberships.map((membership) => membership.institutionId)

    if (institutionIds.length === 0) {
      return {
        status: 'ready' as const,
        institutions: [],
        recentBatches: [],
        metricRecords: [],
      }
    }

    const [
        batchCounts,
        validatedBatchCounts,
        metricCounts,
        recentBatches,
        metricRecords,
    ] = await Promise.all([
      // 1. All import batches for the user's active institutions.
        db
          .select({
            institutionId: dataxImportBatches.institutionId,
            value: count(),
          })
          .from(dataxImportBatches)
          .innerJoin(
            dataxInstitutionMemberships,
            and(
              eq(dataxImportBatches.institutionId, dataxInstitutionMemberships.institutionId),
              eq(dataxInstitutionMemberships.userId, userId),
              eq(dataxInstitutionMemberships.status, 'active'),
            ),
          )
          .where(inArray(dataxImportBatches.institutionId, institutionIds))
          .groupBy(dataxImportBatches.institutionId),

      // 2. Validated or committed import batches.
        db
          .select({
            institutionId: dataxImportBatches.institutionId,
            value: count(),
          })
          .from(dataxImportBatches)
          .innerJoin(
            dataxInstitutionMemberships,
            and(
              eq(dataxImportBatches.institutionId, dataxInstitutionMemberships.institutionId),
              eq(dataxInstitutionMemberships.userId, userId),
              eq(dataxInstitutionMemberships.status, 'active'),
            ),
          )
          .where(
            and(
              inArray(dataxImportBatches.institutionId, institutionIds),
              eq(dataxImportBatches.status, 'committed'),
            ),
          )
          .groupBy(dataxImportBatches.institutionId),

      // 3. Count only metrics from validated or committed batches.
        db
          .select({
            institutionId: dataxMetricRecords.institutionId,
            value: count(),
          })
          .from(dataxMetricRecords)
          .innerJoin(
            dataxImportBatches,
            and(
              eq(dataxMetricRecords.sourceBatchId, dataxImportBatches.id),
              eq(dataxMetricRecords.institutionId, dataxImportBatches.institutionId),
            ),
          )
          .innerJoin(
            dataxInstitutionMemberships,
            and(
              eq(dataxMetricRecords.institutionId, dataxInstitutionMemberships.institutionId),
              eq(dataxInstitutionMemberships.userId, userId),
              eq(dataxInstitutionMemberships.status, 'active'),
            ),
          )
          .where(
            and(
              inArray(dataxMetricRecords.institutionId, institutionIds),
              eq(dataxImportBatches.status, 'committed'),

            ),
          )
          .groupBy(dataxMetricRecords.institutionId),

      // 4. Recent batches for the user's active institutions.
        db
          .select({
            id: dataxImportBatches.id,
            institutionId: dataxImportBatches.institutionId,
            filename: dataxImportBatches.originalFilename,
            sourceChecksum: dataxImportBatches.sourceChecksum,
            status: dataxImportBatches.status,
            periodStart: dataxImportBatches.periodStart,
            periodEnd: dataxImportBatches.periodEnd,
            createdAt: dataxImportBatches.createdAt,
          })
          .from(dataxImportBatches)
          .innerJoin(
            dataxInstitutionMemberships,
            and(
              eq(dataxImportBatches.institutionId, dataxInstitutionMemberships.institutionId),
              eq(dataxInstitutionMemberships.userId, userId),
              eq(dataxInstitutionMemberships.status, 'active'),
            ),
          )
          .where(inArray(dataxImportBatches.institutionId, institutionIds))
          .orderBy(desc(dataxImportBatches.createdAt))
          .limit(50),

      // 5. Chartable metric records from validated or committed batches.
        db
          .select({
            id: dataxMetricRecords.id,
            institutionId: dataxMetricRecords.institutionId,
            sourceBatchId: dataxMetricRecords.sourceBatchId,
            metricKey: dataxMetricRecords.metricKey,
            programme: dataxMetricRecords.programme,
            cohortLabel: dataxMetricRecords.cohortLabel,
            periodStart: dataxMetricRecords.periodStart,
            periodEnd: dataxMetricRecords.periodEnd,
            metricValue: dataxMetricRecords.metricValue,
            metricDefinitionVersion: dataxMetricRecords.metricDefinitionVersion,
          })
          .from(dataxMetricRecords)
          .innerJoin(
            dataxImportBatches,
            and(
              eq(dataxMetricRecords.sourceBatchId, dataxImportBatches.id),
              eq(dataxMetricRecords.institutionId, dataxImportBatches.institutionId),
            ),
          )
          .innerJoin(
            dataxInstitutionMemberships,
            and(
              eq(dataxMetricRecords.institutionId, dataxInstitutionMemberships.institutionId),
              eq(dataxInstitutionMemberships.userId, userId),
              eq(dataxInstitutionMemberships.status, 'active'),
            ),
          )
          .where(
            and(
              inArray(dataxMetricRecords.institutionId, institutionIds),
              eq(dataxImportBatches.status, 'committed'),
            ),
          )
          .orderBy(
            asc(dataxMetricRecords.metricKey),
            asc(dataxMetricRecords.periodStart),
          )
          .limit(1000),
      ])
    const batchCountByInstitution = new Map(
      batchCounts.map((item) => [item.institutionId, item.value]),
    )
    const validatedCountByInstitution = new Map(
      validatedBatchCounts.map((item) => [item.institutionId, item.value]),
    )
    const metricCountByInstitution = new Map(
      metricCounts.map((item) => [item.institutionId, item.value]),
    )

    return {
      status: 'ready' as const,
      institutions: memberships.map((membership) => ({
        ...membership,
        batchCount: batchCountByInstitution.get(membership.institutionId) ?? 0,
        validatedBatchCount:
          validatedCountByInstitution.get(membership.institutionId) ?? 0,
        metricCount: metricCountByInstitution.get(membership.institutionId) ?? 0,
        canStartImport: ['institution_admin', 'programme_lead', 'analyst'].includes(
          membership.role,
        ),
      })),
      recentBatches,
      metricRecords,
    }
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : undefined

    console.error(
      '[database] Data X membership-scoped query failed.',
      error instanceof Error ? error.name : 'UnknownError',
    )

    return {
      status: code === '42P01' ? ('schema-not-ready' as const) : ('unavailable' as const),
      institutions: [],
      recentBatches: [],
      memberships:[],
      eligibleUsers:[],
      metricRecords: [],
    }
  }
}

export async function getDataXAdminWorkspace() {
  const db = getDb()

  const emptyWorkspace = {
    institutionCount: 0,
    activeMembershipCount: 0,
    importBatchCount: 0,
    validatedBatchCount: 0,
    metricRecordCount: 0,
    institutions: [],
    recentBatches: [],
    recentAuditEvents: [],
    memberships: [],
    eligibleUsers: [],
  }

  if (!db) {
    return {
      status: 'not-configured' as const,
      ...emptyWorkspace,
    }
  }

  try {

  const [
    institutionCountResult,
    activeMembershipCountResult,
    importBatchCountResult,
    validatedBatchCountResult,
    metricRecordCountResult,
    institutions,
    membershipCounts,
    recentBatches,
    recentAuditEvents,
    memberships,
    eligibleUsers,
  ] = await Promise.all([

      db.select({ value: count() }).from(dataxInstitutions),

      db
        .select({ value: count() })
        .from(dataxInstitutionMemberships)
        .where(eq(dataxInstitutionMemberships.status, 'active')),

      db.select({ value: count() }).from(dataxImportBatches),

      db
        .select({ value: count() })
        .from(dataxImportBatches)
        .where(
          inArray(dataxImportBatches.status, ['validated', 'committed']),
        ),

      db
        .select({ value: count() })
        .from(dataxMetricRecords)
        .innerJoin(
          dataxImportBatches,
          and(
            eq(dataxMetricRecords.sourceBatchId, dataxImportBatches.id),
            eq(dataxMetricRecords.institutionId, dataxImportBatches.institutionId),
          ),
        )
        .where(eq(dataxImportBatches.status, 'committed')),

      db
        .select({
          id: dataxInstitutions.id,
          name: dataxInstitutions.name,
          slug: dataxInstitutions.slug,
          countryCode: dataxInstitutions.countryCode,
          status: dataxInstitutions.status,
          createdAt: dataxInstitutions.createdAt,
        })
        .from(dataxInstitutions)
        .orderBy(asc(dataxInstitutions.name))
        .limit(100),

      db
        .select({
          institutionId: dataxInstitutionMemberships.institutionId,
          value: count(),
        })
        .from(dataxInstitutionMemberships)
        .where(eq(dataxInstitutionMemberships.status, 'active'))
        .groupBy(dataxInstitutionMemberships.institutionId),

      db
        .select({
          id: dataxImportBatches.id,
          institutionId: dataxImportBatches.institutionId,
          institutionName: dataxInstitutions.name,
          filename: dataxImportBatches.originalFilename,
          status: dataxImportBatches.status,
          periodStart: dataxImportBatches.periodStart,
          periodEnd: dataxImportBatches.periodEnd,
          rowsTotal: dataxImportBatches.rowsTotal,
          rowsValid: dataxImportBatches.rowsValid,
          rowsRejected: dataxImportBatches.rowsRejected,
          createdAt: dataxImportBatches.createdAt,
          validatedAt: dataxImportBatches.validatedAt,
          committedAt: dataxImportBatches.committedAt,
        })
        .from(dataxImportBatches)
        .innerJoin(
          dataxInstitutions,
          eq(dataxImportBatches.institutionId, dataxInstitutions.id),
        )
        .orderBy(desc(dataxImportBatches.createdAt))
        .limit(25),

      db
        .select({
          id: platformAuditLog.id,
          actorUserId: platformAuditLog.actorUserId,
          action: platformAuditLog.action,
          entityType: platformAuditLog.entityType,
          entityId: platformAuditLog.entityId,
          metadata: platformAuditLog.metadata,
          createdAt: platformAuditLog.createdAt,
        })
        .from(platformAuditLog)
        .where(eq(platformAuditLog.moduleKey, 'data_x'))
        .orderBy(desc(platformAuditLog.createdAt))
        .limit(20),

      db
        .select({
          id: dataxInstitutionMemberships.id,
          institutionId: dataxInstitutionMemberships.institutionId,
          institutionName: dataxInstitutions.name,
          userId: dataxInstitutionMemberships.userId,
          userName: appUsers.name,
          userEmail: appUsers.email,
          role: dataxInstitutionMemberships.role,
          status: dataxInstitutionMemberships.status,
          createdAt: dataxInstitutionMemberships.createdAt,
        })
        .from(dataxInstitutionMemberships)
        .innerJoin(
          dataxInstitutions,
          eq(dataxInstitutionMemberships.institutionId, dataxInstitutions.id),
        )
        .innerJoin(
          appUsers,
          eq(dataxInstitutionMemberships.userId, appUsers.id),
        )
        .orderBy(asc(dataxInstitutions.name), asc(appUsers.name))
        .limit(200),

      db
        .select({
          id: appUsers.id,
          name: appUsers.name,
          email: appUsers.email,
        })
        .from(appUsers)
        .where(eq(appUsers.status, 'active'))
        .orderBy(asc(appUsers.name))
        .limit(200),
    ])


    const membershipCountByInstitution = new Map(
      membershipCounts.map((item) => [item.institutionId, item.value]),
    )

    return {
      status: 'ready' as const,
      institutionCount: institutionCountResult[0]?.value ?? 0,
      activeMembershipCount: activeMembershipCountResult[0]?.value ?? 0,
      importBatchCount: importBatchCountResult[0]?.value ?? 0,
      validatedBatchCount: validatedBatchCountResult[0]?.value ?? 0,
      metricRecordCount: metricRecordCountResult[0]?.value ?? 0,

      institutions: institutions.map((institution) => ({
        ...institution,
        activeMembershipCount:
          membershipCountByInstitution.get(institution.id) ?? 0,
      })),
      memberships,
      eligibleUsers,
      recentBatches,
      recentAuditEvents,


    }
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : undefined

    console.error(
      '[database] Data X admin workspace query failed.',
      error instanceof Error ? error.name : 'UnknownError',
    )

    return {
      status:
        code === '42P01'
          ? ('schema-not-ready' as const)
          : ('unavailable' as const),
      ...emptyWorkspace,
    }
  }
}
