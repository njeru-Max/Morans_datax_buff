
import type { Metadata } from 'next'
import {
  Building2,
  CalendarDays,
  ClipboardList,
  Trophy,
} from 'lucide-react'

import { PlatformShell } from '@/components/platform/platform-shell'
import {
  EmptyState,
  MetricCard,
  PageHeading,
  SafetyNotice,
  SectionHeading,
} from '@/components/platform/dashboard-primitives'
import { getDatabaseStatus } from '@/lib/db'
import { getMoransAdminWorkspace } from '@/lib/data/morans'
import { requireDashboardAdmin } from '@/lib/auth/session'
import {
  assignMoransJudge,
  reviewMoransHackathon,
  reviewMoransHostOrganization,
} from '@/app/actions/morans-admin'
import { AccountPicker } from '@/components/platform/account-picker'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'MORANS administration | Nelsen Savannah',
}

function formatDate(value: Date | string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return 'Date unavailable'
  }

  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
  }).format(date)
}

function StatusLabel({ status }: { status: string }) {
  return (
    <span className={`status-badge status-${status.replaceAll('_', '-')}`}>
      {status.replaceAll('_', ' ')}
    </span>
  )
}

  const statusMessages: Record<string, string> = {
   'host-reviewed': 'The host organization review was saved.',
   'event-reviewed': 'The hackathon review was saved.',
   'judge-assigned': 'The judge assignment was created and is awaiting acceptance.',
   'judge-already-assigned': 'That judge is already assigned to this hackathon.',
   'host-not-approved': 'The external host must be approved before its event can be published.',
   'user-not-found': 'Choose an existing active account.',
   'event-not-found': 'The selected hackathon could not be found.',
   'event-not-published': 'Judges can only be assigned to published hackathons.',
   'invalid-host-review': 'The host review request was invalid.',
   'invalid-event-review': 'The hackathon review request was invalid.',
   'invalid-judge-assignment': 'The judge assignment request was invalid.',
   'host-review-conflict': 'The host review could not be completed because its status changed. Refresh and try again.',
   'event-review-conflict': 'The hackathon review could not be completed because its status changed. Refresh and try again.',
   'database-unavailable': 'The database is unavailable. No change could be confirmed.',
  }

