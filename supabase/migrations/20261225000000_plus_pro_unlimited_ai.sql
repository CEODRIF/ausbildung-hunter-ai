-- =============================================================================
-- 20261225000000 — plus/pro limits (owner decision, 2026-12-01)
--
-- WHAT CHANGES (and ONLY this):
--   ai_assistant        -> UNLIMITED  (billing_plans.ai_requests_per_day = NULL;
--                                       the engine treats a non-number as
--                                       "unmetered", never as zero)
--   resume_ai           -> UNLIMITED  (JSON null in the matrix)
--   cover_letter        -> UNLIMITED  (JSON null in the matrix)
--
-- The PAGE keeps its own daily ceiling (100 generations/day, enforced by the
-- routes' rate limits, migration-free): an unlimited plan never lifts the
-- page limit — the page governs, not the plan (owner decision 2026-12-01).
--   opportunity_search  -> UNLIMITED  (JSON null in the matrix = unmetered)
--
-- Everything else keeps the value seeded by 20261125000000 (scanner,
-- deckblatt, email_drafts, saved_opportunities, saved_applications,
-- salary_calculator, automation, upload) — the jsonb merge below touches only
-- the four keys above. Legacy per-day e-mail columns are untouched.
--
-- WHY an UPDATE (not a new seed): the matrix lives in the database and the
-- entitlement service reads it there (commercial-plans.ts / plans.ts are
-- display mirrors). `billing_plans.feature_limits` is operator-managed, so
-- the change is a deliberate, unconditional UPDATE of exactly the two
-- admin-assigned tiers.
--
-- SAFETY: idempotent (re-running yields the same rows), scoped to
-- plan_id in ('plus','pro'), and jsonb `||` keeps every other key intact.
-- =============================================================================

update public.billing_plans
   set ai_requests_per_day = null,
       feature_limits = coalesce(feature_limits, '{}'::jsonb) || '{
         "cover_letter": null,
         "resume_ai": null,
         "opportunity_search": null
       }'::jsonb
 where plan_id in ('plus', 'pro');

-- Verify (read-only, informational): the four keys must now read
--   plus/pro: ai_requests_per_day = NULL, cover_letter = 100, resume_ai = 100,
--             opportunity_search = null
-- select plan_id, ai_requests_per_day, emails_per_day,
--        feature_limits->'cover_letter'      as cover_letter,
--        feature_limits->'resume_ai'         as resume_ai,
--        feature_limits->'opportunity_search' as opportunity_search
--   from public.billing_plans
--  where plan_id in ('plus','pro');
