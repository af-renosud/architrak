ALTER TABLE "certificats" ADD COLUMN IF NOT EXISTS "manual_exception_reason" text;--> statement-breakpoint
ALTER TABLE "certificats" ADD COLUMN IF NOT EXISTS "manual_exception_by_user_id" integer;--> statement-breakpoint
ALTER TABLE "certificats" ADD COLUMN IF NOT EXISTS "manual_exception_at" timestamp;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'certificats_manual_exception_by_user_id_users_id_fk'
  ) THEN
    ALTER TABLE "certificats" ADD CONSTRAINT "certificats_manual_exception_by_user_id_users_id_fk"
      FOREIGN KEY ("manual_exception_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
  END IF;
END $$;
