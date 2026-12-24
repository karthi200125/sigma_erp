CREATE TABLE `branch_memberships` (
	`company_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`company_id`, `membership_id`, `branch_id`),
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company_id`,`membership_id`) REFERENCES `company_memberships`(`company_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company_id`,`branch_id`) REFERENCES `branches`(`company_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "branch_memberships_status" CHECK("branch_memberships"."status" in ('ACTIVE','INACTIVE'))
);
--> statement-breakpoint
CREATE INDEX `branch_memberships_reverse` ON `branch_memberships` (`company_id`,`branch_id`);--> statement-breakpoint
CREATE TABLE `branches` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`email` text,
	`phone` text,
	`is_head_office` integer NOT NULL,
	`deployment_mode` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "branches_status" CHECK("branches"."status" in ('ACTIVE','INACTIVE')),
	CONSTRAINT "branch_mode" CHECK("branches"."deployment_mode" in ('LOCAL','CLOUD')),
	CONSTRAINT "head_flag" CHECK("branches"."is_head_office" in (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `branch_code` ON `branches` (`company_id`,`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `branch_scope` ON `branches` (`company_id`,`id`);--> statement-breakpoint
CREATE TABLE `companies` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`legal_name` text,
	`logo` text,
	`gstin` text,
	`address` text,
	`email` text,
	`phone` text,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "companies_status" CHECK("companies"."status" in ('ACTIVE','INACTIVE'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `companies_code_unique` ON `companies` (`code`);--> statement-breakpoint
CREATE TABLE `company_memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`user_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "company_memberships_status" CHECK("company_memberships"."status" in ('ACTIVE','INACTIVE'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_scope` ON `company_memberships` (`company_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_company` ON `company_memberships` (`user_id`,`company_id`);--> statement-breakpoint
CREATE TABLE `membership_roles` (
	`company_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`role_id` text NOT NULL,
	PRIMARY KEY(`company_id`, `membership_id`, `role_id`),
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company_id`,`membership_id`) REFERENCES `company_memberships`(`company_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company_id`,`role_id`) REFERENCES `roles`(`company_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `membership_roles_reverse` ON `membership_roles` (`company_id`,`role_id`);--> statement-breakpoint
CREATE TABLE `permissions` (
	`key` text PRIMARY KEY NOT NULL,
	CONSTRAINT "tenant_keys" CHECK("permissions"."key" in ('branches.create','branches.read','branches.update','employees.create','employees.read','employees.update','roles.manage'))
);
--> statement-breakpoint
CREATE TABLE `role_permissions` (
	`company_id` text NOT NULL,
	`role_id` text NOT NULL,
	`permission_key` text NOT NULL,
	PRIMARY KEY(`company_id`, `role_id`, `permission_key`),
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`permission_key`) REFERENCES `permissions`(`key`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company_id`,`role_id`) REFERENCES `roles`(`company_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `role_permissions_reverse` ON `role_permissions` (`permission_key`);--> statement-breakpoint
CREATE TABLE `roles` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`key` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `role_scope` ON `roles` (`company_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `role_key` ON `roles` (`company_id`,`key`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`full_name` text NOT NULL,
	`profile_image` text,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "users_status" CHECK("users"."status" in ('ACTIVE','INACTIVE'))
);
