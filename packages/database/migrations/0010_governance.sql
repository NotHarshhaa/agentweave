CREATE TABLE "audit_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" jsonb NOT NULL,
	"action" text NOT NULL,
	"target" text,
	"organization_id" text,
	"project_id" text,
	"details" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "budgets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"project_id" text,
	"agent_id" text,
	"period" text NOT NULL,
	"limit" double precision NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_scope_key" UNIQUE NULLS NOT DISTINCT("organization_id","project_id","agent_id","period"),
	CONSTRAINT "budgets_period_check" CHECK ("budgets"."period" in ('day', 'month')),
	CONSTRAINT "budgets_agent_check" CHECK ("budgets"."agent_id" is null or "budgets"."project_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "model_calls" (
	"execution_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"project_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"provider" text NOT NULL,
	"model_id" text NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"cost" double precision,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "model_calls_execution_id_sequence_pk" PRIMARY KEY("execution_id","sequence")
);
--> statement-breakpoint
CREATE TABLE "model_prices" (
	"provider" text NOT NULL,
	"model_id" text NOT NULL,
	"input_per_million" double precision NOT NULL,
	"output_per_million" double precision NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_prices_provider_model_id_pk" PRIMARY KEY("provider","model_id")
);
--> statement-breakpoint
CREATE TABLE "organization_members" (
	"organization_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_members_organization_id_user_id_pk" PRIMARY KEY("organization_id","user_id"),
	CONSTRAINT "organization_members_role_check" CHECK ("organization_members"."role" in ('admin', 'member'))
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
-- What exists so far moves to a default project, where everybody can still use it.
INSERT INTO "organizations" ("id", "name") VALUES ('default', 'Default organization');
--> statement-breakpoint
INSERT INTO "projects" ("id", "organization_id", "name") VALUES ('default', 'default', 'Default project');
--> statement-breakpoint
INSERT INTO "organization_members" ("organization_id", "user_id", "role") SELECT 'default', "id", "role" FROM "users";
--> statement-breakpoint
ALTER TABLE "agent_versions" DROP CONSTRAINT "agent_versions_agent_version_key";
--> statement-breakpoint
ALTER TABLE "agent_versions" DROP CONSTRAINT "agent_versions_agent_id_agents_id_fk";
--> statement-breakpoint
ALTER TABLE "managed_agents" DROP CONSTRAINT "managed_agents_id_agents_id_fk";
--> statement-breakpoint
ALTER TABLE "memory_entries" DROP CONSTRAINT "memory_entries_memory_id_memories_id_fk";
--> statement-breakpoint
DROP INDEX "conversations_updated_idx";
--> statement-breakpoint
DROP INDEX "executions_created_idx";
--> statement-breakpoint
DROP INDEX "evaluation_runs_dataset_created_idx";
--> statement-breakpoint
DROP INDEX "memory_entries_memory_created_idx";
--> statement-breakpoint
DROP INDEX "memory_passages_memory_idx";
--> statement-breakpoint
DROP INDEX "workflow_runs_workflow_created_idx";
--> statement-breakpoint
ALTER TABLE "agents" DROP CONSTRAINT "agents_pkey";
--> statement-breakpoint
ALTER TABLE "datasets" DROP CONSTRAINT "datasets_pkey";
--> statement-breakpoint
ALTER TABLE "managed_agents" DROP CONSTRAINT "managed_agents_pkey";
--> statement-breakpoint
ALTER TABLE "memories" DROP CONSTRAINT "memories_pkey";
--> statement-breakpoint
ALTER TABLE "workflows" DROP CONSTRAINT "workflows_pkey";
--> statement-breakpoint
ALTER TABLE "agent_versions" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "agent_versions" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversations" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "datasets" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "datasets" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "evaluation_runs" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "executions" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "executions" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "managed_agents" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "managed_agents" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "memories" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "memories" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "memory_entries" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "memory_entries" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "memory_passages" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "memory_passages" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "workflow_runs" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "project_id" text DEFAULT 'default' NOT NULL;
--> statement-breakpoint
ALTER TABLE "workflows" ALTER COLUMN "project_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_project_id_id_pk" PRIMARY KEY("project_id","id");
--> statement-breakpoint
ALTER TABLE "datasets" ADD CONSTRAINT "datasets_project_id_id_pk" PRIMARY KEY("project_id","id");
--> statement-breakpoint
ALTER TABLE "managed_agents" ADD CONSTRAINT "managed_agents_project_id_id_pk" PRIMARY KEY("project_id","id");
--> statement-breakpoint
ALTER TABLE "memories" ADD CONSTRAINT "memories_project_id_id_pk" PRIMARY KEY("project_id","id");
--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_project_id_id_pk" PRIMARY KEY("project_id","id");
--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "project_id" text;
--> statement-breakpoint
ALTER TABLE "executions" ADD COLUMN "trace_exported_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "organization_id" text;
--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "organization_role" text;
--> statement-breakpoint
-- Admins' keys keep their access to everything. The others keep theirs to what there was.
UPDATE "api_keys" SET "project_id" = 'default' WHERE "role" = 'member';
--> statement-breakpoint
UPDATE "invites" SET "organization_id" = 'default', "organization_role" = "role" WHERE "user_id" IS NULL;
--> statement-breakpoint
-- What earlier runs used is known from their history.
INSERT INTO "model_calls" ("execution_id", "sequence", "project_id", "agent_id", "provider", "model_id", "input_tokens", "output_tokens", "at")
SELECT e."id", v."sequence", 'default', a."agent_id",
	a."definition" -> 'model' ->> 'provider', a."definition" -> 'model' ->> 'modelId',
	round((v."data" -> 'usage' ->> 'inputTokens')::numeric), round((v."data" -> 'usage' ->> 'outputTokens')::numeric), v."timestamp"
FROM "execution_events" v
JOIN "executions" e ON e."id" = v."execution_id"
JOIN "agent_versions" a ON a."id" = e."agent_version_id"
WHERE v."type" = 'agent.step.completed';
--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_calls" ADD CONSTRAINT "model_calls_execution_id_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."executions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "audit_events_organization_idx" ON "audit_events" USING btree ("organization_id","id");
--> statement-breakpoint
CREATE INDEX "model_calls_project_at_idx" ON "model_calls" USING btree ("project_id","at");
--> statement-breakpoint
CREATE INDEX "organization_members_user_idx" ON "organization_members" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "projects_organization_idx" ON "projects" USING btree ("organization_id");
--> statement-breakpoint
ALTER TABLE "agent_versions" ADD CONSTRAINT "agent_versions_agent_fk" FOREIGN KEY ("project_id","agent_id") REFERENCES "public"."agents"("project_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "datasets" ADD CONSTRAINT "datasets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "managed_agents" ADD CONSTRAINT "managed_agents_agent_fk" FOREIGN KEY ("project_id","id") REFERENCES "public"."agents"("project_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "memories" ADD CONSTRAINT "memories_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "memory_entries" ADD CONSTRAINT "memory_entries_memory_fk" FOREIGN KEY ("project_id","memory_id") REFERENCES "public"."memories"("project_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "conversations_project_updated_idx" ON "conversations" USING btree ("project_id","updated_at");
--> statement-breakpoint
CREATE INDEX "executions_project_created_idx" ON "executions" USING btree ("project_id","created_at");
--> statement-breakpoint
CREATE INDEX "executions_trace_pending_idx" ON "executions" USING btree ("completed_at") WHERE "executions"."trace_exported_at" is null;
--> statement-breakpoint
CREATE INDEX "evaluation_runs_dataset_created_idx" ON "evaluation_runs" USING btree ("project_id","dataset_id","created_at");
--> statement-breakpoint
CREATE INDEX "memory_entries_memory_created_idx" ON "memory_entries" USING btree ("project_id","memory_id","created_at");
--> statement-breakpoint
CREATE INDEX "memory_passages_memory_idx" ON "memory_passages" USING btree ("project_id","memory_id");
--> statement-breakpoint
CREATE INDEX "workflow_runs_workflow_created_idx" ON "workflow_runs" USING btree ("project_id","workflow_id","created_at");
--> statement-breakpoint
ALTER TABLE "agent_versions" ADD CONSTRAINT "agent_versions_agent_version_key" UNIQUE("project_id","agent_id","version");
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_project_check" CHECK (("api_keys"."role" = 'admin') = ("api_keys"."project_id" is null));
