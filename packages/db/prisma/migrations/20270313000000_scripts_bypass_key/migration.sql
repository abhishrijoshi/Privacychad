-- Saved scripts were open to any database session that set app.rls_bypass by hand. Ask for the
-- bypass key too, as every other table does (see 20261114120000_rls_bypass_key).
DROP POLICY "bot_scripts_system" ON "bot_scripts";
CREATE POLICY "bot_scripts_system" ON "bot_scripts" USING ((SELECT app_rls_bypass()));

-- Trigger functions with owner rights need no caller besides their triggers.
REVOKE EXECUTE ON FUNCTION clear_bot_server_access_on_join() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION clear_bot_server_access_on_invite() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION clear_bot_server_access_on_share() FROM PUBLIC;
