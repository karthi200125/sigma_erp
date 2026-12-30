CREATE TABLE "sync_feed" (
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"key" text NOT NULL,
	"revision" integer NOT NULL,
	"body" jsonb NOT NULL,
	CONSTRAINT "sync_feed_company_id_branch_id_sequence_pk" PRIMARY KEY("company_id","branch_id","sequence"),
	CONSTRAINT "sync_feed_company_id_branch_id_key_revision_unique" UNIQUE("company_id","branch_id","key","revision")
);
--> statement-breakpoint
ALTER TABLE "sync_feed" ADD CONSTRAINT "sync_feed_company_id_branch_id_branches_company_id_id_fk" FOREIGN KEY ("company_id","branch_id") REFERENCES "public"."branches"("company_id","id") ON DELETE no action ON UPDATE no action;