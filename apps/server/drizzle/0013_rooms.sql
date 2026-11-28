-- Permanent rooms, phase A1 (docs/05-ROOMS-SPEC.md v0.4 §16.5; src/roomsPermanent): rooms (one per account, made
-- on its owner's first entry; the columns of phases A2, B and C1 come now with their defaults), room_bans (kick
-- and ban), room_visits ("חדרים שהייתי בהם"), room_codes_retired, room_sessions (no names), and games.room_id
-- (SET NULL when the room goes; a partial index) and games.room_public. New tables and nullable columns only, no
-- backfill: nothing existing changes, and the previous server version still runs on it.
CREATE TABLE "room_bans" (
	"room_id" text NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"until" timestamp with time zone,
	"via" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_bans_room_id_user_id_pk" PRIMARY KEY("room_id","user_id"),
	CONSTRAINT "room_bans_kind_check" CHECK ("room_bans"."kind" in ('kick', 'ban')),
	CONSTRAINT "room_bans_via_check" CHECK ("room_bans"."via" in ('code', 'list')),
	CONSTRAINT "room_bans_until_check" CHECK (("room_bans"."kind" = 'kick') = ("room_bans"."until" is not null))
);
--> statement-breakpoint
CREATE TABLE "room_codes_retired" (
	"code" text PRIMARY KEY NOT NULL,
	"retired_at" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	CONSTRAINT "room_codes_retired_reason_check" CHECK ("room_codes_retired"."reason" in ('rotated', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "room_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"close_reason" text,
	"was_public" boolean DEFAULT false NOT NULL,
	"peak_members" integer DEFAULT 1 NOT NULL,
	"games" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "room_visits" (
	"user_id" text NOT NULL,
	"room_id" text NOT NULL,
	"via" text NOT NULL,
	"last_visit_at" timestamp with time zone NOT NULL,
	CONSTRAINT "room_visits_user_id_room_id_pk" PRIMARY KEY("user_id","room_id"),
	CONSTRAINT "room_visits_via_check" CHECK ("room_visits"."via" in ('code', 'list'))
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"code" text NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"game_type" text DEFAULT 'normal' NOT NULL,
	"gate" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"settled_only" boolean DEFAULT false NOT NULL,
	"tagline" text,
	"language" text,
	"voice_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_opened_at" timestamp with time zone,
	CONSTRAINT "rooms_owner_id_unique" UNIQUE("owner_id"),
	CONSTRAINT "rooms_code_unique" UNIQUE("code"),
	CONSTRAINT "rooms_code_check" CHECK ("rooms"."code" ~ '^[23456789CDFGHJKMNPQRTVWX]{6}$'),
	CONSTRAINT "rooms_visibility_check" CHECK ("rooms"."visibility" in ('private', 'public')),
	CONSTRAINT "rooms_game_type_check" CHECK ("rooms"."game_type" in ('fast', 'normal', 'hard'))
);
--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "room_id" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "room_public" boolean;--> statement-breakpoint
ALTER TABLE "room_bans" ADD CONSTRAINT "room_bans_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_bans" ADD CONSTRAINT "room_bans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_sessions" ADD CONSTRAINT "room_sessions_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_visits" ADD CONSTRAINT "room_visits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_visits" ADD CONSTRAINT "room_visits_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_bans_user_idx" ON "room_bans" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "room_sessions_room_opened_idx" ON "room_sessions" USING btree ("room_id","opened_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "room_visits_user_last_idx" ON "room_visits" USING btree ("user_id","last_visit_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "room_visits_room_via_idx" ON "room_visits" USING btree ("room_id","via");--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "games_room_idx" ON "games" USING btree ("room_id") WHERE "games"."room_id" is not null;