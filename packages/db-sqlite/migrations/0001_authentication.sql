CREATE TABLE `branch_roles` (
	`company_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`role_id` text NOT NULL,
	PRIMARY KEY(`company_id`, `membership_id`, `branch_id`, `role_id`),
	FOREIGN KEY (`company_id`,`membership_id`,`branch_id`) REFERENCES `branch_memberships`(`company_id`,`membership_id`,`branch_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company_id`,`role_id`) REFERENCES `roles`(`company_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `branch_role_lookup` ON `branch_roles` (`company_id`,`role_id`);