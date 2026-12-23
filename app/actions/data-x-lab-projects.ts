'use server'

import { and, eq, inArray } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  hasDashboardRole,
  requireSessionUser,
} from '@/lib/auth/session'
import { getDb } from '@/lib/db'
import {
  dataxInstitutionMemberships,
  dataxInstitutions,
  dataxLabProjectFiles,
  dataxLabProjectFolders,
  dataxLabProjects,
  platformAuditLog,
} from '@/lib/db/schema'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const MANAGER_ROLES = ['institution_admin', 'programme_lead']

function formText(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}


function canUseFilename(filename: string, language: string) {
  const segments = filename.split('/')

  if (
    filename.length < 1 ||
    filename.length > 240 ||
    segments.some(
      (segment) =>
        !segment || segment === '.' || segment === '..',
    ) ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._ -]*(\/[a-zA-Z0-9][a-zA-Z0-9._ -]*)*$/.test(
      filename,
    )
  ) {
    return false
  }

  const extension = filename.split('/').pop()?.split('.').pop()?.toLowerCase()

  const allowedExtensions: Record<string, string> = {
    html: 'html',
    css: 'css',
    javascript: 'js',
    python: 'py',
  }

  return allowedExtensions[language] === extension
}


export async function createDataXLabProject(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const institutionId = formText(formData, 'institutionId')
  const name = formText(formData, 'name')
  const description = formText(formData, 'description')
  const db = getDb()

  if (
    !UUID_PATTERN.test(institutionId) ||
    name.length < 1 ||
    name.length > 100 ||
    description.length > 500
  ) {
    redirect('/data-x/lab?status=invalid-project')
  }

  if (!db) {
    redirect('/data-x/lab?status=database-unavailable')
  }

  const isGlobalAdmin = hasDashboardRole(user, 'data_x_admin')

  const outcome = await db.transaction(async (tx) => {
    const [institution] = await tx
      .select({ id: dataxInstitutions.id })
      .from(dataxInstitutions)
      .where(
        and(
          eq(dataxInstitutions.id, institutionId),
          inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
        ),
      )
      .limit(1)

    if (!institution) return { status: 'institution-unavailable' as const }

    if (!isGlobalAdmin) {
      const [membership] = await tx
        .select({ id: dataxInstitutionMemberships.id })
        .from(dataxInstitutionMemberships)
        .where(
          and(
            eq(dataxInstitutionMemberships.institutionId, institutionId),
            eq(dataxInstitutionMemberships.userId, user.id),
            eq(dataxInstitutionMemberships.status, 'active'),
          ),
        )
        .limit(1)

      if (!membership) return { status: 'access-denied' as const }
    }

    const [project] = await tx
      .insert(dataxLabProjects)
      .values({
        institutionId,
        createdByUserId: user.id,
        name,
        description,
        status: 'active',
      })
      .returning({ id: dataxLabProjects.id })

    if (!project) throw new Error('Project creation failed.')

    await tx.insert(dataxLabProjectFiles).values([
      {
        projectId: project.id,
        filename: 'index.html',
        language: 'html',
        content:
          '<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>My project</title>\n  <link rel="stylesheet" href="styles.css">\n</head>\n<body>\n  <main>\n    <h1>Hello, Data X Lab!</h1>\n    <p>Start building your project here.</p>\n  </main>\n  <script src="script.js"></script>\n</body>\n</html>\n',
      },
      {
        projectId: project.id,
        filename: 'styles.css',
        language: 'css',
        content:
          'body {\n  font-family: system-ui, sans-serif;\n  max-width: 900px;\n  margin: 3rem auto;\n  padding: 0 1rem;\n  line-height: 1.6;\n}\n',
      },
      {
        projectId: project.id,
        filename: 'script.js',
        language: 'javascript',
        content:
          "console.log('Data X Lab project ready.');\n",
      },
    ])

    await tx.insert(platformAuditLog).values({
      actorUserId: user.id,
      moduleKey: 'data_x',
      action: 'lab.project.created',
      entityType: 'datax_lab_project',
      entityId: project.id,
      metadata: { institutionId, projectName: name },
    })

    return { status: 'created' as const, projectId: project.id }
  })

  if (outcome.status === 'access-denied') {
    redirect('/data-x/lab?status=access-denied')
  }

  if (outcome.status === 'institution-unavailable') {
    redirect('/data-x/lab?status=institution-unavailable')
  }

  revalidatePath('/data-x/lab')
  redirect(`/data-x/lab/projects/${outcome.projectId}`)
}

