-- Prevent Supabase from exposing these multi-tenant tables as unrestricted.
-- The app reads and writes through the backend database connection, so enabling
-- RLS without public policies safely denies anon/authenticated access by default.

ALTER TABLE "unsubscribe_entry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inbound_email" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_thread" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reply_draft" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unibox_folder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unibox_saved_view" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "thread_label" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "thread_label_assignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inbox_daily_stats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inbox_issue" ENABLE ROW LEVEL SECURITY;
