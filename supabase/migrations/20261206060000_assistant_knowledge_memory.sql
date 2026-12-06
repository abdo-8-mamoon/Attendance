BEGIN;

CREATE TABLE public.assistant_knowledge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  content text NOT NULL CHECK (char_length(btrim(content)) BETWEEN 5 AND 1500),
  audience text NOT NULL DEFAULT 'manager_only' CHECK (audience IN ('manager_only', 'all_staff')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, title)
);

ALTER TABLE public.assistant_knowledge ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.assistant_knowledge TO authenticated;

CREATE POLICY assistant_knowledge_select_company ON public.assistant_knowledge
  FOR SELECT TO authenticated
  USING (
    company_id = (SELECT public.current_company_id())
    AND (
      (SELECT public.current_user_role()) = 'manager'
      OR audience = 'all_staff'
    )
  );

CREATE POLICY assistant_knowledge_insert_manager ON public.assistant_knowledge
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = (SELECT public.current_company_id())
    AND (SELECT public.current_user_role()) = 'manager'
    AND created_by = (SELECT auth.uid())
    AND updated_by = (SELECT auth.uid())
  );

CREATE POLICY assistant_knowledge_update_manager ON public.assistant_knowledge
  FOR UPDATE TO authenticated
  USING (
    company_id = (SELECT public.current_company_id())
    AND (SELECT public.current_user_role()) = 'manager'
  )
  WITH CHECK (
    company_id = (SELECT public.current_company_id())
    AND (SELECT public.current_user_role()) = 'manager'
    AND updated_by = (SELECT auth.uid())
  );

CREATE INDEX assistant_knowledge_company_audience_idx
  ON public.assistant_knowledge(company_id, audience, updated_at DESC);

COMMIT;
