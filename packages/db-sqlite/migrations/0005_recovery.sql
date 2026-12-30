CREATE TABLE `recovered_events` (
	`sequence` integer PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`body` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recovered_events_event_id_unique` ON `recovered_events` (`event_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `recovered_events_transaction_id_unique` ON `recovered_events` (`transaction_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `recovered_events_idempotency_key_unique` ON `recovered_events` (`idempotency_key`);--> statement-breakpoint
CREATE TABLE `recovered_files` (
	`sequence` integer PRIMARY KEY NOT NULL,
	`digest` text NOT NULL,
	`metadata` text NOT NULL,
	`ciphertext` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recovered_files_digest_unique` ON `recovered_files` (`digest`);--> statement-breakpoint
CREATE TABLE `restoration` (
	`database_id` text PRIMARY KEY NOT NULL,
	`manifest` text NOT NULL,
	`verified` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`database_id`) REFERENCES `local_authority`(`database_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `sync_files` ADD `identity` text;