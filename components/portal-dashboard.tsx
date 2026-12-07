import Link from 'next/link'
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  FileSpreadsheet,
  LockKeyhole,
  ShieldCheck,
  UsersRound,
} from 'lucide-react'
import type { DatabaseStatus } from '@/lib/db'
import type { SessionUser } from '@/lib/auth/session'
import { PlatformShell } from '@/components/platform/platform-shell'
import { PageHeading, SafetyNotice, SectionHeading } from '@/components/platform/dashboard-primitives'

export function PortalDashboard({
  authAvailable,
  databaseStatus,
  user,
}: {
  authAvailable: boolean
  databaseStatus: DatabaseStatus
  user: SessionUser | null
}) {
  return (
    <PlatformShell active="overview" databaseStatus={databaseStatus} user={user}>
      <PageHeading
        eyebrow="NELSEN SAVANNAH · UNIFIED PLATFORM"
        title="Two programmes. One starting point."
        description="Access education analytics and competition management through one secure, unified platform."
      />

      <SafetyNotice title="Access is checked per workspace">
        {authAvailable
          ? 'Sign-in is enabled. Data X requires an active institution membership, and MORANS actions are limited to your participant, host, or judge assignments. Public sign-up never grants administrator access.'
          : 'Account access is temporarily unavailable. Data X requires an active institution membership, and MORANS actions are limited to your participant, host, or judge assignments. Public sign-up never grants administrator access.'}
      </SafetyNotice>

      <section aria-labelledby="workspace-section-heading" className="workspace-section" id="workspaces">
        <div className="section-heading-row">
          <SectionHeading
            id="workspace-section-heading"
            eyebrow="WORKSPACES"
            title="Choose a dashboard"
            description="Each programme has its own workflow, data model, and dashboard."
          />
          <span className="section-count">02 workspaces</span>
        </div>

        <div className="workspace-grid">
          <article className="workspace-card workspace-card-datax">
            <div className="workspace-card-heading">
              <span className="workspace-icon" aria-hidden="true">
                <BarChart3 />
              </span>
              <span className="workspace-card-label">DATA X · EDUCATION ANALYTICS</span>
            </div>
            <h2>Data X Intelligence</h2>
            <p className="workspace-card-description">
              A focused institution workspace for validated imports, cohort outcomes, transparent metrics, and data-quality signals.
            </p>
            <ul className="workspace-feature-list">
              <li><FileSpreadsheet aria-hidden="true" /> Import provenance and validation</li>
              <li><ShieldCheck aria-hidden="true" /> Pilot privacy and metric governance</li>
            </ul>
            <div className="workspace-card-footer">
              <span className="workspace-state">Foundation ready</span>
<Link className="action-button" href="/data-x">
  Open Data X
  <ArrowRight aria-hidden="true" />
  </Link>
            </div>
          </article>

          <article className="workspace-card workspace-card-morans">
            <div className="workspace-card-heading">
              <span className="workspace-icon" aria-hidden="true">
                <CalendarDays />
              </span>
              <span className="workspace-card-label">MORANS · HACKATHON PLATFORM</span>
            </div>
            <h2>MORANS Competition Hub</h2>
            <p className="workspace-card-description">
              A competition-first workspace for the official MORANS programme and approved external organisers.
            </p>
            <ul className="workspace-feature-list">
              <li><UsersRound aria-hidden="true" /> Participant and organiser portals</li>
              <li><LockKeyhole aria-hidden="true" /> Event-level roles and review gates</li>
            </ul>
            <div className="workspace-card-footer">
              <span className="workspace-state">Competition workspace</span>

<Link className="action-button" href="/morans">
  Open MORANS
  <ArrowRight aria-hidden="true" />
  </Link>
            </div>
          </article>
        </div>
      </section>

      <section
        aria-labelledby="build-gates-heading"
        className="workspace-section"
        id="next-phases"
      >
        <SectionHeading
          id="build-gates-heading"
          eyebrow="NEXT PHASES"
          title="Build gates"
          description="Verification checkpoints to review before expanding access or moving each workspace into production."
        />

        <div className="workspace-grid">
          <article className="workspace-card workspace-card-datax">
            <div className="workspace-card-heading">
              <span className="workspace-icon" aria-hidden="true">
                <ShieldCheck />
              </span>
              <span className="workspace-card-label">DATA X · VERIFICATION GATES</span>
            </div>
            <h2>Data X Intelligence</h2>
            <p className="workspace-card-description">
              Confirm data quality, access boundaries, and the reliability of education analytics.
            </p>
            <ul className="workspace-feature-list">
              <li><ShieldCheck aria-hidden="true" /> Verify institution membership and role-based access</li>
              <li><FileSpreadsheet aria-hidden="true" /> Test imports, validation errors, and data provenance</li>
              <li><BarChart3 aria-hidden="true" /> Reconcile reported metrics and check privacy safeguards</li>
            </ul>
            <div className="workspace-card-footer">
              <span className="workspace-state">Verification pending</span>
              <Link className="action-button" href="/data-x">
                Open Data X
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>
          </article>

          <article className="workspace-card workspace-card-morans">
            <div className="workspace-card-heading">
              <span className="workspace-icon" aria-hidden="true">
                <LockKeyhole />
              </span>
              <span className="workspace-card-label">MORANS · VERIFICATION GATES</span>
            </div>
            <h2>MORANS Competition Hub</h2>
            <p className="workspace-card-description">
              Verify competition workflows, assignment boundaries, and the integrity of review actions.
            </p>
            <ul className="workspace-feature-list">
              <li><UsersRound aria-hidden="true" /> Test participant, host, and judge assignments</li>
              <li><LockKeyhole aria-hidden="true" /> Confirm event-level permissions and unauthorized access handling</li>
              <li><ShieldCheck aria-hidden="true" /> Review evaluation records, auditability, and workflow transitions</li>
            </ul>
            <div className="workspace-card-footer">
              <span className="workspace-state">Verification pending</span>
              <Link className="action-button" href="/morans">
                Open MORANS
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>
          </article>
        </div>
      </section>

    </PlatformShell>
  )
}
