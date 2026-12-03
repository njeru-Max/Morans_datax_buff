
import type { Metadata } from 'next'
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Database,
  FileSpreadsheet,
  UsersRound,
} from 'lucide-react'
import {
  EmptyState,
  MetricCard,
  PageHeading,
  SafetyNotice,
  SectionHeading,
} from '@/components/platform/dashboard-primitives'
import { PlatformShell } from '@/components/platform/platform-shell'
import { requireDashboardAdmin } from '@/lib/auth/session'
import { getDatabaseStatus } from '@/lib/db'
import { getDataXAdminWorkspace } from '@/lib/data/data-x'

import {
  changeDataXMembershipRole,
  grantDataXMembership,
  setDataXMembershipStatus,
  updateDataXInstitutionStatus,
} from '@/app/actions/data-x'


export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Data X administration | Nelsen Savannah',
}

function readableStatus(value: string) {
  return value.replaceAll('_', ' ')
}


function getStatusMessage(status: string | undefined) {
  const messages: Record<string, string> = {
    'institution-updated': 'Institution status updated.',
    'institution-status-conflict':
      'The institution status changed or the requested action is no longer available.',
    'membership-granted': 'Membership access granted or restored.',
    'membership-role-updated': 'Membership role updated.',
    'membership-status-updated': 'Membership status updated.',
    'membership-status-conflict':
      'The membership status changed or the requested action is no longer available.',
    'user-not-found': 'The selected account is unavailable or inactive.',
    'institution-not-found': 'The selected institution could not be found.',
    'invalid-institution-id': 'The institution identifier was invalid.',
    'institution-suspended':
      'Membership cannot be granted to a suspended institution.',
    'membership-not-found': 'The membership could not be found.',
    'database-unavailable': 'The database is currently unavailable.',
    'invalid-institution-action': 'The institution action was invalid.',
    'invalid-membership': 'The membership details were invalid.',
    'invalid-membership-role': 'The membership role was invalid.',
    'invalid-membership-status': 'The membership status action was invalid.',
  }

  return status ? messages[status] : undefined
}


