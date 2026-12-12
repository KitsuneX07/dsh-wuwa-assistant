# Development data

Use the ordinary build and the temporary profile from [the launch guide](SKILL.md). No special build, request interception or model is required.

## Export from an authorized session

In the signed-in profile, select the desired role. Open the roster and update missing details if authorized. In Settings → wuwa助手 → Developer, enable Developer mode, leave the source on KuroBBS and choose Export data. Save the JSON outside Git, for example `slop/wuwa-dev-data/default.json`. The export includes saved rosters for bound roles and available daily data for the current role. Missing cached details stay missing. Older snapshots may lack images. The file omits account credentials and substitutes role identifiers. Treat the remaining gameplay data as private.

## Import into a temporary profile

1. Choose the file in this order. Resolve automatic candidates under `slop/wuwa-dev-data/` in the current checkout, even when the server runs from a temporary directory. Include Git-ignored files in the lookup.
   - Use the file the user explicitly requested. If unavailable, report that instead of silently substituting another export.
   - Otherwise prefer `default.json`.
   - Otherwise choose the newest `wuwa-dev-*.json` by modification time. Break ties by descending filename.
   - If none exists, explain how to [export from an authorized session](#export-from-an-authorized-session). Continue checks that require no game data.

   Use filenames and file metadata for selection. Pass the absolute path directly to the isolated local browser's file input. Read JSON contents only when the task requires data analysis. Keep exports private and Git-ignored. Never stage them, copy them to another checkout, or include their contents in chat, logs or shared artifacts.
2. Enable Developer mode and choose Import data. Verify the source changed to local and compare the counts, file version and selected role. A failed import preserves the previous data. The current format is `dsh-wuwa-assistant-dev-data` v1. Older full `wuwa_characters` detail exports with a `characters` array are accepted. Summary rows are insufficient.
3. Exercise the relevant operation. Refresh and update read the imported source. Single and full updates change the working snapshot. Compare the Web result and `wuwa_characters` in the WW preset when available. Local disconnect preserves the file. Reconnect in settings. Switching back to KuroBBS or disabling developer mode retains the import and restores the prior real session.
4. For an alternate fixture, edit a copy and import it again. Clearing data removes both local source and working snapshot. Do this only inside the owned temporary profile. Authentication, remote synchronization and upstream mapping require a separately authorized live test.
