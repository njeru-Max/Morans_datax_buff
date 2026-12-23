ALTER TABLE public.app_users
ADD COLUMN IF NOT EXISTS chat_display_name varchar(40);

ALTER TABLE public.app_users
ADD CONSTRAINT app_users_chat_display_name_length
CHECK (
  chat_display_name IS NULL
  OR char_length(btrim(chat_display_name)) BETWEEN 1 AND 40
);
