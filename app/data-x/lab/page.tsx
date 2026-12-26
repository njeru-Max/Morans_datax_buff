
import Link from 'next/link'
import {
  ArrowRight,
  BookOpenCheck,
  Code2,
  FlaskConical,
  MessageCircle,
  Plus,
} from 'lucide-react'
import {
  PageHeading,
  SectionHeading,
} from '@/components/platform/dashboard-primitives'
import { PlatformShell } from '@/components/platform/platform-shell'
import {
  hasDashboardRole,
  requireSessionUser,
} from '@/lib/auth/session'
import { getDatabaseStatus } from '@/lib/db'
import { getDataXLabWorkspace } from '@/lib/data/data-x-lab'
import { createDataXLabRoom } from '@/app/actions/data-x-lab'
import { createDataXLabProject } from '@/app/actions/data-x-lab-projects'
import { getDataXLabProjects } from '@/lib/data/data-x-lab-projects'

export const dynamic = 'force-dynamic'

export default async function DataXLabPage() {
  const user = await requireSessionUser('/data-x/lab')

  const [databaseStatus, workspace] = await Promise.all([
    getDatabaseStatus(),
    getDataXLabWorkspace(user),
  ])

  const isGlobalLabAdmin = hasDashboardRole(user, 'data_x_admin')

  const labProjects = workspace.status === 'ready'
    ? await getDataXLabProjects(
        user,
        workspace.institutions.map((institution) => institution.institutionId),
      )
    : []

  const myLabProjects = labProjects.filter(
    (project) => project.createdByUserId === user.id,
  )

  return (
    <PlatformShell
      active="data-x-lab"
      databaseStatus={databaseStatus}
      user={user}
    >
      <PageHeading
        eyebrow="DATA X · LEARNING AND COLLABORATION"
        title="Data X Lab"
        description="A collaborative environment for institution teams to learn, experiment with data, write code, discuss ideas and complete assessments."
        status={
          <span className="page-status">
            {workspace.institutions.length} eligible institution
            {workspace.institutions.length === 1 ? '' : 's'}
          </span>
        }
      />

      {workspace.status !== 'ready' ? (
        <section className="surface-card" aria-labelledby="lab-status-heading">
          <SectionHeading
            id="lab-status-heading"
            eyebrow="LAB STATUS"
            title="The Lab is not ready to load"
            description={
              workspace.status === 'not-configured'
                ? 'The database connection is not configured. Check your local environment.'
                : workspace.status === 'schema-not-ready'
                  ? 'The required database schema is not ready yet.'
                  : 'The Lab could not load its institution list. Check the local database connection and server logs.'
            }
          />
        </section>
      ) : workspace.institutions.length === 0 ? (
        <section className="surface-card" aria-labelledby="lab-access-heading">
          <SectionHeading
            id="lab-access-heading"
            eyebrow="INSTITUTION ACCESS"
            title="No eligible institution is assigned"
            description={
              isGlobalLabAdmin
                ? 'No institutions with pilot or active status are available to administer.'
                : 'The Lab is available to users with an active membership in a pilot or active Data X institution. Ask your institution administrator to check your membership.'
            }
          />
        </section>
      ) : (
        <>
          <section className="surface-card" aria-labelledby="my-lab-projects-heading">
            <SectionHeading
              id="my-lab-projects-heading"
              eyebrow="YOUR WORK"
              title="Your Projects"
              description="Coding projects you created in institutions where you currently have authorised Lab access."
            />
            {myLabProjects.length > 0 ? (
              <ul className="datax-project-list">
                {myLabProjects.map((project) => (
                  <li key={project.id}>
                    <Link
                      href={`/data-x/lab/projects/${project.id}`}
                      className="platform-nav-link"
                    >
                      {project.name}
                      <ArrowRight aria-hidden="true" className="platform-nav-icon" />
                    </Link>
                    {project.description ? <p>{project.description}</p> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="form-note">
                You have not created any projects in your currently accessible Lab institutions yet.
              </p>
            )}
          </section>

          <section
            className="surface-card"
            aria-labelledby="lab-institutions-heading"
          >
            <SectionHeading
              id="lab-institutions-heading"
              eyebrow="YOUR WORKSPACES"
              title={
                isGlobalLabAdmin
                  ? 'Institution Lab administration'
                  : 'Choose an institution'
              }
              description={
                isGlobalLabAdmin
                  ? 'Manage Lab rooms across eligible Data X institutions.'
                  : 'Your Lab access follows your existing Data X institution membership.'
              }
            />

            <div className="datax-workspace-section">
              {workspace.institutions.map((institution) => {
                const canManageRooms =
                  isGlobalLabAdmin ||
                  institution.role === 'institution_admin' ||
                  institution.role === 'programme_lead'

                const institutionRooms = workspace.rooms.filter(
                  (room) =>
                    room.institutionId === institution.institutionId,
                )

                return (
                  <article
                    className="surface-card datax-institution-card"
                    key={institution.institutionId}
                  >
                    <div>
                      <p className="section-eyebrow">
                        {institution.institutionSlug}
                      </p>
                      <h2>{institution.institutionName}</h2>
                      <p className="form-note">
                        Role:{' '}
                        {(
                          institution.role ??
                          (isGlobalLabAdmin
                            ? 'lab administrator'
                            : 'member')
                        ).replaceAll('_', ' ')}
                      </p>
                      <p className="form-note">
                        Institution status: {institution.institutionStatus}
                      </p>
                    </div>

                    <section
                      className="datax-project-section"
                      aria-label={`${institution.institutionName} coding projects`}
                    >
                      <h3>Coding projects</h3>

                      {labProjects.filter(
                        (project) =>
                          project.institutionId === institution.institutionId,
                      ).length > 0 ? (
                        <ul className="datax-project-list">
                          {labProjects
                            .filter(
                              (project) =>
                                project.institutionId === institution.institutionId,
                            )
                            .map((project) => (
                              <li key={project.id}>
                                <Link
                                  href={`/data-x/lab/projects/${project.id}`}
                                  className="platform-nav-link"
                                >
                                  {project.name}
                                  <ArrowRight
                                    aria-hidden="true"
                                    className="platform-nav-icon"
                                  />
                                </Link>
                                {project.description ? (
                                  <p>{project.description}</p>
                                ) : null}
                              </li>
                            ))}
                        </ul>
                      ) : (
                        <p className="form-note">
                          No active coding projects yet. Create one to begin.
                        </p>
                      )}

                      <h4>Create a coding project</h4>
                      <form
                        action={createDataXLabProject}
                        className="dashboard-form datax-lab-room-form"
                      >
                        <input
                          type="hidden"
                          name="institutionId"
                          value={institution.institutionId}
                        />
                        <label
                          htmlFor={`lab-project-name-${institution.institutionId}`}
                        >
                          Project name
                        </label>
                        <input
                          id={`lab-project-name-${institution.institutionId}`}
                          name="name"
                          type="text"
                          minLength={1}
                          maxLength={100}
                          required
                          placeholder="e.g. Student Results Explorer"
                        />
                        <label
                          htmlFor={`lab-project-description-${institution.institutionId}`}
                        >
                          Description
                        </label>
                        <textarea
                          id={`lab-project-description-${institution.institutionId}`}
                          name="description"
                          maxLength={500}
                          rows={3}
                          placeholder="What will this project help you build?"
                        />
                        <button type="submit">
                          <Plus aria-hidden="true" />
                          Create coding project
                        </button>
                      </form>
                    </section>

                    <section aria-label={`${institution.institutionName} Lab rooms`}>
                      <h3>Lab rooms</h3>

                      {institutionRooms.length > 0 ? (
                        <ul>
                          {institutionRooms.map((room) => (
                            <li key={room.id}>
                              <Link
                                href={`/data-x/lab/rooms/${room.id}`}
                                className="platform-nav-link"
                              >
                                {room.name}
                                <ArrowRight
                                  aria-hidden="true"
                                  className="platform-nav-icon"
                                />
                              </Link>
                              {room.description ? (
                                <p>{room.description}</p>
                              ) : null}
                              <p className="form-note">
                                Active Lab room
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="form-note">
                          No active Lab rooms have been created for this
                          institution yet.
                        </p>
                      )}
                    </section>

                    {canManageRooms ? (
                      <section aria-label={`Create a room for ${institution.institutionName}`}>
                        <h3>Create a Lab room</h3>
                        <form
                          action={createDataXLabRoom}
                          className="dashboard-form datax-lab-room-form"
                        >
                          <input
                            type="hidden"
                            name="institutionId"
                            value={institution.institutionId}
                          />

                          <label htmlFor={`lab-room-name-${institution.institutionId}`}>
                            Room name
                          </label>
                          <input
                            id={`lab-room-name-${institution.institutionId}`}
                            name="name"
                            type="text"
                            minLength={1}
                            maxLength={100}
                            required
                            placeholder="e.g. Data Analysis Workshop"
                          />

                          <label htmlFor={`lab-room-description-${institution.institutionId}`}>
                            Description
                          </label>
                          <textarea
                            id={`lab-room-description-${institution.institutionId}`}
                            name="description"
                            maxLength={500}
                            rows={3}
                            placeholder="Describe the room's purpose"
                          />

                          <button type="submit">
                            <Plus aria-hidden="true" />
                            Create Lab room
                          </button>
                        </form>
                      </section>
                    ) : (
                      <p className="form-note">
                        Room management is reserved for your institution
                        administrators and programme leads.
                      </p>
                    )}
                  </article>
                )
              })}
            </div>
          </section>

          <section aria-labelledby="lab-tools-heading">
            <SectionHeading
              id="lab-tools-heading"
              eyebrow="LAB TOOLS"
              title="A place to learn and build"
              description="The room foundation is in place. These additional tools will be implemented with their own access controls."
            />

            <div className="foundation-grid">
              <article className="foundation-card">
                <FlaskConical aria-hidden="true" />
                <h2>Lab workspace</h2>
                <p>
                  Organise practical work, projects and institution learning
                  activities.
                </p>
              </article>

              <article className="foundation-card">
                <MessageCircle aria-hidden="true" />
                <h2>Group discussions</h2>
                <p>
                  Give authorised Lab members a shared place to communicate
                  and exchange ideas.
                </p>
              </article>

              <article className="foundation-card">
                <Code2 aria-hidden="true" />
                <h2>Code editor</h2>
                <p>
                  Create HTML, CSS and JavaScript projects, save files in the
                  database and preview your work in a sandboxed browser.
                </p>
                <Link
                  className="platform-nav-link"
                  href="#lab-institutions-heading"
                >
                  Open coding projects
                  <ArrowRight aria-hidden="true" className="platform-nav-icon" />
                </Link>
              </article>

              <article className="foundation-card">
                <BookOpenCheck aria-hidden="true" />
                <h2>Assessments</h2>
                <p>
                  Support quizzes, tests, submissions, marking and learner
                  feedback.
                </p>
              </article>
            </div>
          </section>
        </>
      )}

      <p className="form-note">
        Access is checked on the server. Signing in alone does not grant
        membership in an institution's private workspace.
      </p>

      <Link className="platform-nav-link" href="/data-x">
        <ArrowRight aria-hidden="true" className="platform-nav-icon" />
        Return to Data X
      </Link>
    </PlatformShell>
  )
}
