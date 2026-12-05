-- Claim workspace: contractor questions on invoices and situations (same
-- question system as the devis) and an append-only audit of "Claim checked".
-- Replay-safe: every statement tolerates its artifact already existing.
ALTER TABLE "devis_checks" ADD COLUMN IF NOT EXISTS "invoice_id" integer;
--> statement-breakpoint
ALTER TABLE "devis_checks" ADD COLUMN IF NOT EXISTS "situation_id" integer;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'devis_checks_invoice_id_invoices_id_fk') THEN
    ALTER TABLE "devis_checks" ADD CONSTRAINT "devis_checks_invoice_id_invoices_id_fk"
      FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'devis_checks_situation_id_situations_id_fk') THEN
    ALTER TABLE "devis_checks" ADD CONSTRAINT "devis_checks_situation_id_situations_id_fk"
      FOREIGN KEY ("situation_id") REFERENCES "public"."situations"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "devis_checks" DROP CONSTRAINT IF EXISTS "devis_checks_origin_check";
--> statement-breakpoint
ALTER TABLE "devis_checks" ADD CONSTRAINT "devis_checks_origin_check"
  CHECK ("devis_checks"."origin" IN ('line_item', 'general', 'situation_line'));
--> statement-breakpoint
ALTER TABLE "devis_checks" DROP CONSTRAINT IF EXISTS "devis_checks_claim_subject_check";
--> statement-breakpoint
ALTER TABLE "devis_checks" ADD CONSTRAINT "devis_checks_claim_subject_check"
  CHECK (NOT ("devis_checks"."invoice_id" IS NOT NULL AND "devis_checks"."situation_id" IS NOT NULL)
      AND ("devis_checks"."origin" <> 'situation_line' OR "devis_checks"."situation_id" IS NOT NULL)
      AND ("devis_checks"."origin" <> 'line_item' OR ("devis_checks"."invoice_id" IS NULL AND "devis_checks"."situation_id" IS NULL)));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "devis_checks_situation_line_unique_idx" ON "devis_checks" USING btree ("situation_id","line_item_id")
  WHERE "devis_checks"."origin" = 'situation_line' AND "devis_checks"."line_item_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "devis_checks_invoice_id_idx" ON "devis_checks" USING btree ("invoice_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "devis_checks_situation_id_idx" ON "devis_checks" USING btree ("situation_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "claim_check_events" (
  "id" serial PRIMARY KEY NOT NULL,
  "project_id" integer NOT NULL,
  "claim_key" text NOT NULL,
  "devis_id" integer NOT NULL,
  "invoice_id" integer,
  "situation_id" integer,
  "version" text NOT NULL,
  "steps" jsonb NOT NULL,
  "open_questions_reason" text,
  "user_id" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_check_events_project_id_projects_id_fk') THEN
    ALTER TABLE "claim_check_events" ADD CONSTRAINT "claim_check_events_project_id_projects_id_fk"
      FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_check_events_devis_id_devis_id_fk') THEN
    ALTER TABLE "claim_check_events" ADD CONSTRAINT "claim_check_events_devis_id_devis_id_fk"
      FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_check_events_invoice_id_invoices_id_fk') THEN
    ALTER TABLE "claim_check_events" ADD CONSTRAINT "claim_check_events_invoice_id_invoices_id_fk"
      FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_check_events_situation_id_situations_id_fk') THEN
    ALTER TABLE "claim_check_events" ADD CONSTRAINT "claim_check_events_situation_id_situations_id_fk"
      FOREIGN KEY ("situation_id") REFERENCES "public"."situations"("id") ON DELETE set null ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_check_events_user_id_users_id_fk') THEN
    ALTER TABLE "claim_check_events" ADD CONSTRAINT "claim_check_events_user_id_users_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "claim_check_events_claim_idx" ON "claim_check_events" USING btree ("claim_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "claim_check_events_devis_idx" ON "claim_check_events" USING btree ("devis_id");
