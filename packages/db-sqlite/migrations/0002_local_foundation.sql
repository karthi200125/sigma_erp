CREATE TABLE `local_authority` (
	`singleton` integer PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`server_id` text NOT NULL,
	`installation_id` text NOT NULL,
	`license_id` text NOT NULL,
	`database_id` text NOT NULL,
	`denied` integer DEFAULT 1 NOT NULL,
	`high_water` integer DEFAULT 0 NOT NULL,
	`issued` integer DEFAULT 0 NOT NULL,
	`grant_hash` text,
	CONSTRAINT "one_authority" CHECK("local_authority"."singleton"=1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `local_authority_database_id_unique` ON `local_authority` (`database_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `authority_scope` ON `local_authority` (`company_id`,`branch_id`,`server_id`);--> statement-breakpoint
CREATE TABLE `local_outbox` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`server_id` text NOT NULL,
	`event_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`version` integer NOT NULL,
	`event_type` text NOT NULL,
	`payload` text NOT NULL,
	`expected_revision` integer NOT NULL,
	`created_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`retry_at` integer,
	`acknowledged_at` integer,
	FOREIGN KEY (`company_id`,`branch_id`,`server_id`) REFERENCES `local_authority`(`company_id`,`branch_id`,`server_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "outbox_valid" CHECK("local_outbox"."version"=1 and "local_outbox"."expected_revision">=0 and "local_outbox"."attempts">=0 and json_valid("local_outbox"."payload"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `local_outbox_event_id_unique` ON `local_outbox` (`event_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `local_outbox_transaction_id_unique` ON `local_outbox` (`transaction_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `local_outbox_idempotency_key_unique` ON `local_outbox` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `outbox_pending` ON `local_outbox` (`acknowledged_at`,`sequence`);
--> statement-breakpoint
CREATE TRIGGER outbox_no_delete BEFORE DELETE ON local_outbox
BEGIN SELECT RAISE(ABORT,'outbox retention required'); END;
--> statement-breakpoint
CREATE TRIGGER outbox_immutable BEFORE UPDATE OF sequence,company_id,branch_id,server_id,event_id,transaction_id,idempotency_key,version,event_type,payload,expected_revision,created_at ON local_outbox
BEGIN SELECT RAISE(ABORT,'immutable event'); END;
--> statement-breakpoint
CREATE TRIGGER authority_immutable BEFORE UPDATE OF database_id,company_id,branch_id,server_id,installation_id,license_id ON local_authority
BEGIN SELECT RAISE(ABORT,'immutable binding'); END;
--> statement-breakpoint
CREATE TRIGGER authority_no_delete BEFORE DELETE ON local_authority
BEGIN SELECT RAISE(ABORT,'binding required'); END;
