BEGIN;

CREATE TABLE IF NOT EXISTS public.datax_lab_chat_clears (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL
    REFERENCES public.datax_lab_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL
    REFERENCES public.app_users(id) ON DELETE CASCADE,
  cleared_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT datax_lab_chat_clears_room_user_unique
    UNIQUE (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS datax_lab_chat_clears_user_room_idx
  ON public.datax_lab_chat_clears (user_id, room_id);

ALTER TABLE public.datax_lab_chat_clears ENABLE ROW LEVEL SECURITY;

COMMIT;
