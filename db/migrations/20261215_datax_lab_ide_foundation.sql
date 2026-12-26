BEGIN;

-- Support relative paths while rejecting absolute paths, backslashes,
-- empty path segments, and "." or ".." path traversal segments.
ALTER TABLE public.datax_lab_project_files
  DROP CONSTRAINT datax_lab_project_files_filename_check;

ALTER TABLE public.datax_lab_project_files
  ADD CONSTRAINT datax_lab_project_files_filename_check
  CHECK (
    length(trim(filename)) BETWEEN 1 AND 240
    AND filename ~ '^[A-Za-z0-9][A-Za-z0-9._ -]*(/[A-Za-z0-9][A-Za-z0-9._ -]*)*$'
  );

ALTER TABLE public.datax_lab_project_files
  DROP CONSTRAINT datax_lab_project_files_language_check;

ALTER TABLE public.datax_lab_project_files
  ADD CONSTRAINT datax_lab_project_files_language_check
  CHECK (language IN ('html', 'css', 'javascript', 'python'));

-- Store folders independently so empty folders persist.
CREATE TABLE public.datax_lab_project_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL
    REFERENCES public.datax_lab_projects(id) ON DELETE CASCADE,
  path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT datax_lab_project_folders_path_check
    CHECK (
      length(trim(path)) BETWEEN 1 AND 240
      AND path ~ '^[A-Za-z0-9][A-Za-z0-9._ -]*(/[A-Za-z0-9][A-Za-z0-9._ -]*)*$'
    ),

  CONSTRAINT datax_lab_project_folders_project_path_unique
    UNIQUE (project_id, path)
);

CREATE INDEX datax_lab_project_folders_project_idx
  ON public.datax_lab_project_folders (project_id, path);

ALTER TABLE public.datax_lab_project_folders ENABLE ROW LEVEL SECURITY;

COMMIT;
