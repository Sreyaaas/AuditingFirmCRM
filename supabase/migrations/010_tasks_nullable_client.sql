-- 010_tasks_nullable_client.sql
-- Allows tasks generated from Master Data or ad-hoc entries to save cleanly
-- even before a client profile exists, while keeping foreign key integrity when linked.

ALTER TABLE public.tasks ALTER COLUMN client_id DROP NOT NULL;
