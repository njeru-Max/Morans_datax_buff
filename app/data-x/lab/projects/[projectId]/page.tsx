import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Code2 } from 'lucide-react'
import {
  PageHeading,
  SectionHeading,
} from '@/components/platform/dashboard-primitives'
import { PlatformShell } from '@/components/platform/platform-shell'
import { requireSessionUser } from '@/lib/auth/session'
import { getDatabaseStatus } from '@/lib/db'
import { getDataXLabProject } from '@/lib/data/data-x-lab-projects'
import { DataXLabProjectEditor } from '@/components/platform/datax-lab-project-editor'

export const dynamic = 'force-dynamic'

export default async function DataXLabProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>
  searchParams: Promise<{ status?: string; file?: string }>
}) {
  const user = await requireSessionUser('/data-x/lab')
  const { projectId } = await params
  const { status, file } = await searchParams

  const [databaseStatus, result] = await Promise.all([
    getDatabaseStatus(),
    getDataXLabProject(user, projectId),
  ])

  if (result.status === 'not-found' || result.status === 'access-denied') {
    notFound()
  }

  if (result.status === 'unavailable') {
    return (
      <PlatformShell
        active="data-x-lab"
        databaseStatus={databaseStatus}
        user={user}
      >
        <PageHeading
          eyebrow="DATA X LAB"
          title="Project unavailable"
          description="The database connection is currently unavailable."
        />
        <Link className="platform-nav-link" href="/data-x/lab">
          <ArrowLeft aria-hidden="true" className="platform-nav-icon" />
          Back to Data X Lab
        </Link>
      </PlatformShell>
    )
  }

  return (
    <PlatformShell
      active="data-x-lab"
      databaseStatus={databaseStatus}
      user={user}
    >
      <PageHeading
        eyebrow="DATA X LAB · CODING WORKSPACE"
        title={result.project.name}
        description={
          result.project.description ||
          `A browser-based coding project for ${result.project.institutionName}.`
        }
      />

      <Link className="platform-nav-link" href="/data-x/lab">
        <ArrowLeft aria-hidden="true" className="platform-nav-icon" />
        Back to Data X Lab
      </Link>

      <section className="dashboard-card">
        <SectionHeading
          title="Workspace"
          description={`${result.project.institutionName} · HTML, CSS and JavaScript`}
        />
        <p className="form-note">
          <Code2 aria-hidden="true" className="platform-nav-icon" />
          {' '}
          {result.canEdit
            ? 'You can edit and save this project.'
            : 'Read-only access. Ask the project creator or an institution administrator for editing access.'}
        </p>

        {status === 'file-saved' && (
          <p role="status" className="form-note">
            File saved successfully.
          </p>
        )}
        {status === 'invalid-file' && (
          <p role="alert" className="form-note">
            The file details or content were invalid. Check the filename, language and file size.
          </p>
        )}
        {status === 'access-denied' && (
          <p role="alert" className="form-note">
            You do not have permission to edit this project.
          </p>
        )}
        {/* File creation */}
        {status === 'file-created' && (
          <p role="status" className="form-note">
            File created successfully. You can now edit and save it.
          </p>
        )}
        {status === 'file-exists' && (
          <p role="alert" className="form-note">
            A file or folder with that path already exists. Choose another name.
          </p>
        )}
        {status === 'parent-folder-missing' && (
          <p role="alert" className="form-note">
            The parent folder does not exist. Create the folder first or use a filename without a folder path.
          </p>
        )}
        {/* Folder creation */}
        {status === 'folder-created' && (
          <p role="status" className="form-note">
            Folder created successfully.
          </p>
        )}
        {status === 'folder-exists' && (
          <p role="alert" className="form-note">
            A file or folder with that path already exists. Choose another name.
          </p>
        )}


        <DataXLabProjectEditor
           projectId={result.project.id}
           initialFiles={result.files}
           initialFolders={result.folders}
           canEdit={result.canEdit}
           newFileName={file ?? ''}
        />
      </section>
    </PlatformShell>
  )
}
