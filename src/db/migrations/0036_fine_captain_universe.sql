CREATE TABLE "case_ai_analyses" (
	"id" serial PRIMARY KEY NOT NULL,
	"case_id" integer NOT NULL,
	"organization_id" integer NOT NULL,
	"language_code" varchar(8) DEFAULT 'ar' NOT NULL,
	"status" varchar(50) DEFAULT 'pending' NOT NULL,
	"summary" text,
	"strengths_json" text DEFAULT '[]' NOT NULL,
	"weaknesses_json" text DEFAULT '[]' NOT NULL,
	"risks_json" text DEFAULT '[]' NOT NULL,
	"recommendations_json" text DEFAULT '[]' NOT NULL,
	"relevant_regulations_json" text DEFAULT '[]' NOT NULL,
	"suggested_strategy" text,
	"confidence" real DEFAULT 0 NOT NULL,
	"case_content_hash" varchar(64),
	"method" varchar(120),
	"error_code" varchar(120),
	"warnings_json" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"last_attempt_at" timestamp,
	"triggered_by_user_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "waitlist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "case_ai_analyses" ADD CONSTRAINT "case_ai_analyses_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_ai_analyses" ADD CONSTRAINT "case_ai_analyses_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_ai_analyses" ADD CONSTRAINT "case_ai_analyses_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "case_ai_analyses_case_lang_uidx" ON "case_ai_analyses" USING btree ("case_id","language_code");--> statement-breakpoint
CREATE INDEX "case_ai_analyses_org_status_updated_idx" ON "case_ai_analyses" USING btree ("organization_id","status","updated_at");