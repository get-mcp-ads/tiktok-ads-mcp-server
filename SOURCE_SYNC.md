# Source synchronization

Reviewed on 2026-12-10 against getmcpads source revision `c1b22d03`. The previous review used revision `3e1c2c8`.

## Synchronized in 2.2.0

- Classic flow retirement (Smart+ migration): from 2027-01-01, classic creation of WEB_CONVERSIONS, PRODUCT_SALES, APP_PROMOTION and LEAD_GENERATION campaigns outside Search, and of ad groups and ads under them, is refused before any request (`src/platforms/tiktok/legacy-flow.ts`), in both the simple and the configuration write tools.
- Write tools: pixels (create, settings, events), the advertiser's own MP3 music, Smart Creative ads and their material status, customer file, rule and lookalike audiences, and explicit deletions of one campaign, ad group or ad. Every one keeps the local preview, `confirm: true`, the write flag and the advertiser checks.
- Read tools: `tiktok_search_locations`, `tiktok_get_ad_preview` (the preview link only), `tiktok_list_identities` and `tiktok_get_smart_creative_materials`.
- Write behaviour: TikTok's per-call caps, Smart+ `search_result_enabled` and MANUAL targeting mode, `identity_authorized_bc_id`, refusal of a classic ad without identity and of ACO, classic creation defaults (budget mode, promotion type, lowest-cost bid), video cover and pixel code resolution, batched readback of every returned ID, conclusive 4xxxx refusals, 40100 and 51021 as waits, 90-second uploads.
- Reads: concurrent report pages and delivery status lists with the rate limiter fixed for concurrent callers, pixel events read from pixel list rows, `secondary_status` campaign filter, `adIds` on `tiktok_get_ads`, countries by default in the locations catalog.

## Synchronized in 2.1.0

- `958ba80` (2026-10-21), dedicated rename tools: adds `tiktok_rename_advertiser`, which sends only `advertiser_name` to `advertiser/update/` and reads the advertiser back. TikTok accepts it only for ad accounts created in a Business Center, renamed by a Business Center admin.
- `dbe5170` (2026-10-20), bind read clients to the sandbox environment: reads now use the same environment as writes. In sandbox, every read must name the bound advertiser, OAuth and Business Center discovery are refused, account listing uses `advertiser/info/`, and no request falls back to production. The ported gateway test runs as `test/unit/tiktok-sandbox-read-routing.test.ts`.

## Adapted for the standalone server

- The gateway checks hosted account selection before a tool runs. Here the optional `TIKTOK_ADVERTISER_IDS` plays that role: when set, the read client and the write transport refuse any other advertiser before a request, and responses that list advertisers are filtered to it. It becomes required in 3.0.0; 2.x keeps 2.0 setups working.
- The gateway binds the sandbox through `TIKTOK_SANDBOX_ADVERTISER_ID`. Here sandbox mode takes the single ID in `TIKTOK_ADVERTISER_IDS`, or `TIKTOK_ADVERTISER_ID` when the list is unset.
- POST reads (`tool/targeting/search/`, the ad preview endpoints) are scoped by the advertiser in their body, against the same allowlist as GET reads.
- The gateway's rate-limit answers carry `_meta` for its Launcher. Here the same facts (`outcome: "rate_limited"`, `retryAt`, `retrySafe: true`) are in the result only.
- The configuration field `environment` became `tiktokEnvironment`, the name the write transport already read. Version 2.0.1 never passed the variable to either client, so every request went to production.

## Not synchronized

- Revision `c1b22d03`: the drawable ad render of `tiktok_get_ad_preview` and the shared creative format of report rows feed hosted cards and galleries. Entity status, budget and schedule attributes of report rows, and the parents' settings on ad and ad group rows, serve hosted exports and dashboards. Launcher, media plan, dashboard, alert and client memory changes are hosted-only. The gateway's schema-defaults wrapper is not needed: the MCP SDK applies schema defaults here.
- `989fb92` (2026-10-02) and `ed9445c` (2026-10-03) add parent IDs and running states to report rows for the hosted cockpit drill-down. They serve the hosted interface and are left out.

The public server remains self-contained. Hosted billing, quotas and plans, workspaces, stored account selection, token storage, creative galleries, the Launcher, alerts, Google Sheets exports, client memory, telemetry, MCP Apps UI, ad preview cards, the Launcher protocol metadata (`_meta`) and the discovery meta-tools (`get_capabilities`, `describe_tool`, `run_tool`) stay hosted-only. Existing standalone protections and public features newer than the hosted source are retained.

Validation uses synthetic data. No live advertising write is required by the test suite. The generated server-card.json is the source of truth for this revision's tool schemas.

Maintainer: the getmcpads team. Contact: hello@getmcpads.com.
