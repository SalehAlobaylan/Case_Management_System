ALTER TABLE "waitlist" ADD COLUMN IF NOT EXISTS "feedback_type" varchar(255);--> statement-breakpoint
ALTER TABLE "waitlist" ADD COLUMN IF NOT EXISTS "feedback_text" text;
