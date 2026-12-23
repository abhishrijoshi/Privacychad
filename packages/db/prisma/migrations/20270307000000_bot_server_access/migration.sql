-- Nullable, or with a constant default, so Postgres changes only the catalog and the previous release
-- keeps working. Tasks from before stay false: nothing recorded who changed them.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "bots" ADD COLUMN "serverAccessAt" TIMESTAMP(3), ADD COLUMN "serverApprovedAt" TIMESTAMP(3);
ALTER TABLE "tickets" ADD COLUMN "ownerOnly" BOOLEAN NOT NULL DEFAULT false;

-- An agent keeps its use of the server only while nobody but its owner can reach it. Clearing it as
-- someone gains reach, rather than looking when it runs, means it does not come back by itself after
-- they leave with their words still in its instructions and chat. Definer rights, since the person
-- added may not see the bots; the same pattern as clear_routine_computer_on_device_change.
CREATE FUNCTION clear_bot_server_access_on_join() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $clear$
BEGIN
  UPDATE bots SET "serverAccessAt" = NULL, "serverApprovedAt" = NULL
  WHERE "spaceId" = NEW."spaceId" AND "userId" <> NEW."userId" AND "serverAccessAt" IS NOT NULL
    AND ("access" <> 'selected' OR NEW."role" <> 'member');
  RETURN NULL;
END;
$clear$;
CREATE TRIGGER space_members_clear_bot_server_access AFTER INSERT OR UPDATE OF "role" ON space_members
FOR EACH ROW EXECUTE FUNCTION clear_bot_server_access_on_join();

CREATE FUNCTION clear_bot_server_access_on_invite() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $clear$
BEGIN
  UPDATE bots SET "serverAccessAt" = NULL, "serverApprovedAt" = NULL
  WHERE id = NEW."botId" AND "userId" <> NEW."userId" AND "serverAccessAt" IS NOT NULL;
  RETURN NULL;
END;
$clear$;
CREATE TRIGGER bot_members_clear_bot_server_access AFTER INSERT ON bot_members
FOR EACH ROW EXECUTE FUNCTION clear_bot_server_access_on_invite();

CREATE FUNCTION clear_bot_server_access_on_share() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $clear$
BEGIN
  IF NEW."userId" <> OLD."userId" OR EXISTS (
    SELECT 1 FROM space_members WHERE "spaceId" = NEW."spaceId" AND "userId" <> NEW."userId"
  ) THEN
    NEW."serverAccessAt" := NULL;
    NEW."serverApprovedAt" := NULL;
  END IF;
  RETURN NEW;
END;
$clear$;
CREATE TRIGGER bots_clear_server_access_on_share BEFORE UPDATE OF "access", "userId" ON bots
FOR EACH ROW WHEN (
  OLD."serverAccessAt" IS NOT NULL AND (
    NEW."userId" IS DISTINCT FROM OLD."userId"
    OR (NEW."access" IS DISTINCT FROM OLD."access" AND NEW."access" <> 'selected')
  )
)
EXECUTE FUNCTION clear_bot_server_access_on_share();
