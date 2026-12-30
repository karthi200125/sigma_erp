CREATE TABLE `sync_checkpoint` (
	`database_id` text PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`settings` text,
	`success` integer,
	`issue` text,
	`retry` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`manual` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`database_id`) REFERENCES `local_authority`(`database_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `sync_files` (
	`digest` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL
);
