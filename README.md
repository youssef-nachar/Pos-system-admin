# Pos-system-admin
Admin panel. Reads `shopIndex` (admin only). A shop appears here when the app writes its record at sign-up.

Shops missing from the list (registered before the fix): run `backfill-shopindex.js` once (steps at the top of the file, use `--dry` first).

## Team users under each shop
Each shop row lists its team members (name, e-mail, job title, active/disabled). The shop owner's app mirrors a minimal copy
(no salary / phone / permissions) to `shopIndex/<shopId>/staff` whenever the team changes, so a shop appears with its users
after its owner opens the app once with the latest version. Deploy `database.rules.json` (main project) first.
