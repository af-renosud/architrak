CREATE TABLE IF NOT EXISTS "document_notes" (
"id" serial PRIMARY KEY NOT NULL,
"project_id" integer NOT NULL,
"devis_id" integer,
"invoice_id" integer,
"body" text NOT NULL,
"author_user_id" integer NOT NULL,
"created_at" timestamp with time zone DEFAULT now() NOT NULL,
"deleted_at" timestamp with time zone,
CONSTRAINT "document_notes_one_subject" CHECK (num_nonnulls("document_notes"."devis_id", "document_notes"."invoice_id") = 1),
CONSTRAINT "document_notes_body_length" CHECK (char_length(btrim("document_notes"."body")) BETWEEN 1 AND 5000)
);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'document_notes_project_id_projects_id_fk') THEN
    ALTER TABLE "document_notes" ADD CONSTRAINT "document_notes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'document_notes_devis_id_devis_id_fk') THEN
    ALTER TABLE "document_notes" ADD CONSTRAINT "document_notes_devis_id_devis_id_fk" FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'document_notes_invoice_id_invoices_id_fk') THEN
    ALTER TABLE "document_notes" ADD CONSTRAINT "document_notes_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'document_notes_author_user_id_users_id_fk') THEN
    ALTER TABLE "document_notes" ADD CONSTRAINT "document_notes_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'document_notes_one_subject') THEN
    ALTER TABLE "document_notes" ADD CONSTRAINT "document_notes_one_subject" CHECK (num_nonnulls("devis_id", "invoice_id") = 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'document_notes_body_length') THEN
    ALTER TABLE "document_notes" ADD CONSTRAINT "document_notes_body_length" CHECK (char_length(btrim("body")) BETWEEN 1 AND 5000);
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_notes_devis_idx" ON "document_notes" USING btree ("devis_id","id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_notes_invoice_idx" ON "document_notes" USING btree ("invoice_id","id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_notes_project_idx" ON "document_notes" USING btree ("project_id");
