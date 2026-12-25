CREATE TABLE "activation_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"hash" text NOT NULL,
	"license_id" uuid NOT NULL,
	"issued_by" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"revoked_at" timestamp (3) with time zone,
	"consumed_at" timestamp (3) with time zone,
	"device_id" uuid,
	"replaces" uuid,
	CONSTRAINT "activation_codes_hash_unique" UNIQUE("hash"),
	CONSTRAINT "activation_codes_device_id_unique" UNIQUE("device_id"),
	CONSTRAINT "activation_kind" CHECK ("activation_codes"."kind" in ('SERVER','DESKTOP','MOBILE')),
	CONSTRAINT "activation_state" CHECK (("activation_codes"."device_id" is null)=("activation_codes"."consumed_at" is null) and ("activation_codes"."revoked_at" is null or "activation_codes"."consumed_at" is null) and "activation_codes"."expires_at">"activation_codes"."created_at")
);
--> statement-breakpoint
CREATE TABLE "device_credentials" (
	"device_id" uuid PRIMARY KEY NOT NULL,
	"hash" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_credentials_hash_unique" UNIQUE("hash")
);
--> statement-breakpoint
CREATE TABLE "registered_devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"license_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"installation_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp (3) with time zone,
	CONSTRAINT "device_scope" UNIQUE("company_id","branch_id","kind","id"),
	CONSTRAINT "device_kind" CHECK ("registered_devices"."kind" in ('SERVER','DESKTOP','MOBILE'))
);
--> statement-breakpoint
CREATE TABLE "licenses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "licenses_company_id_unique" UNIQUE("company_id"),
	CONSTRAINT "license_scope" UNIQUE("company_id","id")
);
--> statement-breakpoint
ALTER TABLE "subscriptions" DROP CONSTRAINT "term_dates";--> statement-breakpoint
ALTER TABLE "subscriptions" ALTER COLUMN "starts" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ALTER COLUMN "ends" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_issued_by_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activation_codes" ADD CONSTRAINT "code_branch" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activation_codes" ADD CONSTRAINT "code_license" FOREIGN KEY ("company_id","license_id") REFERENCES "public"."licenses"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activation_codes" ADD CONSTRAINT "code_device_id" FOREIGN KEY ("company_id","branch_id","kind","device_id") REFERENCES "public"."registered_devices"("company_id","branch_id","kind","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activation_codes" ADD CONSTRAINT "code_replaces" FOREIGN KEY ("company_id","branch_id","kind","replaces") REFERENCES "public"."registered_devices"("company_id","branch_id","kind","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_credentials" ADD CONSTRAINT "device_credentials_device_id_registered_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."registered_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registered_devices" ADD CONSTRAINT "device_branch" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registered_devices" ADD CONSTRAINT "device_license" FOREIGN KEY ("company_id","license_id") REFERENCES "public"."licenses"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licenses" ADD CONSTRAINT "license_subscription" FOREIGN KEY ("company_id","subscription_id") REFERENCES "public"."subscriptions"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activation_scope" ON "activation_codes" USING btree ("company_id","branch_id","created_at");--> statement-breakpoint
CREATE INDEX "replacement_history" ON "activation_codes" USING btree ("replaces");--> statement-breakpoint
CREATE UNIQUE INDEX "active_branch_server" ON "registered_devices" USING btree ("company_id","branch_id") WHERE "registered_devices"."kind"='SERVER' and "registered_devices"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "active_installation" ON "registered_devices" USING btree ("installation_id") WHERE "registered_devices"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "device_usage" ON "registered_devices" USING btree ("company_id","revoked_at");--> statement-breakpoint
CREATE INDEX "branch_events" ON "auth_events" USING btree ("company_id","branch_id","created_at");--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "term_dates" CHECK ((starts is not null and ends is not null and ends>starts) or (starts is null and ends is null and status='TRIAL' and next_plan_id is null and not cancel_at_end));