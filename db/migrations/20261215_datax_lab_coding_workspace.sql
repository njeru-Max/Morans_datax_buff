BEGIN;

CREATE TABLE IF NOT EXISTS public.datax_lab_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL
    REFERENCES public.datax_institutions(id) ON DELETE CASCADE,
  created_by_user_id uuid NOT NULL
    REFERENCES public.app_users(id) ON DELETE RESTRICT,
  name text NOT NULL
    CHECK (length(trim(name)) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT ''
    CHECK (length(description) <= 500),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.datax_lab_project_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL
    REFERENCES public.datax_lab_projects(id) ON DELETE CASCADE,
  filename text NOT NULL
    CHECK (length(trim(filename)) BETWEEN 1 AND 120),
  language text NOT NULL
    CHECK (language IN ('html', 'css', 'javascript')),
  content text NOT NULL DEFAULT ''
    CHECK (length(content) <= 200000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT datax_lab_project_files_project_filename_unique
    UNIQUE (project_id, filename)
);

CREATE INDEX IF NOT EXISTS datax_lab_projects_institution_status_idx
  ON public.datax_lab_projects (institution_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS datax_lab_project_files_project_idx
  ON public.datax_lab_project_files (project_id, filename);

ALTER TABLE public.datax_lab_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.datax_lab_project_files ENABLE ROW LEVEL SECURITY;

COMMIT;
