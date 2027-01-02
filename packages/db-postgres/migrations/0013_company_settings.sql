
CREATE TABLE company_settings (
 company_id uuid PRIMARY KEY REFERENCES companies(id),
 stage integer NOT NULL DEFAULT 0 CHECK(stage BETWEEN 0 AND 5),
 paused boolean NOT NULL DEFAULT false,
 extra jsonb NOT NULL DEFAULT '{}',
 preferences jsonb NOT NULL DEFAULT '{}',
 pan text
);
--> statement-breakpoint
ALTER TABLE permissions DROP CONSTRAINT tenant_keys;
--> statement-breakpoint
ALTER TABLE permissions ADD CONSTRAINT tenant_keys CHECK (key IN ('branches.create','branches.read','branches.update','employees.create','employees.read','employees.update','roles.manage','profile.read','profile.update','preferences.read','preferences.update'));
--> statement-breakpoint
INSERT INTO permissions(key)
SELECT k FROM (VALUES ('profile.read'),('profile.update'),('preferences.read'),('preferences.update')) AS added(k)
WHERE EXISTS(SELECT 1 FROM permissions) ON CONFLICT DO NOTHING;
