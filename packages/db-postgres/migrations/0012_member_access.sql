
CREATE TABLE member_access (
 company_id uuid NOT NULL,
 membership_id uuid NOT NULL,
 template_id uuid,
 allowed text[] NOT NULL,
 denied text[] NOT NULL,
 devices uuid[] NOT NULL,
 PRIMARY KEY(company_id,membership_id),
 FOREIGN KEY(company_id,membership_id) REFERENCES company_memberships(company_id,id),
 FOREIGN KEY(company_id,template_id) REFERENCES roles(company_id,id)
);
--> statement-breakpoint
CREATE INDEX member_template ON member_access(company_id,template_id);
