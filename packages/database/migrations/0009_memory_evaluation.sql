-- For searches by meaning. The image in docker-compose.yml includes it.
CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE "conversation_turns" (
	"conversation_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"execution_id" uuid NOT NULL,
	CONSTRAINT "conversation_turns_conversation_id_position_pk" PRIMARY KEY("conversation_id","position"),
	CONSTRAINT "conversation_turns_execution_key" UNIQUE("execution_id")
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"agent_id" text NOT NULL,
	"title" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "datasets" (
	"id" text PRIMARY KEY NOT NULL,
	"definition" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evaluation_executions" (
	"run_id" uuid NOT NULL,
	"case_id" text NOT NULL,
	"check" integer NOT NULL,
	"execution_id" uuid NOT NULL,
	CONSTRAINT "evaluation_executions_run_id_case_id_check_pk" PRIMARY KEY("run_id","case_id","check"),
	CONSTRAINT "evaluation_executions_execution_key" UNIQUE("execution_id")
);
--> statement-breakpoint
CREATE TABLE "evaluation_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"dataset_id" text NOT NULL,
	"dataset" jsonb NOT NULL,
	"agent_id" text NOT NULL,
	"agent" jsonb NOT NULL,
	"agent_version" integer,
	"draft" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"counts" jsonb NOT NULL,
	"started_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "evaluation_runs_status_check" CHECK ("evaluation_runs"."status" in ('running', 'completed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "memories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"embedding" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"memory_id" text NOT NULL,
	"title" text NOT NULL,
	"text" text NOT NULL,
	"created_by" text NOT NULL,
	"execution_id" uuid,
	"save_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_entries_save_key_key" UNIQUE("save_key")
);
--> statement-breakpoint
CREATE TABLE "memory_passages" (
	"entry_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"memory_id" text NOT NULL,
	"text" text NOT NULL,
	"embedding" vector NOT NULL,
	CONSTRAINT "memory_passages_entry_id_position_pk" PRIMARY KEY("entry_id","position")
);
--> statement-breakpoint
ALTER TABLE "executions" ADD COLUMN "unattended" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_turns" ADD CONSTRAINT "conversation_turns_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_turns" ADD CONSTRAINT "conversation_turns_execution_id_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."executions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_executions" ADD CONSTRAINT "evaluation_executions_run_id_evaluation_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."evaluation_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_executions" ADD CONSTRAINT "evaluation_executions_execution_id_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."executions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_entries" ADD CONSTRAINT "memory_entries_memory_id_memories_id_fk" FOREIGN KEY ("memory_id") REFERENCES "public"."memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_passages" ADD CONSTRAINT "memory_passages_entry_id_memory_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."memory_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversations_updated_idx" ON "conversations" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "evaluation_runs_dataset_created_idx" ON "evaluation_runs" USING btree ("dataset_id","created_at");--> statement-breakpoint
CREATE INDEX "evaluation_runs_status_created_idx" ON "evaluation_runs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "memory_entries_memory_created_idx" ON "memory_entries" USING btree ("memory_id","created_at");--> statement-breakpoint
CREATE INDEX "memory_passages_memory_idx" ON "memory_passages" USING btree ("memory_id");