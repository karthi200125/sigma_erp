CREATE TABLE "branch_roles" (
	"company_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	CONSTRAINT "branch_roles_company_id_membership_id_branch_id_role_id_pk" PRIMARY KEY("company_id","membership_id","branch_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "auth_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event" text NOT NULL,
	"user_id" uuid,
	"company_id" uuid,
	"branch_id" uuid,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employee_credentials" (
	"membership_id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"must_change" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "employee_login" UNIQUE("company_id","username"),
	CONSTRAINT "employee_username" CHECK ("employee_credentials"."username" ~ '^[a-z0-9._-]{1,128}$')
);
--> statement-breakpoint
CREATE TABLE "login_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"attempts" integer NOT NULL,
	"reset_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "username" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "must_change" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "access_hash" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "access_expires_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "credential_version" integer;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "membership_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "branch_id" uuid;--> statement-breakpoint
ALTER TABLE "branch_roles" ADD CONSTRAINT "branch_assignment_fk" FOREIGN KEY ("company_id","membership_id","branch_id") REFERENCES "public"."branch_memberships"("company_id","membership_id","branch_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_roles" ADD CONSTRAINT "branch_role_fk" FOREIGN KEY ("company_id","role_id") REFERENCES "public"."roles"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_events" ADD CONSTRAINT "auth_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_events" ADD CONSTRAINT "event_branch_fk" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_credentials" ADD CONSTRAINT "employee_membership_fk" FOREIGN KEY ("company_id","membership_id") REFERENCES "public"."company_memberships"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branch_role_lookup" ON "branch_roles" USING btree ("company_id","role_id");--> statement-breakpoint
CREATE INDEX "auth_history" ON "auth_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "login_limit_expiry" ON "login_limits" USING btree ("reset_at");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "session_workspace_fk" FOREIGN KEY ("company_id","membership_id","branch_id") REFERENCES "public"."branch_memberships"("company_id","membership_id","branch_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_access_hash_unique" UNIQUE("access_hash");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "session_scope" CHECK (num_nonnulls("sessions"."company_id","sessions"."membership_id","sessions"."branch_id") in (0,3));--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "access_digest" CHECK ("sessions"."access_hash" ~ '^[0-9a-f]{64}$');