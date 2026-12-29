CREATE TABLE "server_enrollments" (
	"device_id" uuid PRIMARY KEY NOT NULL,
	"enrollment_hash" text,
	"credential_hash" text,
	"database_id" uuid,
	"completion_id" uuid,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"completed_at" timestamp (3) with time zone,
	CONSTRAINT "server_enrollments_enrollment_hash_unique" UNIQUE("enrollment_hash"),
	CONSTRAINT "server_enrollments_credential_hash_unique" UNIQUE("credential_hash"),
	CONSTRAINT "server_enrollments_database_id_unique" UNIQUE("database_id"),
	CONSTRAINT "server_enrollments_completion_id_unique" UNIQUE("completion_id")
);
--> statement-breakpoint
ALTER TABLE "server_enrollments" ADD CONSTRAINT "server_enrollments_device_id_registered_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."registered_devices"("id") ON DELETE no action ON UPDATE no action;