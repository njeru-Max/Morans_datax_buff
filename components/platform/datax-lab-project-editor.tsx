 'use client'

import { useEffect, useMemo, useState, useRef } from 'react'
import {
  createDataXLabProjectFile,
  createDataXLabProjectFolder,
  saveDataXLabProjectFile,
} from '@/app/actions/data-x-lab-projects'
import DataXLabPythonRunner from '@/components/platform/datax-lab-python-runner'

type ProjectFile = {
  id: string
  filename: string
  language: string
  content: string
  updatedAt: Date
}

type ProjectFolder = {
  id: string
  path: string
  updatedAt: Date
}

export function DataXLabProjectEditor({
  projectId,
  initialFiles,
  initialFolders,
  canEdit,
  newFileName,
}: {
  projectId: string
  initialFiles: ProjectFile[]
  initialFolders: ProjectFolder[]
  canEdit: boolean
  newFileName: string
}) {
  const [files, setFiles] = useState(initialFiles)
  const [selectedId, setSelectedId] = useState(initialFiles[0]?.id ?? '')

  const [currentFolder, setCurrentFolder] = useState('')

  function getParentFolder(path: string) {
    const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '')
    const separator = normalized.lastIndexOf('/')
    return separator === -1 ? '' : normalized.slice(0, separator)
  }

  function getBaseName(path: string) {
    const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '')
    return normalized.slice(normalized.lastIndexOf('/') + 1)
  }

  const visibleFiles = files.filter(
    (file) => getParentFolder(file.filename) === currentFolder,
  )

  const visibleFolders = initialFolders.filter(
    (folder) => getParentFolder(folder.path) === currentFolder,
  )

  const breadcrumbs = currentFolder
    ? currentFolder.split('/').reduce<string[]>((paths, segment) => {
        const previous = paths[paths.length - 1] ?? ''
        paths.push(previous ? `${previous}/${segment}` : segment)
        return paths
      }, [])
    : []

  const [previewKey, setPreviewKey] = useState(0)
  const [pythonRunRequest, setPythonRunRequest] = useState(0)

  const editorPanelRef = useRef<HTMLElement | null>(null)
  const previewPanelRef = useRef<HTMLElement | null>(null)

  const [fullscreenPanel, setFullscreenPanel] = useState<
    'editor' | 'preview' | null
  >(null)
  const [fullscreenError, setFullscreenError] = useState('')
  useEffect(() => {
    setFiles(initialFiles)

    const createdFile = newFileName
      ? initialFiles.find((file) => file.filename === newFileName)
      : undefined

    setSelectedId((currentId) => {
      if (createdFile) return createdFile.id
      if (initialFiles.some((file) => file.id === currentId)) return currentId
      return initialFiles[0]?.id ?? ''
    })
  }, [initialFiles, newFileName])

  useEffect(() => {
    function syncFullscreenState() {
      if (document.fullscreenElement === editorPanelRef.current) {
        setFullscreenPanel('editor')
      } else if (document.fullscreenElement === previewPanelRef.current) {
        setFullscreenPanel('preview')
      } else {
        setFullscreenPanel(null)
      }
    }

    document.addEventListener('fullscreenchange', syncFullscreenState)

    return () => {
    document.removeEventListener('fullscreenchange', syncFullscreenState)
    }
  }, [])

  async function toggleFullscreen(panel: 'editor' | 'preview') {
    const target =
      panel === 'editor' ? editorPanelRef.current : previewPanelRef.current

    if (!target) return

    setFullscreenError('')

    try {
      if (document.fullscreenElement === target) {
        await document.exitFullscreen()
      } else {
        if (document.fullscreenElement) {
          await document.exitFullscreen()
        }

        await target.requestFullscreen()
      }
    } catch {
      setFullscreenError(
        'Full-screen mode could not be opened. Try again in your browser.',
      )
    }
  }

  const selectedFile = files.find((file) => file.id === selectedId)

  const html =
    files.find((file) => file.filename.endsWith('.html'))?.content ?? ''
  const css =
    files.find((file) => file.filename.endsWith('.css'))?.content ?? ''
  const javascript =
    files.find((file) => file.filename.endsWith('.js'))?.content ?? ''

  const previewDocument = useMemo(() => {
    const inlineCss = css.replace(/<\/style/gi, '<\\/style')
    const inlineScript = javascript.replace(/<\/script/gi, '<\\/script')

    let documentHtml =
      html ||
      '<!doctype html><html><body><h1>Start building</h1></body></html>'

    if (/<\/head\s*>/i.test(documentHtml)) {
      documentHtml = documentHtml.replace(
        /<\/head\s*>/i,
        `<style>${inlineCss}</style></head>`,
      )
    } else {
      documentHtml = `<style>${inlineCss}</style>${documentHtml}`
    }

    documentHtml = documentHtml.replace(
      /<link\b[^>]*href=["']styles\.css["'][^>]*>/gi,
      '',
    )

    documentHtml = documentHtml.replace(
      /<script\b[^>]*src=["']script\.js["'][^>]*>\s*<\/script>/gi,
      '',
    )

    if (/<\/body\s*>/i.test(documentHtml)) {
      documentHtml = documentHtml.replace(
        /<\/body\s*>/i,
        `<script>${inlineScript}</script></body>`,
      )
    } else {
      documentHtml += `<script>${inlineScript}</script>`
    }

    return documentHtml
  }, [html, css, javascript, previewKey])

  return (
    <div className="datax-project-workspace">
      <section
        ref={editorPanelRef}
        className="dashboard-card datax-fullscreen-panel"
      >

        {fullscreenError && (
          <p role="alert" className="form-note">
            {fullscreenError}
          </p>
        )}

        <div className="datax-fullscreen-heading">
          <h2>Project Explorer</h2>
          <button
            type="button"
            onClick={() => void toggleFullscreen('editor')}
          >
            {fullscreenPanel === 'editor' ? 'Exit full screen' : 'Expand editor'}
          </button>
        </div>
        <p className="form-note">
          {canEdit
            ? 'Create files, select them from the explorer, and save your changes.'
            : 'You have read-only access to this project.'}
        </p>

        {canEdit && (
          <form
            action={createDataXLabProjectFile}
            className="dashboard-form"
          >
            <input type="hidden" name="projectId" value={projectId} />

            <label htmlFor="datax-new-filename">New filename</label>
            <input
              id="datax-new-filename"
              name="filename"
              type="text"
              placeholder="e.g. index.html or src/app.js"
              required
              maxLength={240}
            />

            <label htmlFor="datax-new-language">Language</label>
            <select
              id="datax-new-language"
              name="language"
              defaultValue="html"
              required
            >
              <option value="html">HTML</option>
              <option value="css">CSS</option>
              <option value="javascript">JavaScript</option>
              <option value="python">Python</option>
            </select>

            <p className="form-note">
              Use a matching extension: .html, .css, .js, or .py.
              For nested paths, create the parent folder first.
            </p>

            <button type="submit">Create file</button>
          </form>
        )}


        <h3>Files</h3>

        <nav className="datax-project-breadcrumbs" aria-label="Folder breadcrumbs">
          <button type="button" onClick={() => setCurrentFolder('')}>
            Root
          </button>

          {breadcrumbs.map((path) => (
            <span key={path} className="datax-project-breadcrumb-item">
              <span aria-hidden="true">/</span>
              <button
                type="button"
                aria-current={path === currentFolder ? 'location' : undefined}
                onClick={() => setCurrentFolder(path)}
              >
                {getBaseName(path)}
              </button>
            </span>
         ))}
        </nav>

        <div className="datax-project-file-list" aria-label="Project files">
          {visibleFolders.map((folder) => (
            <button
              key={folder.id}
              type="button"
              className="datax-project-file datax-project-folder"
              onClick={() => setCurrentFolder(folder.path)}
            >
              <span aria-hidden="true">📁</span> {getBaseName(folder.path)}/
            </button>
          ))}

          {visibleFiles.map((file) => (
            <button
              key={file.id}
              type="button"
              className={
                file.id === selectedId
                  ? 'datax-project-file active'
                  : 'datax-project-file'
              }
              aria-pressed={file.id === selectedId}
              onClick={() => setSelectedId(file.id)}
            >
              <span aria-hidden="true">📄</span> {getBaseName(file.filename)}
            </button>
          ))}

          {visibleFolders.length === 0 && visibleFiles.length === 0 && (
            <p className="form-note">This folder is empty.</p>
          )}
        </div>

        {canEdit && (
          <form
            action={createDataXLabProjectFolder}
            className="dashboard-form"
          >
            <input type="hidden" name="projectId" value={projectId} />

            <label htmlFor="datax-new-folder">New folder path</label>
            <input
              id="datax-new-folder"
              name="path"
              type="text"
              placeholder="e.g. src or src/components"
              required
              maxLength={240}
            />

            <p className="form-note">
              Create parent folders first when adding nested folders.
            </p>

            <button type="submit">Create folder</button>
          </form>
        )}

        <h3>Folders</h3>
        {initialFolders.length > 0 ? (
          <ul>
            {initialFolders.map((folder) => (
              <li key={folder.id}>{folder.path}/</li>
            ))}
          </ul>
        ) : (
          <p className="form-note">No folders created yet.</p>
        )}

        {selectedFile ? (
          <form
            action={saveDataXLabProjectFile}
            className="dashboard-form datax-project-editor-form"
          >
            <input type="hidden" name="projectId" value={projectId} />
            <input
              type="hidden"
              name="filename"
              value={selectedFile.filename}
            />
            <input
              type="hidden"
              name="language"
              value={selectedFile.language}
            />

            <label htmlFor="datax-project-editor">
              Editing: {selectedFile.filename}
            </label>

            <textarea
              id="datax-project-editor"
              name="content"
              value={selectedFile.content}
              readOnly={!canEdit}
              spellCheck={false}
              maxLength={200000}
              rows={22}
              onChange={(event) => {
                const value = event.target.value

                setFiles((current) =>
                  current.map((file) =>
                    file.id === selectedFile.id
                      ? { ...file, content: value }
                      : file,
                  ),
                )
              }}
              className="datax-project-code"
            />

            <p className="form-note">
              Maximum 200,000 characters per file.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                onClick={() => {
                  const isPython =
                    selectedFile.language.toLowerCase() === 'python' ||
                    selectedFile.filename.toLowerCase().endsWith('.py')

                  if (isPython) {
                    setPythonRunRequest((current) => current + 1)
                  } else {
                    setPreviewKey((current) => current + 1)
                  }
                }}
              >
                Run {selectedFile.filename}
              </button>
              {canEdit && (
                <button type="submit">Save {selectedFile.filename}</button>
              )}
            </div>
          </form>
        ) : (
          <p className="form-note">
            This project has no files yet. Create a file above to start coding.
          </p>
        )}
      </section>

      {selectedFile && (selectedFile.language.toLowerCase() === 'python' || selectedFile.filename.toLowerCase().endsWith('.py')) ? (
        <DataXLabPythonRunner code={selectedFile.content} runRequest={pythonRunRequest} />
      ) : null}

      <section
        ref={previewPanelRef}
        className="dashboard-card datax-project-preview-section datax-fullscreen-panel"
      >
        <div className="datax-project-preview-heading">
          <div>
            <h2>Live preview</h2>
            <p className="form-note">
              Preview HTML, CSS, and JavaScript in an isolated browser frame.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void toggleFullscreen('preview')}
          >
            {fullscreenPanel === 'preview' ? 'Exit full screen' : 'Expand preview'}
          </button>

          <button
            type="button"
            onClick={() => setPreviewKey((current) => current + 1)}
          >
            Refresh preview
          </button>
        </div>

        <iframe
          key={previewKey}
          title="Data X Lab project preview"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={previewDocument}
          className="datax-project-preview"
        />
      </section>
    </div>
  )
}