export async function saveDataXLabProjectFile(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const projectId = formText(formData, 'projectId')
  const filename = formText(formData, 'filename')
  const language = formText(formData, 'language')
  const rawContent = formData.get('content')
  const content = typeof rawContent === 'string' ? rawContent : ''
  const db = getDb()

  if (
    !UUID_PATTERN.test(projectId) ||
    !canUseFilename(filename, language) ||
    content.length > 200000
  ) {
    redirect(
      UUID_PATTERN.test(projectId)
        ? `/data-x/lab/projects/${projectId}?status=invalid-file`
        : '/data-x/lab?status=invalid-file',
    )
  }

  if (!db) {
    redirect('/data-x/lab?status=database-unavailable')
  }

  const isGlobalAdmin = hasDashboardRole(user, 'data_x_admin')

  const outcome = await db.transaction(async (tx) => {
    const [project] = await tx
      .select({
        id: dataxLabProjects.id,
        institutionId: dataxLabProjects.institutionId,
        createdByUserId: dataxLabProjects.createdByUserId,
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

    if (!project) return { status: 'project-unavailable' as const }

    let membershipRole: string | null = null

    if (!isGlobalAdmin) {
      const [membership] = await tx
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

      if (!membership) return { status: 'access-denied' as const }
      membershipRole = membership.role
    }

    const canManageAnyProject =
      isGlobalAdmin ||
      (membershipRole !== null && MANAGER_ROLES.includes(membershipRole))

    if (project.createdByUserId !== user.id && !canManageAnyProject) {
      return { status: 'access-denied' as const }
    }

    const [file] = await tx
      .insert(dataxLabProjectFiles)
      .values({
        projectId: project.id,
        filename,
        language,
        content,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          dataxLabProjectFiles.projectId,
          dataxLabProjectFiles.filename,
        ],
        set: {
          language,
          content,
          updatedAt: new Date(),
        },
      })
      .returning({ id: dataxLabProjectFiles.id })

    if (!file) throw new Error('Project file save failed.')

    await tx
      .update(dataxLabProjects)
      .set({ updatedAt: new Date() })
      .where(eq(dataxLabProjects.id, project.id))

    await tx.insert(platformAuditLog).values({
      actorUserId: user.id,
      moduleKey: 'data_x',
      action: 'lab.project.file.saved',
      entityType: 'datax_lab_project_file',
      entityId: file.id,
      metadata: { projectId: project.id, filename, language },
    })

    return { status: 'saved' as const }
  })

  if (outcome.status === 'access-denied') {
    redirect(`/data-x/lab/projects/${projectId}?status=access-denied`)
  }

  if (outcome.status === 'project-unavailable') {
    redirect('/data-x/lab?status=project-unavailable')
  }

  revalidatePath(`/data-x/lab/projects/${projectId}`)
  redirect(`/data-x/lab/projects/${projectId}?status=file-saved&file=${encodeURIComponent(filename)}`)
}


export async function createDataXLabProjectFolder(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const projectId = formText(formData, 'projectId')
  const path = formText(formData, 'path')
  const db = getDb()

  const pathSegments = path.split('/')

  const validPath =
    path.length >= 1 &&
    path.length <= 240 &&
    !pathSegments.some(
      (segment) =>
        !segment || segment === '.' || segment === '..',
    ) &&
    /^[a-zA-Z0-9][a-zA-Z0-9._ -]*(\/[a-zA-Z0-9][a-zA-Z0-9._ -]*)*$/.test(
    path,
    )

  if (!UUID_PATTERN.test(projectId) || !validPath) {
    redirect(
      UUID_PATTERN.test(projectId)
        ? `/data-x/lab/projects/${projectId}?status=invalid-folder`
        : '/data-x/lab?status=invalid-folder',
    )
  }

  if (!db) {
    redirect('/data-x/lab?status=database-unavailable')
  }

  const isGlobalAdmin = hasDashboardRole(user, 'data_x_admin')

  const outcome = await db.transaction(async (tx) => {
    const [project] = await tx
      .select({
        id: dataxLabProjects.id,
        institutionId: dataxLabProjects.institutionId,
        createdByUserId: dataxLabProjects.createdByUserId,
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
      .for('update', { of: dataxLabProjects })
      .limit(1)

    if (!project) return { status: 'project-unavailable' as const }

    let membershipRole: string | null = null

    if (!isGlobalAdmin) {
      const [membership] = await tx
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

      if (!membership) return { status: 'access-denied' as const }
      membershipRole = membership.role
    }

    const canManageAnyProject =
      isGlobalAdmin ||
      (membershipRole !== null && MANAGER_ROLES.includes(membershipRole))

    if (project.createdByUserId !== user.id && !canManageAnyProject) {
      return { status: 'access-denied' as const }
    }

    const [existingFolder] = await tx
      .select({ id: dataxLabProjectFolders.id })
      .from(dataxLabProjectFolders)
      .where(
        and(
          eq(dataxLabProjectFolders.projectId, project.id),
          eq(dataxLabProjectFolders.path, path),
        ),
      )
      .limit(1)

    const [existingFile] = await tx
      .select({ id: dataxLabProjectFiles.id })
      .from(dataxLabProjectFiles)
      .where(
        and(
          eq(dataxLabProjectFiles.projectId, project.id),
          eq(dataxLabProjectFiles.filename, path),
        ),
      )
      .limit(1)


    if (existingFolder || existingFile) {
      return { status: 'already-exists' as const }
    }

    const parentPath = path.includes('/')
      ? path.slice(0, path.lastIndexOf('/'))
      : null

    if (parentPath) {
      const [parentFolder] = await tx
        .select({ id: dataxLabProjectFolders.id })
        .from(dataxLabProjectFolders)
        .where(
          and(
            eq(dataxLabProjectFolders.projectId, project.id),
            eq(dataxLabProjectFolders.path, parentPath),
          ),
        )
        .limit(1)

      if (!parentFolder) {
        return { status: 'parent-folder-missing' as const }
      }
    }


    const [folder] = await tx
      .insert(dataxLabProjectFolders)
      .values({
        projectId: project.id,
        path,
        updatedAt: new Date(),
      })
      .returning({ id: dataxLabProjectFolders.id })

    if (!folder) throw new Error('Folder creation failed.')

    await tx
      .update(dataxLabProjects)
      .set({ updatedAt: new Date() })
      .where(eq(dataxLabProjects.id, project.id))

    await tx.insert(platformAuditLog).values({
      actorUserId: user.id,
      moduleKey: 'data_x',
      action: 'lab.project.folder.created',
      entityType: 'datax_lab_project_folder',
      entityId: folder.id,
      metadata: { projectId: project.id, path },
    })

    return { status: 'created' as const }
  })

  if (outcome.status === 'access-denied') {
    redirect(`/data-x/lab/projects/${projectId}?status=access-denied`)
  }

  if (outcome.status === 'project-unavailable') {
    redirect('/data-x/lab?status=project-unavailable')
  }

  if (outcome.status === 'already-exists') {
    redirect(`/data-x/lab/projects/${projectId}?status=folder-exists`)
  }

  if (outcome.status === 'parent-folder-missing') {
    redirect(
      `/data-x/lab/projects/${projectId}?status=parent-folder-missing`,
    )
  }
  revalidatePath(`/data-x/lab/projects/${projectId}`)
  redirect(`/data-x/lab/projects/${projectId}?status=folder-created`)
}


export async function createDataXLabProjectFile(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const projectId = formText(formData, 'projectId')
  const filename = formText(formData, 'filename')
  const language = formText(formData, 'language')
  const db = getDb()

  if (!UUID_PATTERN.test(projectId) || !canUseFilename(filename, language)) {
    redirect(
      UUID_PATTERN.test(projectId)
        ? `/data-x/lab/projects/${projectId}?status=invalid-file`
        : '/data-x/lab?status=invalid-file',
    )
  }

  if (!db) {
    redirect('/data-x/lab?status=database-unavailable')
  }

  const isGlobalAdmin = hasDashboardRole(user, 'data_x_admin')

  const outcome = await db.transaction(async (tx) => {
    const [project] = await tx
      .select({
        id: dataxLabProjects.id,
        institutionId: dataxLabProjects.institutionId,
        createdByUserId: dataxLabProjects.createdByUserId,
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
      .for('update', { of: dataxLabProjects })
      .limit(1)

    if (!project) return { status: 'project-unavailable' as const }

    let membershipRole: string | null = null

    if (!isGlobalAdmin) {
      const [membership] = await tx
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

      if (!membership) return { status: 'access-denied' as const }
      membershipRole = membership.role
    }

    const canManageAnyProject =
      isGlobalAdmin ||
      (membershipRole !== null && MANAGER_ROLES.includes(membershipRole))

    if (project.createdByUserId !== user.id && !canManageAnyProject) {
      return { status: 'access-denied' as const }
    }

    const parentPath = filename.includes('/')
      ? filename.slice(0, filename.lastIndexOf('/'))
      : null

    if (parentPath) {
      const [parentFolder] = await tx
        .select({ id: dataxLabProjectFolders.id })
        .from(dataxLabProjectFolders)
        .where(
          and(
            eq(dataxLabProjectFolders.projectId, project.id),
            eq(dataxLabProjectFolders.path, parentPath),
          ),
        )
        .limit(1)

      if (!parentFolder) {
        return { status: 'parent-folder-missing' as const }
      }
    }

    const [existingFile] = await tx
      .select({ id: dataxLabProjectFiles.id })
      .from(dataxLabProjectFiles)
      .where(
        and(
          eq(dataxLabProjectFiles.projectId, project.id),
          eq(dataxLabProjectFiles.filename, filename),
        ),
      )
      .limit(1)

    const [existingFolder] = await tx
      .select({ id: dataxLabProjectFolders.id })
      .from(dataxLabProjectFolders)
      .where(
        and(
          eq(dataxLabProjectFolders.projectId, project.id),
          eq(dataxLabProjectFolders.path, filename),
        ),
      )
      .limit(1)

    if (existingFile || existingFolder) {
      return { status: 'already-exists' as const }
    }

    const [file] = await tx
      .insert(dataxLabProjectFiles)
      .values({
        projectId: project.id,
        filename,
        language,
        content: '',
        updatedAt: new Date(),
      })
      .returning({ id: dataxLabProjectFiles.id })

    if (!file) throw new Error('Project file creation failed.')

    await tx
      .update(dataxLabProjects)
      .set({ updatedAt: new Date() })
      .where(eq(dataxLabProjects.id, project.id))

    await tx.insert(platformAuditLog).values({
      actorUserId: user.id,
      moduleKey: 'data_x',
      action: 'lab.project.file.created',
      entityType: 'datax_lab_project_file',
      entityId: file.id,
      metadata: { projectId: project.id, filename, language },
    })

    return { status: 'created' as const }
  })

  if (outcome.status === 'access-denied') {
    redirect(`/data-x/lab/projects/${projectId}?status=access-denied`)
  }

  if (outcome.status === 'project-unavailable') {
    redirect('/data-x/lab?status=project-unavailable')
  }

  if (outcome.status === 'parent-folder-missing') {
    redirect(
      `/data-x/lab/projects/${projectId}?status=parent-folder-missing`,
    )
  }

  if (outcome.status === 'already-exists') {
    redirect(`/data-x/lab/projects/${projectId}?status=file-exists`)
  }

  revalidatePath(`/data-x/lab/projects/${projectId}`)
  redirect(
  `/data-x/lab/projects/${projectId}?status=file-created&file=${encodeURIComponent(filename)}`,
)
}
