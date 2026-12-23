BEGIN;

CREATE TABLE IF NOT EXISTS public.datax_lab_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL
    REFERENCES public.datax_institutions(id) ON DELETE CASCADE,
  name text NOT NULL
    CHECK (length(trim(name)) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT ''
    CHECK (length(description) <= 500),
  created_by_user_id uuid NOT NULL
    REFERENCES public.app_users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.datax_lab_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL
    REFERENCES public.datax_lab_rooms(id) ON DELETE CASCADE,
  author_user_id uuid NOT NULL
    REFERENCES public.app_users(id) ON DELETE RESTRICT,
  body text NOT NULL
    CHECK (length(trim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS datax_lab_rooms_institution_status_idx
  ON public.datax_lab_rooms (institution_id, status, created_at);

CREATE INDEX IF NOT EXISTS datax_lab_messages_room_created_idx
  ON public.datax_lab_messages (room_id, created_at DESC);

ALTER TABLE public.datax_lab_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.datax_lab_messages ENABLE ROW LEVEL SECURITY;

COMMIT;
