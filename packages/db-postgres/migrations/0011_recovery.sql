CREATE TABLE "recoveries" (
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"device_id" uuid PRIMARY KEY NOT NULL,
	"previous" uuid NOT NULL,
	"database_id" uuid NOT NULL,
	"source" uuid NOT NULL,
	"proof" jsonb NOT NULL,
	"checkpoint" timestamp (3) with time zone NOT NULL,
	"updated" timestamp (3) with time zone NOT NULL,
	"status" text NOT NULL,
	"received" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "recoveries_database_id_unique" UNIQUE("database_id")
);
--> statement-breakpoint
CREATE TABLE "recovery_files" (
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"digest" text NOT NULL,
	"checksum" text NOT NULL,
	"identity" text NOT NULL,
	CONSTRAINT "recovery_files_company_id_branch_id_sequence_pk" PRIMARY KEY("company_id","branch_id","sequence"),
	CONSTRAINT "recovery_files_company_id_branch_id_digest_unique" UNIQUE("company_id","branch_id","digest")
);
--> statement-breakpoint
CREATE TABLE "recovery_points" (
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"database_id" uuid NOT NULL,
	"proof" jsonb NOT NULL,
	"completed" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "recovery_points_company_id_branch_id_pk" PRIMARY KEY("company_id","branch_id")
);
--> statement-breakpoint
ALTER TABLE "recoveries" ADD CONSTRAINT "recoveries_device_id_registered_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."registered_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recoveries" ADD CONSTRAINT "recoveries_previous_registered_devices_id_fk" FOREIGN KEY ("previous") REFERENCES "public"."registered_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recoveries" ADD CONSTRAINT "recoveries_company_id_branch_id_branches_company_id_id_fk" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_files" ADD CONSTRAINT "recovery_files_company_id_branch_id_branches_company_id_id_fk" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_points" ADD CONSTRAINT "recovery_points_company_id_branch_id_branches_company_id_id_fk" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;