CREATE TABLE "managed_agents" (
	"id" text PRIMARY KEY NOT NULL,
	"draft" jsonb NOT NULL,
	"published_version" integer,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "managed_agents" ADD CONSTRAINT "managed_agents_id_agents_id_fk" FOREIGN KEY ("id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;