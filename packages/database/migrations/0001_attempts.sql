ALTER TABLE "executions" ADD COLUMN "current_step" jsonb;--> statement-breakpoint
ALTER TABLE "tool_invocations" ADD COLUMN "attempts" integer DEFAULT 1 NOT NULL;