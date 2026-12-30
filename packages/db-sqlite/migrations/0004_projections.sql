CREATE TABLE `sync_inbox` (
	`sequence` integer PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`revision` integer NOT NULL,
	`body` text NOT NULL
);