export default async function MoransAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>
}) {
  const { status } = await searchParams

  const [user, databaseStatus] = await Promise.all([
    requireDashboardAdmin('morans_admin', '/morans/admin'),
    getDatabaseStatus(),
  ])
  const workspace = await getMoransAdminWorkspace(user)

  const isReady = workspace.status === 'ready'

  const pendingHostCount = workspace.pendingHosts.length
  const pendingEventCount = workspace.pendingEvents.length
  const publishedEventCount = workspace.publishedEvents.length

  return (
    <PlatformShell
      active="morans-admin"
      databaseStatus={databaseStatus}
      user={user}
    >
      <div className="dashboard-content">
        <PageHeading
          eyebrow="MORANS · ADMINISTRATION"
          title="MORANS administration"
          description="Manage host organization verification, hackathon reviews, and published events."
          status={<StatusLabel status={workspace.status} />}
        />

        <SafetyNotice title="MORANS administrative workspace">
          This workspace is restricted to MORANS administrators and platform
          administrators. Administrative decisions and changes must be
          recorded and auditable.
        </SafetyNotice>

        {status && statusMessages[status] ? (
          <p className="status-notice" role="status">
            {statusMessages[status]}
          </p>
        ) : null}

        {!isReady ? (
          <EmptyState
            icon={ClipboardList}
            title={
              workspace.status === 'not-configured'
                ? 'Database not configured'
                : workspace.status === 'schema-not-ready'
                  ? 'Database schema is not ready'
                  : 'Workspace temporarily unavailable'
            }
            description={
              workspace.status === 'not-configured'
                ? 'Configure the application database before using the MORANS administration workspace.'
                : workspace.status === 'schema-not-ready'
                  ? 'The required MORANS database tables are not available. Check the database migrations before continuing.'
                  : 'The MORANS records could not be loaded. Check the application database connection and server logs.'
            }
          />
        ) : (
          <>
            <section className="metrics-grid" aria-label="MORANS overview">
              <MetricCard
                icon={Building2}
                label="Host organizations awaiting review"
                value={pendingHostCount}
                detail="Submitted or requiring more information"
              />

              <MetricCard
                icon={CalendarDays}
                label="Hackathons awaiting review"
                value={pendingEventCount}
                detail="Submitted, under review, or requiring information"
              />

              <MetricCard
                icon={Trophy}
                label="Published hackathons"
                value={publishedEventCount}
                detail="Events currently published in MORANS"
              />
            </section>

            <section className="dashboard-section">
              <SectionHeading
                eyebrow="HOST MANAGEMENT"
                title="Host organizations awaiting review"
                description="Organizations that have submitted verification requests or need to provide additional information."
              />

              {workspace.pendingHosts.length === 0 ? (
                <EmptyState
                  icon={Building2}
                  title="No pending host organizations"
                  description="There are currently no host organization verification requests awaiting review."
                />
              ) : (
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Organization</th>
                        <th>Organization type</th>
                        <th>Verification status</th>
                        <th>Submitted</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.pendingHosts.map((host) => (
                        <tr key={host.id}>
                          <td>
                            <strong>{host.name}</strong>
                          </td>
                          <td>{host.organizationType.replaceAll('_', ' ')}</td>
                          <td>
                            <StatusLabel status={host.verificationStatus} />
                          </td>
                          <td>{formatDate(host.createdAt)}</td>
                          <td>
                             <div className="inline-actions">
                               {(['approved', 'needs_information', 'rejected'] as const).map(
                                 (decision) => (
                                   <form action={reviewMoransHostOrganization} key={decision}>
                                     <input
                                        name="organizationId"
                                        type="hidden"
                                        value={host.id}
                                      />
                                      <input
                                        name="decision"
                                        type="hidden"
                                        value={decision}
                                      />
                                      <button
                                        className="button button-outline"
                                        type="submit"
                                      >
                                        {decision === 'needs_information'
                                        ? 'Request info'
                                        : decision === 'approved'
                                        ? 'Approve'
                                        : 'Reject'}
                                      </button>
                                   </form>
                                  ),
                                )}
                              </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="dashboard-section">
              <SectionHeading
                eyebrow="EVENT MANAGEMENT"
                title="Hackathons awaiting review"
                description="Review the status and submission dates of hackathons requiring administrative attention."
              />

              {workspace.pendingEvents.length === 0 ? (
                <EmptyState
                  icon={CalendarDays}
                  title="No pending hackathons"
                  description="There are currently no hackathon submissions awaiting review."
                />
              ) : (
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Hackathon</th>
                        <th>Host type</th>
                        <th>Review status</th>
                        <th>Submitted</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.pendingEvents.map((event) => (
                        <tr key={event.id}>
                          <td>
                            <strong>{event.title}</strong>
                          </td>
                          <td>{event.hostType.replaceAll('_', ' ')}</td>
                          <td>
                            <StatusLabel status={event.status} />
                          </td>
                          <td>{formatDate(event.createdAt)}</td>
                           <td>
                             <div className="inline-actions">
                               {(['approve', 'needs_information', 'reject'] as const).map(
                                 (decision) => (
                                   <form action={reviewMoransHackathon} key={decision}>
                                      <input
                                         name="hackathonId"
                                         type="hidden"
                                         value={event.id}
                                      />
                                      <input
                                         name="decision"
                                         type="hidden"
                                         value={decision}
                                      />
                                      <button
                                         className="button button-outline"
                                         type="submit"
                                      >
                                         {decision === 'approve'
                                         ? 'Publish'
                                         : decision === 'needs_information'
                                         ? 'Request info'
                                         : 'Reject'}
                                      </button>
                                   </form>
                                  ),
                                )}
                              </div>
                            </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="dashboard-section">
              <SectionHeading
                eyebrow="PUBLISHED EVENTS"
                title="Published hackathons"
                description="Published events available for ongoing administration and judge assignment."
              />

              {workspace.publishedEvents.length === 0 ? (
                <EmptyState
                  icon={Trophy}
                  title="No published hackathons"
                  description="Published hackathons will appear here when events are approved."
                />
              ) : (
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Hackathon</th>
                        <th>Event ID</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.publishedEvents.map((event) => (
                        <tr key={event.id}>
                          <td>
                            <strong>{event.title}</strong>
                          </td>
                          <td>
                            <code>{event.id}</code>
                          </td>
                          <td>
                            <StatusLabel status="published" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <section className="dashboard-section">
              <SectionHeading
              eyebrow="JUDGE MANAGEMENT"
              title="Assign a judge"
              description="Assign an active account to a published MORANS hackathon."
              />

              <form action={assignMoransJudge} className="workflow-form">
                <fieldset className="workflow-fieldset">
                  <legend>Judge assignment details</legend>

                  <label className="workflow-field" htmlFor="morans-judge-event">
                    <span>Published hackathon</span>
                    <select
                      id="morans-judge-event"
                      name="hackathonId"
                      required
                      defaultValue=""
                    >
                      <option disabled value="">
                        Select a published hackathon
                      </option>

                      {workspace.publishedEvents.map((event) => (
                        <option key={event.id} value={event.id}>
                          {event.title}
                        </option>
                      ))}
                      </select>
                    </label>

                    <AccountPicker
                       id="morans-judge-user"
                       name="judgeUserId"
                       label="Judge account"
                    />
                  </fieldset>

                <button
                  className="button"
                  disabled={workspace.publishedEvents.length === 0}
                  type="submit"
                >
                  Assign judge
                </button>
              </form>
            </section>
          </>
        )}
      </div>
    </PlatformShell>
  )
}