function formatDate(value: Date | string | null | undefined) {
  if (!value) return 'â€”'

  const date = value instanceof Date ? value : new Date(value)

  if (Number.isNaN(date.getTime())) return 'â€”'

  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

type SearchParams = Promise <
  Record<string, string | string[] | undefined>
>


export default async function DataXAdminPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const user = await requireDashboardAdmin('data_x_admin', '/data-x/admin')

  const [databaseStatus, workspace, params] = await Promise.all([

    getDatabaseStatus(),
    getDataXAdminWorkspace(),
    searchParams,
  ])

  const rawStatus = Array.isArray(params.status)
    ? params.status[0]
    : params.status

  const statusMessage = getStatusMessage(rawStatus)

  return (

    <PlatformShell
      active="data-x-admin"
      databaseStatus={databaseStatus}
      user={user}
    >
      {statusMessage ? (
        <div
          className="dashboard-note"
          role="status"
          aria-live="polite"
        >
          {statusMessage}
        </div>
    ) : null}

    <PageHeading

        eyebrow="DATA X Â· ADMINISTRATION"
        title="Data X administration"
        description="Monitor institution workspaces, membership activity, data imports, and administrative audit events."
        status={<span className="page-status">Administrator</span>}
      />

      <SafetyNotice title="Data governance and import safety">
        This dashboard is read-only. Import validation, duplicate detection,
        transactional commits, and audit verification must be implemented
        and tested before live data imports are enabled.
      </SafetyNotice>

      {workspace.status !== 'ready' ? (
        <section className="dashboard-section">
          <EmptyState
            icon={Database}
            title={
              workspace.status === 'not-configured'
                ? 'Database not configured'
                : workspace.status === 'schema-not-ready'
                  ? 'Database schema is not ready'
                  : 'Data X administration is temporarily unavailable'
            }
            description={
              workspace.status === 'not-configured'
                ? 'Configure the application database before using Data X administration.'
                : workspace.status === 'schema-not-ready'
                  ? 'One or more required database tables are missing. Check the database migrations.'
                  : 'The Data X records could not be loaded. Check the database connection and server logs.'
            }
          />
        </section>
      ) : (
        <>
          <section
            className="metrics-grid"
            aria-label="Data X administration overview"
          >
            <MetricCard
              icon={Building2}
              label="Institutions"
              value={workspace.institutionCount}
              detail="Registered Data X institution workspaces"
            />

            <MetricCard
              icon={UsersRound}
              label="Active memberships"
              value={workspace.activeMembershipCount}
              detail="Active institution memberships"
            />

            <MetricCard
              icon={FileSpreadsheet}
              label="Import batches"
              value={workspace.importBatchCount}
              detail="All recorded import batches"
            />

            <MetricCard
              icon={CheckCircle2}
              label="Validated or committed"
              value={workspace.validatedBatchCount}
              detail="Batches validated or committed"
            />

            <MetricCard
              icon={Database}
              label="Metric records"
              value={workspace.metricRecordCount}
              detail="Stored Data X metric records"
            />
          </section>

          <section
            className="dashboard-section"
            aria-labelledby="datax-institutions-heading"
          >
            <SectionHeading
              id="datax-institutions-heading"
              eyebrow="TENANT MANAGEMENT"
              title="Institution register"
              description="Review registered institutions, their status, and the number of active memberships."
            />

            {workspace.institutions.length > 0 ? (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Institution</th>
                      <th scope="col">Slug</th>
                      <th scope="col">Country</th>
                      <th scope="col">Status</th>
                      <th scope="col">Active memberships</th>
                      <th scope="col">Created</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workspace.institutions.map((institution) => (
                      <tr key={institution.id}>
                        <td>
                          <strong>{institution.name}</strong>
                        </td>
                        <td>
                          <code>{institution.slug}</code>
                        </td>
                        <td>{institution.countryCode || 'â€”'}</td>
                        <td>
                          <span className="record-status">
                            {readableStatus(institution.status)}
                          </span>
                        </td>

                        <td>{institution.activeMembershipCount}</td>
                        <td>{formatDate(institution.createdAt)}</td>
                        <td>
                            {institution.status === 'active' ? (
                              <form action={updateDataXInstitutionStatus}>
                                 <input
                                    type="hidden"
                                    name="institutionId"
                                    value={institution.id}
                                 />
                                 <input
                                    type="hidden"
                                    name="decision"
                                    value="suspend"
                                 />
                                 <button type="submit">Suspend</button>
                              </form>
                            ) : institution.status === 'pilot' ||
                              institution.status === 'paused' ? (
                              <form action={updateDataXInstitutionStatus}>
                                 <input
                                    type="hidden"
                                    name="institutionId"
                                    value={institution.id}
                                 />
                                 <input
                                    type="hidden"
                                    name="decision"
                                    value="activate"
                                 />
                                 <button type="submit">Activate</button>
                              </form>
                            ) : (
                              <span>â€”</span>
                            )}
                        </td>

                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={Building2}
                title="No institutions registered"
                description="Data X institutions will appear here after they have been created."
              />
            )}

            {workspace.institutionCount > workspace.institutions.length ? (
              <p className="dashboard-note">
                Showing {workspace.institutions.length} institutions.
                Additional institutions exist beyond this page's current
                display limit.
              </p>
            ) : null}
          </section>


          <section
            className="dashboard-section"
            aria-labelledby="datax-memberships-heading"
          >
            <SectionHeading
              id="datax-memberships-heading"
              eyebrow="ACCESS CONTROL"
              title="Membership access"
              description="Grant institution access, assign roles, and manage existing memberships."
            />

            <div className="dashboard-panel">
              <h3>Grant or restore institution access</h3>

              {workspace.institutions.some(
                (institution) => institution.status !== 'paused',
              ) && workspace.eligibleUsers.length > 0 ? (
                <form
                  action={grantDataXMembership}
                  className="dashboard-form"
                >
                  <div className="form-group">
                    <label htmlFor="membership-institution">
                      Institution
                    </label>
                    <select
                      id="membership-institution"
                      name="institutionId"
                      required
                      defaultValue=""
                    >
                      <option value="" disabled>
                        Select an institution
                      </option>
                      {workspace.institutions
                        .filter(
                          (institution) =>
                            institution.status !== 'paused',
                        )
                        .map((institution) => (
                          <option
                            key={institution.id}
                            value={institution.id}
                          >
                            {institution.name} (
                            {readableStatus(institution.status)})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label htmlFor="membership-user">
                      User
                    </label>
                    <select
                      id="membership-user"
                      name="userId"
                      required
                      defaultValue=""
                    >
                      <option value="" disabled>
                        Select a user
                      </option>
                      {workspace.eligibleUsers.map((eligibleUser) => (
                        <option
                          key={eligibleUser.id}
                          value={eligibleUser.id}
                        >
                          {eligibleUser.name} ({eligibleUser.email})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label htmlFor="membership-role">
                      Role
                    </label>
                    <select
                      id="membership-role"
                      name="role"
                      required
                      defaultValue="viewer"
                    >
                      <option value="institution_admin">
                        Institution Admin
                      </option>
                      <option value="programme_lead">
                        Programme Lead
                      </option>
                      <option value="analyst">
                        Analyst
                      </option>
                      <option value="instructor">
                        Instructor
                      </option>
                      <option value="viewer">
                        Viewer
                      </option>
                    </select>
                  </div>

                  <button type="submit">
                    Grant or restore access
                  </button>
                </form>
              ) : (
                <p className="dashboard-note">
                  {workspace.eligibleUsers.length === 0
                    ? 'No active users are available to assign. Create or activate a user account first.'
                    : 'No eligible institutions are available. Activate an institution before granting access.'}
                </p>
              )}
            </div>

            <div className="dashboard-panel">
              <h3>Existing memberships</h3>

              {workspace.memberships.length > 0 ? (
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Institution</th>
                        <th scope="col">User</th>
                        <th scope="col">Role</th>
                        <th scope="col">Status</th>
                        <th scope="col">Created</th>
                        <th scope="col">Manage access</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.memberships.map((membership) => (
                        <tr key={membership.id}>
                          <td>{membership.institutionName}</td>
                          <td>
                            <strong>{membership.userName}</strong>
                            <br />
                            {membership.userEmail}
                          </td>
                          <td>
                            <form action={changeDataXMembershipRole}>
                              <input
                                type="hidden"
                                name="membershipId"
                                value={membership.id}
                              />
                              <select
                                name="role"
                                aria-label={`Role for ${membership.userName} at ${membership.institutionName}`}
                                defaultValue={membership.role}
                              >
                                <option value="institution_admin">
                                  Institution Admin
                                </option>
                                <option value="programme_lead">
                                  Programme Lead
                                </option>
                                <option value="analyst">
                                  Analyst
                                </option>
                                <option value="instructor">
                                  Instructor
                                </option>
                                <option value="viewer">
                                  Viewer
                                </option>
                              </select>
                              <button type="submit">
                                Save role
                              </button>
                            </form>
                          </td>
                          <td>
                            <span className="record-status">
                              {readableStatus(membership.status)}
                            </span>
                          </td>
                          <td>{formatDate(membership.createdAt)}</td>
                          <td>
                            {membership.status === 'active' ? (
                              <form action={setDataXMembershipStatus}>
                                <input
                                  type="hidden"
                                  name="membershipId"
                                  value={membership.id}
                                />
                                <input
                                  type="hidden"
                                  name="decision"
                                  value="suspend"
                                />
                                <button type="submit">
                                  Suspend access
                                </button>
                              </form>
                            ) : membership.status === 'suspended' ? (
                              <form action={setDataXMembershipStatus}>
                                <input
                                  type="hidden"
                                  name="membershipId"
                                  value={membership.id}
                                />
                                <input
                                  type="hidden"
                                  name="decision"
                                  value="restore"
                                />
                                <button type="submit">
                                  Restore access
                                </button>
                              </form>
                            ) : (
                              <span>â€”</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState
                  icon={UsersRound}
                  title="No memberships yet"
                  description="Grant access above to create the first institution membership."
                />
              )}

              {workspace.memberships.length >= 200 ? (
                <p className="dashboard-note">
                  Showing up to 200 memberships. Additional memberships may
                  exist beyond this display limit.
                </p>
              ) : null}
            </div>
          </section>


          <section
            className="dashboard-section"
            aria-labelledby="datax-imports-heading"
          >
            <SectionHeading
              id="datax-imports-heading"
              eyebrow="DATA OPERATIONS"
              title="Recent import batches"
              description="Review recent import metadata and processing status. This view does not validate or commit imports."
            />

            {workspace.recentBatches.length > 0 ? (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Institution</th>
                      <th scope="col">Filename</th>
                      <th scope="col">Status</th>
                      <th scope="col">Total rows</th>
                      <th scope="col">Valid rows</th>
                      <th scope="col">Rejected rows</th>
                      <th scope="col">Reporting period</th>
                      <th scope="col">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workspace.recentBatches.map((batch) => (
                      <tr key={batch.id}>
                        <td>{batch.institutionName}</td>
                        <td>
                          {batch.filename || 'Filename unavailable'}
                        </td>
                        <td>
                          <span className="record-status">
                            {readableStatus(batch.status)}
                          </span>
                        </td>
                        <td>{batch.rowsTotal}</td>
                        <td>{batch.rowsValid}</td>
                        <td>{batch.rowsRejected}</td>
                        <td>
                          {batch.periodStart || 'â€”'}
                          {' â€“ '}
                          {batch.periodEnd || 'â€”'}
                        </td>
                        <td>{formatDate(batch.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={FileSpreadsheet}
                title="No import batches yet"
                description="Import batches will appear here when they are created."
              />
            )}

            <p className="dashboard-note">
              The table shows up to 25 recent batches. Import actions are
              intentionally disabled until the validation and commit
              safeguards are implemented.
            </p>
          </section>

          <section
            className="dashboard-section"
            aria-labelledby="datax-audit-heading"
          >
            <SectionHeading
              id="datax-audit-heading"
              eyebrow="ACCOUNTABILITY"
              title="Recent audit activity"
              description="Review recorded Data X actions, their entity references, and timestamps."
            />

            {workspace.recentAuditEvents.length > 0 ? (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Action</th>
                      <th scope="col">Entity type</th>
                      <th scope="col">Entity ID</th>
                      <th scope="col">Actor user ID</th>
                      <th scope="col">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workspace.recentAuditEvents.map((event) => (
                      <tr key={event.id}>
                        <td>{readableStatus(event.action)}</td>
                        <td>{readableStatus(event.entityType)}</td>
                        <td>
                          {event.entityId ? (
                            <code>{event.entityId}</code>
                          ) : (
                            'â€”'
                          )}
                        </td>
                        <td>
                          <code>{event.actorUserId}</code>
                        </td>
                        <td>{formatDate(event.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={ClipboardList}
                title="No Data X audit events found"
                description="Audit events will appear here when Data X actions are recorded in the platform audit log."
              />
            )}

            <p className="dashboard-note">
              Showing up to 20 recent Data X audit events. This view displays
              event references; it does not modify or delete audit records.
            </p>
          </section>
        </>
      )}
    </PlatformShell>
  )
}
