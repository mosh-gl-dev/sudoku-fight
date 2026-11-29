-- Permanent rooms, phase B (stage 20; docs/05-ROOMS-SPEC.md §9.4, §13.3, §16.5, §18.2; src/roomsPermanent): the public
-- rooms. opponent_history.room_played_at (the last room game of a pair, both invited [R47]: "שיחקתם יחד"); user_sanctions
-- (the public-rooms block, an admin's or the automatic one of [R52]; voice in C1); room_list_strikes (an owner took out a
-- guest who came from the list: the count of [R52]); server_samples (the server's counts every 5 minutes, for 18.2 and the
-- R49 yardstick). New tables and a nullable column only, no backfill: nothing existing changes, and the server of stage
-- 18 still runs on it. (rooms.visibility, gate, settled_only and language exist since 0013.)
CREATE TABLE "room_list_strikes" (
	"user_id" text NOT NULL,
	"owner_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "room_list_strikes_user_id_owner_id_pk" PRIMARY KEY("user_id","owner_id")
);
--> statement-breakpoint
CREATE TABLE "server_samples" (
	"at" timestamp with time zone PRIMARY KEY NOT NULL,
	"connections" integer NOT NULL,
	"room_members" integer NOT NULL,
	"public_rooms" integer NOT NULL,
	"private_sessions_2plus" integer NOT NULL,
	"queue" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_sanctions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"level" text,
	"until" timestamp with time zone,
	"auto" boolean DEFAULT false NOT NULL,
	"by" text,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lifted_at" timestamp with time zone,
	CONSTRAINT "user_sanctions_kind_check" CHECK ("user_sanctions"."kind" in ('voice', 'publicRooms'))
);
--> statement-breakpoint
ALTER TABLE "opponent_history" ADD COLUMN "room_played_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "room_list_strikes" ADD CONSTRAINT "room_list_strikes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_list_strikes" ADD CONSTRAINT "room_list_strikes_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sanctions" ADD CONSTRAINT "user_sanctions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_list_strikes_owner_idx" ON "room_list_strikes" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "user_sanctions_open_idx" ON "user_sanctions" USING btree ("user_id","kind") WHERE "user_sanctions"."lifted_at" is null;