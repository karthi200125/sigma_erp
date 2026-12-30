CREATE TABLE "sync_journal" (
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"event_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"stream" text NOT NULL,
	"revision" integer NOT NULL,
	"body" jsonb NOT NULL,
	CONSTRAINT "sync_journal_company_id_branch_id_sequence_pk" PRIMARY KEY("company_id","branch_id","sequence"),
	CONSTRAINT "sync_journal_company_id_branch_id_event_id_unique" UNIQUE("company_id","branch_id","event_id"),
	CONSTRAINT "sync_journal_company_id_branch_id_transaction_id_unique" UNIQUE("company_id","branch_id","transaction_id"),
	CONSTRAINT "sync_journal_company_id_branch_id_idempotency_key_unique" UNIQUE("company_id","branch_id","idempotency_key"),
	CONSTRAINT "sync_journal_company_id_branch_id_stream_revision_unique" UNIQUE("company_id","branch_id","stream","revision")
);
--> statement-breakpoint
CREATE TABLE "sync_policies" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL,
	"settings" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_reports" (
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"database_id" uuid,
	"head" integer DEFAULT 0 NOT NULL,
	"request_id" uuid,
	"reported" timestamp (3) with time zone,
	"success" timestamp (3) with time zone,
	"pending" integer,
	"files" integer,
	"issue" text,
	CONSTRAINT "sync_reports_company_id_branch_id_pk" PRIMARY KEY("company_id","branch_id")
);
--> statement-breakpoint
ALTER TABLE "sync_journal" ADD CONSTRAINT "sync_journal_company_id_branch_id_branches_company_id_id_fk" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_policies" ADD CONSTRAINT "sync_policies_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_reports" ADD CONSTRAINT "sync_reports_company_id_branch_id_branches_company_id_id_fk" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;