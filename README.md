# Pos-system-admin
Admin panel. Reads `shopIndex` (admin only). A shop appears here when the app writes its record at sign-up.

Shops missing from the list (registered before the fix): run `backfill-shopindex.js` once (steps at the top of the file, use `--dry` first).

## Team users under each shop
Each shop row lists its team members (name, e-mail, job title, active/disabled). The shop owner's app mirrors a minimal copy
(no salary / phone / permissions) to `shopIndex/<shopId>/staff` whenever the team changes, so a shop appears with its users
after its owner opens the app once with the latest version. Deploy `database.rules.json` (main project) first.

## Features (per shop)
Open **⚙ Features** on a shop. Eleven sections can be switched on/off; a switched-off section disappears for the owner and the whole team:
Home, Sale (POS), Sales / reports, Expenses, Products, Suppliers, Customers & debts, Team & roles, Customer orders, **Online store**, Analytics.
- **Presets** (Full / Standard / Starter) tick a starting set; edit it freely. They live in `PRESETS` at the top of `admin.js`.
- Switching **Online store** off also takes the public store offline at once (needs the updated `database.rules.json`, which lets the admin write `publicMenu/<shop>/settings/enabled`). Without the new rules the store goes offline the next time the owner opens the app.
- **Add-ons**: free-form keys (a-z 0-9 _) saved as `features/<key> = true`. The shop app only reacts to keys it checks with `addon("key")` in `app.js`; none is checked yet.
- Everything is stored in `shops/<id>/billing/features` (what the app reads) and mirrored to `shopIndex/<id>/features` (what this panel shows).

## Other admin tools
- **Bulk actions**: tick shops (or the header box for all shown) → apply a preset, or +1 / +3 / +12 months.
- **Activity log** (header): the last 300 admin actions from `adminLog`, filterable.
- **Expiring ≤ 7 days** and **Customised features** filters + stat tiles; feature chips under each shop; Copy shop ID (🆔); CSV now lists hidden sections and add-ons.
- **Live** indicator (top right) shows the realtime connection.

## Console errors: "violates the Content Security Policy" / status 400
- *Blocked script*: the page only allows scripts from itself and Google's script hosts. When one WebSocket attempt failed, Firebase remembered it and fell back to **long-polling**, which injects `<script>` tags from `*.firebaseio.com`; the browser blocked every one (the repeated errors). `admin.js` now clears that remembered failure and calls `forceWebSockets()`, so long-polling is never tried. If a script is ever blocked again, a yellow banner shows its exact address.
- If the **Live** indicator stays red, WebSockets to `*.firebaseio.com` are blocked by your network, VPN or an ad-blocker.
- *400*: the browser logs a 400 whenever the sign-in request is rejected (wrong e-mail or password). The sign-in form now shows the real reason (wrong password, network, too many attempts…).

## Deploy order
1. Publish the new `database.rules.json` (main project) in Firebase Console → Realtime Database → Rules.
2. Deploy the main app and this admin panel.
