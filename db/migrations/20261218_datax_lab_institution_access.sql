-- Explicit platform-admin-controlled access to Data X Lab.
-- Existing institutions remain ungranted until an administrator grants access.

ALTER TABLE public.datax_institutions
  ADD COLUMN IF NOT EXISTS lab_access_granted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS lab_access_granted_at timestamptz,
  ADD COLUMN IF NOT EXISTS lab_access_granted_by_user_id uuid
    REFERENCES public.app_users(id) ON DELETE SET NULL;
