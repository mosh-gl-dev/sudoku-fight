-- Permanent rooms, phase A2 (docs/05-ROOMS-SPEC.md §3.2, §3.4, §16.5; src/roomsPermanent): "החלף קוד" and "סגנון
-- החדר". room_codes_retired.room_id (the room a rotated code left; SET NULL when the room goes, the code stays
-- retired) with a partial index for the rotation cap's count; rooms.code_set_at (the last rotation; null: the first
-- code); a CHECK on rooms.tagline (ROOM_TAGLINES; the column exists since 0013, always null until now). Nullable
-- columns and a check every existing row passes: nothing existing changes.
ALTER TABLE "room_codes_retired" ADD COLUMN "room_id" text;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "code_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "room_codes_retired" ADD CONSTRAINT "room_codes_retired_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_codes_retired_room_idx" ON "room_codes_retired" USING btree ("room_id","retired_at" DESC NULLS LAST) WHERE "room_codes_retired"."room_id" is not null;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_tagline_check" CHECK ("rooms"."tagline" is null or "rooms"."tagline" in ('everyoneWelcome', 'serious', 'forFun', 'beginners', 'fastOnly', 'quiet'));