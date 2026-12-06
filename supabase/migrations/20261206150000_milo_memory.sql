-- Milo assistant: remember each user's conversation and chosen chat language.
ALTER TABLE public.assistant_conversations
  ADD COLUMN IF NOT EXISTS language text CHECK (language IN ('ar', 'en')),
  ADD COLUMN IF NOT EXISTS summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 6000);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assistant_conversations TO authenticated;
