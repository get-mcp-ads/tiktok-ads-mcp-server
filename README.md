<div align="center">

# TikTok Ads MCP server

### Make sense of your TikTok advertising.

Explore campaign performance, inspect native assets and prepare changes from your MCP client.

[![Release](https://img.shields.io/github/v/release/get-mcp-ads/tiktok-ads-mcp-server?color=2448e5)](https://github.com/get-mcp-ads/tiktok-ads-mcp-server/releases/latest)
[![CI](https://github.com/get-mcp-ads/tiktok-ads-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/get-mcp-ads/tiktok-ads-mcp-server/actions/workflows/ci.yml)
[![Smithery](https://smithery.ai/badge/getmcpads/getmcpads-tiktok-ads)](https://smithery.ai/servers/getmcpads/getmcpads-tiktok-ads)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-22.23.4%2B%20%7C%2024.22.1%2B%20%7C%2026.12.1%2B-brightgreen.svg)](package.json)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-get-mcp-ads-tiktok-ads-mcp-server-027eb920/badge.svg)](https://www.tensorblock.co/mcp/servers/github-get-mcp-ads-tiktok-ads-mcp-server-027eb920)

[Watch the film](https://www.getmcpads.com/home/film/get-mcp-ads-brand-film-1080p.mp4) · [What's new](#whats-new) · [Install](#install-this-release) · [Tool reference](#tools) · [Try hosted getmcpads](https://www.getmcpads.com/tools/tiktok-ads?utm_source=github&utm_medium=readme&utm_campaign=tiktok-ads)

[![Watch the getmcpads film: every ad account in one conversation with your AI assistant](https://www.getmcpads.com/home/film/brand-film-poster-promise.webp)](https://www.getmcpads.com/home/film/get-mcp-ads-brand-film-1080p.mp4)

**[Play the 45-second film](https://www.getmcpads.com/home/film/get-mcp-ads-brand-film-1080p.mp4)**

</div>

The film shows hosted getmcpads with sample data. Its MCP Apps, from creative galleries and alerts to Google Sheets exports and bulk launches, belong to the hosted product. This repository provides the standalone native API tools.

**39 read tools** · **43 write tools**, disabled by default.

Run locally with your own platform credentials and a client that supports stdio MCP, such as Claude Desktop, Claude Code or Cursor. Your requests go directly to the platform. For managed connections, including supported ChatGPT setups, use the hosted option.

## What's new

<!-- release-history:start -->
**[v2.2.0: Smart+ migration, audiences, pixels and faster reports](https://github.com/get-mcp-ads/tiktok-ads-mcp-server/releases/tag/v2.2.0) · December 10, 2026**

- Refuse, from 2027-01-01, classic creation of WEB_CONVERSIONS, PRODUCT_SALES, APP_PROMOTION and LEAD_GENERATION campaigns outside Search, and of ad groups and ads under them, before any request. TikTok ends that flow on that date; the message points to the upgraded Smart+ tools. Nothing is refused before then.
- Add `tiktok_search_locations`, which finds location, postal and zip code targeting tags by name or code. `tiktok_get_targeting_catalog` now returns countries for `locations` unless `parameters.level_range` is set.
- Add `tiktok_get_ad_preview`, a 30-day shareable TikTok feed preview link for an existing regular or upgraded Smart+ ad. The ad is not changed.
- Add `tiktok_list_identities` and `tiktok_get_smart_creative_materials` (read-only).
- Add write tools, preview first like every other write: `tiktok_create_pixel`, `tiktok_update_pixel_settings`, `tiktok_create_pixel_event`, `tiktok_upload_music`, `tiktok_create_smart_creative_ads`, `tiktok_update_smart_creative_material_status`, `tiktok_upload_audience_file`, `tiktok_create_audience_from_file`, `tiktok_create_rule_audience`, `tiktok_create_lookalike_audience`, `tiktok_delete_campaign`, `tiktok_delete_adgroup` and `tiktok_delete_ad`.
- Customer files take plain emails and phones and hash them with SHA-256 before the upload; raw values are never sent, returned or logged.
- Accept `search_result_enabled` on Smart+ ad groups and `identity_authorized_bc_id` on ad creatives. Send `targeting_optimization_mode: MANUAL` on a Smart+ ad group whose targeting uses criteria that AUTOMATIC ignores, when no mode is given.
- Refuse before any request: more than 20 creatives in one `tiktok_create_ads` call, more than 50 creatives or 5 ad texts in one Smart+ ad, a classic ad without identity, and `creative_material_mode: DYNAMIC`, which TikTok no longer supports.
- Fill the defaults TikTok requires on classic creation: `budget_mode` on campaigns, `promotion_type: WEBSITE` and lowest-cost bidding on website ad groups without them. A classic video ad without a cover gets its video's own cover, and a pixel given by its code is read as its `pixel_id`.
- Read back every ID a write returns, 100 per request, and leave the write unconfirmed when one is missing, when TikTok returns fewer ads than creatives, or when a boolean setting did not change.
- Report a write TikTok refuses with a 4xxxx code as `applied: false, outcome: "rejected"`. Report the rate limit (40100) and a busy entity (51021) as `outcome: "rate_limited"` with `retryAt` and `retrySafe: true`. Server errors stay uncertain.
- Give uploads 90 seconds instead of 30, and read a new custom identity again briefly before leaving it unconfirmed.
- Read report pages and the three delivery status lists concurrently, at most four report requests at once, keeping page order and the first error in order. The rate limiter now spaces concurrent callers correctly.
- Read pixel events from the pixel list rows TikTok returns, with at most 20 pixels per page. `tiktok_get_campaigns` filters by `secondary_status`, and `tiktok_get_ads` accepts `adIds`.
- Update the lockfile to `hono` 4.13.24, `@hono/node-server` 2.1.11 and `cross-spawn` 7.1.2, which fix the advisories GHSA-ghv9-86vm-4v8m, GHSA-jpvv-r467-5p4w and GHSA-4m76-xfj5-7975 among others. `npm audit --omit=dev` reports no vulnerability again.

**Earlier releases**

| Version | Date | Highlights |
| --- | --- | --- |
| 2.1.2 | November 8, 2026 | Maintainer metadata update |
| 2.1.1 | October 26, 2026 | Zod 4 security update |
| 2.1.0 | October 23, 2026 | Advertiser scoping and account rename |
| 2.0.1 | September 23, 2026 | Public repository restored |
| 2.0.0 | September 20, 2026 | Gateway sync and security fixes |
| 1.1.0 | September 13, 2026 | Platform capability sync and quality contracts |
| 1.0.2 | August 30, 2026 | Announce the package version over MCP. |
| 1.0.1 | August 30, 2026 | Add `server.json` and `mcpName` for the official MCP Registry, under `com.getmcpads/tiktok-ads`. |
| 1.0.0 | August 29, 2026 | First open-source release |

[Full changelog](CHANGELOG.md) · [All releases](https://github.com/get-mcp-ads/tiktok-ads-mcp-server/releases)
<!-- release-history:end -->

Source synchronization: [SOURCE_SYNC.md](SOURCE_SYNC.md).

### Upgrade notes

Requires **Node.js 22.23.4, 24.22.1, 26.12.1 or a newer release**. These carry the October 2026 security fixes, and the server prints a warning on stderr when it runs on an older one. CI covers Node 22, 24 and 26.

**No breaking change.** A 2.0 configuration keeps working. What to know:

- From 2027-01-01, `tiktok_create_campaign`, `tiktok_create_campaign_advanced`, and classic ad group and ad creation refuse WEB_CONVERSIONS, PRODUCT_SALES, APP_PROMOTION and LEAD_GENERATION outside Search before any request, because TikTok ends the classic flow for them. Use the Smart+ tools instead. Nothing changes before that date.
- A write that TikTok refuses with a 4xxxx code after the request was sent now reports `applied: false` and `outcome: "rejected"`, instead of `outcome: "not_applied"`. A rate limit (40100) or a busy entity (51021) reports `outcome: "rate_limited"` with `retryAt` and `retrySafe: true`.

- `TIKTOK_ADVERTISER_IDS` is optional. Without it, every advertiser the token reaches stays accessible, and the server prints one line on stderr recommending it. Set it to the advertisers this server may use.
- `TIKTOK_ENABLE_WRITES` still reads `1`, `yes` and `on` as `true`, and prints one deprecation line on stderr. Use `TIKTOK_ENABLE_WRITES=true`.
- Version 2.0.1 ignored `TIKTOK_ENVIRONMENT=sandbox` and sent every request to production. Version 2.1.0 sends them to `sandbox-ads.tiktok.com`, bound to one advertiser: the single ID in `TIKTOK_ADVERTISER_IDS`, or `TIKTOK_ADVERTISER_ID`. Without either, sandbox calls are refused.

**Announced for 3.0.0:** `TIKTOK_ADVERTISER_IDS` becomes required, and only the exact value `true` enables writes.

Read the current tool schemas before reusing saved arguments. Writes remain optional and require explicit confirmation. Hosted creative integrations and MCP Apps UI are outside this release.

## Install this release

This is a GitHub source release. npm and MCP Registry versions are published separately. The commands below select this exact version; unpinned `npx` examples later in this document select the version currently available on npm.

```bash
git clone --branch v2.2.0 --depth 1 https://github.com/get-mcp-ads/tiktok-ads-mcp-server.git
cd tiktok-ads-mcp-server
npm ci
npm run build
```

Configure your MCP client to run `node` with the absolute path to `dist/cli.js` and the platform credentials documented below.

> **Prefer a managed connection?** [Use TikTok Ads with hosted getmcpads](https://www.getmcpads.com/tools/tiktok-ads?utm_source=github&utm_medium=readme&utm_campaign=tiktok-ads). Connect your account, select the data your assistant may access and use the hosted MCP connection. See the site for current features and plans.

## What you get

| | |
|---|---|
| **39 read tools** | Campaigns, ad groups, ads, creatives, audiences, pixels, events, Spark Ads, catalogs, delivery diagnostics |
| **43 write tools** | Off by default. Creation and configuration of campaigns, ad groups, ads and Smart+ entities, Smart Creative ads, status, budgets, renames, media and music uploads, pixels, audiences and deletions. Each one **previews before it applies** |
| **277 metrics** | Including derived ones computed client-side |
| **16 dimensions** | With a compatibility matrix that catches invalid combinations before they hit the API |
| **5 resources** | Live catalogues the model can read: metrics, dimensions, compatibility rules, 12 workflow recipes |
| **Keyword research** | `tiktok_search_keywords` and `tiktok_get_search_ads_maturity`, for TikTok Search Ads |
| **Forward-compatible reads** | `tiktok_get_read_endpoint`, `tiktok_get_entities_raw`, `tiktok_get_report_raw` reach endpoints this server doesn't model yet |

### The query planner

TikTok rejects many metric and dimension combinations, and its error messages rarely say why.
This server encodes the compatibility matrix, so it **splits an impossible request into
several valid API calls and merges the results** instead of failing.

`tiktok_validate_query` lets the model check a combination before spending a call on it.

### One trap this server handles for you

**TikTok answers HTTP 200 even when the call failed.** The applicative `code` field is what
decides. A client that trusts the HTTP status reports imaginary successes back to the model,
which then reasons on data that was never returned. Every call here checks `code` first.

---

## Getting a token

TikTok needs **two** values, not one: an access token and the App ID it belongs to.

1. Create a developer app on the [TikTok for Business developer portal](https://business-api.tiktok.com/portal).
2. Note the **App ID** and App Secret from the app's page.
3. Authorize the advertiser accounts you want to reach. TikTok grants access per advertiser,
   so an account you skip here stays invisible to the server no matter what the token allows.
4. Complete the OAuth authorization flow to exchange the returned `auth_code` for an
   **access token**. TikTok's long-lived tokens do not expire on a fixed schedule, but they
   are revoked when the authorization is withdrawn.
5. Put the token in `TIKTOK_ACCESS_TOKEN` and the App ID in `TIKTOK_APP_ID`.

📖 [TikTok API for Business documentation](https://business-api.tiktok.com/portal/docs)

Run **`tiktok_health_check`** as your first call. It verifies the credentials, lists the
advertiser accounts you can actually reach, and reports what is missing, without printing
your token.

### Which permissions?

| Scope group | When you need it |
|---|---|
| Reporting and read scopes | **Always.** Campaigns, ad groups, ads, insights |
| Campaign management scopes | Only if you set `TIKTOK_ENABLE_WRITES=true` |
| Catalog and Business Center scopes | Optional, for `tiktok_get_shop_catalog_diagnostics` |

---

## Setup

### Claude Desktop

`~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)
or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "tiktok-ads": {
      "command": "npx",
      "args": ["-y", "@getmcpads/tiktok-ads-mcp-server"],
      "env": {
        "TIKTOK_ACCESS_TOKEN": "your-token-here",
        "TIKTOK_APP_ID": "your-app-id-here",
        "TIKTOK_ADVERTISER_IDS": "your-advertiser-id"
      }
    }
  }
}
```

Restart Claude Desktop. Ask it: *"list my TikTok advertiser accounts"*.

### Claude Code

```bash
claude mcp add tiktok-ads --env TIKTOK_ACCESS_TOKEN=your-token --env TIKTOK_APP_ID=your-app-id --env TIKTOK_ADVERTISER_IDS=your-advertiser-id -- npx -y @getmcpads/tiktok-ads-mcp-server
```

### Cursor

`.cursor/mcp.json` in your project, same shape as the Claude Desktop config above.

### From source

```bash
git clone https://github.com/get-mcp-ads/tiktok-ads-mcp-server.git
cd tiktok-ads-mcp-server
npm install && npm run build
cp .env.example .env   # then fill in your credentials
npm start
```

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `TIKTOK_ACCESS_TOKEN` | none | **Required.** Your access token |
| `TIKTOK_APP_ID` | none | **Required.** The App ID the token belongs to |
| `TIKTOK_ADVERTISER_IDS` | none | **Recommended, required from 3.0.0.** Comma-separated advertiser IDs this server may access. When set, other advertisers are refused before any request, and discovery lists only these. When unset, every advertiser the token reaches is accessible |
| `TIKTOK_APP_SECRET` | none | Optional, for endpoints needing app authentication |
| `TIKTOK_ADVERTISER_ID` | none | Optional default, saves passing it on every call. When `TIKTOK_ADVERTISER_IDS` is set, it must be one of them |
| `TIKTOK_BC_ID` | none | Optional Business Center ID. `TIKTOK_BUSINESS_CENTER_ID` is read when it is unset |
| `TIKTOK_ENABLE_WRITES` | `false` | `true` registers the 43 write tools. `1`, `yes` and `on` still work with a deprecation notice until 3.0.0 |
| `TIKTOK_ENVIRONMENT` | `production` | `production` or `sandbox`. Sandbox binds every call to one advertiser: the single ID in `TIKTOK_ADVERTISER_IDS`, or `TIKTOK_ADVERTISER_ID` |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

Check your setup at any time:

```bash
npm run doctor
```

---

## Writes, and why they preview first

Write tools are **disabled by default**. Enable them with `TIKTOK_ENABLE_WRITES=true`.

When enabled, every write tool returns a preview and changes nothing:

```jsonc
// tiktok_update_adgroup_budget { advertiserId: "7...", adGroupId: "1...", budget: 50 }
{
  "applied": false,
  "action": "tiktok_update_adgroup_budget",
  "change": { "advertiser": "7...", "adGroup": "1...", "newBudget": 50,
              "budgetMode": "BUDGET_MODE_DAY" },
  "message": "Preview only, nothing was changed. Repeat the same call with confirm: true to apply this change to the live account."
}
```

Only a second call carrying `confirm: true` touches the live account.

This is deliberate. An assistant composes these calls, and it can pick the wrong advertiser,
the wrong campaign, or the wrong order of magnitude on a budget. A mandatory preview makes the
mistake visible before it costs money, and gives a human the stopping point the protocol does
not guarantee on its own.

One further guardrail: **`tiktok_create_campaign` always creates the campaign `DISABLE`.**
There is no option to create it running.

| Tool | What it changes |
|---|---|
| `tiktok_update_campaign_status` / `tiktok_update_adgroup_status` | Pause or reactivate |
| `tiktok_update_campaign_budget` / `tiktok_update_adgroup_budget` | Budget, in the account currency |
| `tiktok_create_campaign` | Creates a campaign, always `DISABLE` |

---

## Tools

Every tool is listed below. See [server-card.json](server-card.json) for complete parameter and output schemas.

<details>
<summary><b>39 read tools</b></summary>

| Tool | Purpose |
| --- | --- |
| `tiktok_health_check` | Read-only health check for TikTok credentials, accessible advertisers, and advertiser info. |
| `tiktok_list_advertisers` | List all TikTok advertiser accounts accessible with the current token. |
| `tiktok_get_advertiser_info` | Get detailed information for specific TikTok advertiser accounts: currency, timezone, status, balance. |
| `tiktok_get_campaigns` | List campaigns for a TikTok advertiser account. |
| `tiktok_get_adgroups` | Read full native ad group configuration including targeting, custom/lookalike audience references and exclusions, geo, language, age/gender, placements, interests/behaviors, budget and schedule. |
| `tiktok_get_targeting` | Read configured ad group targeting and audience references: custom/lookalike inclusions/exclusions, geo, language, age/gender, placements, interests and behaviors. |
| `tiktok_get_audience_report` | Read TikTok AUDIENCE performance reports by age or gender at advertiser, campaign, ad group or ad level, including delivery from eligible Smart+ campaigns. |
| `tiktok_get_ads` | List ads for a TikTok advertiser. |
| `tiktok_get_insights` | Query TikTok Ads performance insights using the current native/calculated metric catalog and query planning. |
| `tiktok_get_creatives` | Get creative details (video, image, text) for specific ads in a TikTok advertiser account. |
| `tiktok_get_audiences` | List custom and lookalike audiences for a TikTok advertiser account. |
| `tiktok_search_keywords` | Get keyword suggestions for TikTok Search Ads. |
| `tiktok_validate_query` | Validate a TikTok metric/dimension combination BEFORE executing. |
| `tiktok_get_pixels` | List TikTok pixels and, when permissions allow it, pixel event metadata for an advertiser. |
| `tiktok_get_events` | Discover pixel/app events or accessible tracking diagnostics for an advertiser. |
| `tiktok_get_delivery_status` | Aggregate campaign, ad group, and ad delivery status/operation_status with simple diagnostics. |
| `tiktok_get_async_report_status` | Check a TikTok async report task status by taskId when async report endpoints are available. |
| `tiktok_get_video_assets` | Return ad-linked TikTok video asset metadata from ad/get and video material endpoints when available. |
| `tiktok_get_spark_ads` | Return Spark Ads context from ad fields when available, with a conservative fallback if Spark-specific fields are not supported. |
| `tiktok_get_audience_details` | Get custom/lookalike/saved audience details where TikTok DMP endpoints are accessible. |
| `tiktok_get_shop_catalog_diagnostics` | Read-only TikTok Shop/catalog/e-commerce diagnostics. |
| `tiktok_get_search_ads_maturity` | Diagnose TikTok Search Ads maturity from keyword/search-term reporting and optional keyword recommendation endpoints. |
| `tiktok_get_creative_fatigue_recipes` | Find likely creative fatigue patterns from ad-level daily reporting and return read-only refresh recipes. |
| `tiktok_get_audience_overlap` | Read-only audience overlap diagnostics across ad groups, custom audiences, saved audiences, and targeting fields. |
| `tiktok_get_spark_organic_joins` | Join accessible Spark Ads fields with paid page/post reporting and optional organic identity/post endpoints when permissions allow. |
| `tiktok_list_ad_videos` | List the advertiser's whole video library (file/video/ad/search): file name, duration, dimensions, signature, and publicly served preview and cover URLs. |
| `tiktok_list_ad_images` | List the advertiser's whole image library (file/image/ad/search): file name, dimensions, signature, carousel usability, and a publicly served image URL signed for roughly thirty days (image_url_expires_at gives the exact instant). |
| `tiktok_get_asset_urls` | Re-resolve fresh, publicly fetchable URLs for specific TikTok library assets (file/video/ad/info and file/image/ad/info). |
| `tiktok_get_entities_raw` | List TikTok campaigns, ad groups, or ads with caller-selected native fields, filtering, sorting, and pagination. |
| `tiktok_get_report_raw` | Run a native TikTok BASIC or AUDIENCE synchronous report with caller-selected dimensions and metrics. |
| `tiktok_get_targeting_catalog` | Read TikTok targeting and planning catalogs: locations, languages, interests, behaviors, hashtags, Search Ads keyword ideas/health, devices, carriers, contextual tags, content exclusions, and time zones. |
| `tiktok_get_read_endpoint` | Advanced GET-only TikTok Business API escape hatch for documented JSON read endpoints not yet modeled by a specialized MCP tool. |
| `tiktok_search_locations` | Search TikTok location targeting tags by name or code, postal and zip codes included, for location_ids and zipcode_ids. |
| `tiktok_get_ad_preview` | Get a shareable TikTok feed preview link for an existing ad, regular or upgraded Smart+. |
| `tiktok_get_smart_creative_materials` | Read the Smart Creative materials of classic ad groups and the ads TikTok generated from them. |
| `tiktok_list_identities` | List the identities an ad of this advertiser can run under: TT_USER, BC_AUTH_TT, AUTH_CODE and CUSTOMIZED_USER. |
| `tiktok_get_carousel_music` | Get TikTok music recommendations for exactly the uploaded images in a standard, non-catalog image ad (one card) or carousel. |
| `tiktok_get_uploaded_video` | Read one uploaded video from this advertiser’s media library. |
| `tiktok_get_write_context` | Read the exact TikTok entity, parent settings and advertiser currency/timezone before editing or building a new configuration. |

</details>

<details>
<summary><b>43 write tools</b></summary>

Disabled by default. Calls preview unless explicitly confirmed. Check the configuration and exact schema before use.

| Tool | Purpose |
| --- | --- |
| `tiktok_create_cta_portfolio` | Create a dynamic CTA portfolio from the exact approved recommendations returned by creative/cta/recommend for this advertiser. |
| `tiktok_create_custom_identity` | Create an advertiser-owned CUSTOMIZED_USER advertising identity for Pangle or Global App Bundle. |
| `tiktok_create_pixel` | Create a website pixel in this advertiser (developer setup mode). |
| `tiktok_update_pixel_settings` | Change the automatic collection settings of one pixel. |
| `tiktok_create_pixel_event` | Add one standard event to a pixel, so a CONVERT or VALUE ad group can optimise for it. |
| `tiktok_upload_music` | Upload the advertiser's own MP3 music for image and carousel ads, classic or Smart+. |
| `tiktok_create_smart_creative_ads` | Create Smart Creative ads in one paused classic ad group; generated ads are read back and paused. |
| `tiktok_update_smart_creative_material_status` | Pause or reactivate one material of the Smart Creative ads in one classic ad group. |
| `tiktok_upload_audience_file` | Upload customer emails and phones, hashed by the server, as one customer file. |
| `tiktok_create_audience_from_file` | Create a customer file audience from uploaded file paths. |
| `tiktok_create_rule_audience` | Create an audience from pixel, engagement, app, lead form, business account, shop or offline rules. |
| `tiktok_create_lookalike_audience` | Create a lookalike audience from a source audience of this advertiser. |
| `tiktok_delete_campaign` | Delete exactly one campaign, classic or Smart+. TikTok cannot restore it. |
| `tiktok_delete_adgroup` | Delete exactly one ad group, classic or Smart+. TikTok cannot restore it. |
| `tiktok_delete_ad` | Delete exactly one ad, classic or Smart+. TikTok cannot restore it. |
| `tiktok_create_campaign_advanced` | Create DISABLED classic TikTok campaign. |
| `tiktok_update_campaign_configuration` | Update classic TikTok campaign. |
| `tiktok_create_adgroup` | Create DISABLED classic TikTok adgroup. |
| `tiktok_update_adgroup_configuration` | Update classic TikTok adgroup. |
| `tiktok_create_ads` | Create DISABLED classic TikTok ads (video, image, carousel or authorized Spark content). |
| `tiktok_update_ads` | Update classic TikTok ads (video, image, carousel or authorized Spark content). |
| `tiktok_create_smart_plus_campaign` | Create DISABLED upgraded Smart+ TikTok campaign. |
| `tiktok_update_smart_plus_campaign` | Update upgraded Smart+ TikTok campaign. |
| `tiktok_create_smart_plus_adgroup` | Create DISABLED upgraded Smart+ TikTok adgroup. |
| `tiktok_update_smart_plus_adgroup` | Update upgraded Smart+ TikTok adgroup. |
| `tiktok_create_smart_plus_ad` | Create DISABLED upgraded Smart+ TikTok ads (video, image, carousel or authorized Spark content). |
| `tiktok_update_smart_plus_ad` | Update upgraded Smart+ TikTok ads (video, image, carousel or authorized Spark content). |
| `tiktok_update_ad_status` | Pause or reactivate exactly one classic ad. |
| `tiktok_update_smart_plus_campaign_status` | Pause or reactivate exactly one Smart+ campaign. |
| `tiktok_update_smart_plus_adgroup_status` | Pause or reactivate exactly one Smart+ adgroup. |
| `tiktok_update_smart_plus_ad_status` | Pause or reactivate exactly one Smart+ ad. |
| `tiktok_update_smart_plus_material_status` | Pause or reactivate selected creative materials inside one upgraded Smart+ ad. |
| `tiktok_rename_campaign` | Rename one classic TikTok campaign. |
| `tiktok_rename_adgroup` | Rename one classic TikTok adgroup. |
| `tiktok_rename_ad` | Rename one classic TikTok ad. |
| `tiktok_rename_advertiser` | Rename the TikTok ad account (advertiser) itself. |
| `tiktok_upload_ad_image` | Import a image from a public HTTPS media URL or base64 file (up to 5 MiB). |
| `tiktok_upload_ad_video` | Import a video from a public HTTPS media URL or base64 file (up to 5 MiB). |
| `tiktok_update_campaign_status` | Pause or reactivate a TikTok campaign. |
| `tiktok_create_campaign` | Create a TikTok campaign. |
| `tiktok_update_campaign_budget` | Change a TikTok campaign budget, in the account currency. |
| `tiktok_update_adgroup_status` | Pause or reactivate a TikTok ad group. |
| `tiktok_update_adgroup_budget` | Change the budget of a TikTok ad group. |

</details>

<details>
<summary><b>5 resources</b></summary>

| URI | Contents |
|---|---|
| `tiktok://manifest` | What this server exposes, and its current mode |
| `tiktok://metrics` | All 277 metrics with categories and formats |
| `tiktok://dimensions` | All 16 dimensions and where they are valid |
| `tiktok://compatibility` | The compatibility matrix |
| `tiktok://recipes` | 12 step-by-step workflows |

</details>

---

## Security

The server holds a credential that can read, and optionally modify, live ad accounts.
Concretely:

- **The token is never logged.** Debug output prints `Access-Token: [redacted]`.
- **Requests go only to `business-api.tiktok.com`**, or to `sandbox-ads.tiktok.com` when
  `TIKTOK_ENVIRONMENT=sandbox`, and only under `/open_api/v1.3/`.
  Any other host or path is refused rather than called. *Covered by tests.*
- **With `TIKTOK_ADVERTISER_IDS` set, only those advertisers are reached.** Any other advertiser
  is refused before a request is sent, and discovery responses are filtered to the list.
  *Covered by tests.*
- **Every request has a 30-second timeout and a 20 MB response limit.** Provider error text
  is stripped of the token and app secret before it is logged or returned.
- **Redirects are refused once a token is attached**, so a redirect cannot forward your
  credential elsewhere.
- **Mutating and OAuth endpoints are blocked on the generic read paths.** *Covered by tests.*
- **No telemetry.** The server makes no network call other than to the TikTok Business API.
  You can verify this by grepping the source for `fetch`.

Full policy and reporting instructions: [SECURITY.md](SECURITY.md).

---

## Looking for a managed, multi-platform version?

[Try hosted TikTok Ads](https://www.getmcpads.com/tools/tiktok-ads?utm_source=github&utm_medium=readme&utm_campaign=tiktok_ads_hosted) if you want to use this source without operating a local server.
getmcpads also connects advertising, Search Console and GA4 through one MCP URL.
Source availability and plan limits are listed on the site; connecting an account is still required.

1. Follow the [TikTok Ads connection guide](https://www.getmcpads.com/guides/sources/tiktok-ads).
2. Select the account or property your assistant may read.
3. Connect [Claude](https://www.getmcpads.com/guides/setup/claude),
   [ChatGPT](https://www.getmcpads.com/guides/setup/chatgpt) or
   [Codex](https://www.getmcpads.com/guides/setup/codex).
4. Try a read-only review: “Compare campaign delivery and conversion trends over complete periods. State missing data and do not change anything.”

See the [current hosted tool catalogue](https://www.getmcpads.com/tools/tiktok-ads)
and [pricing](https://www.getmcpads.com/pricing) before choosing a paid plan.
This Apache 2.0 adapter remains independently useful with your own credentials.

---

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
Please read [SECURITY.md](SECURITY.md) before reporting anything security-related.

## Licence

[Apache License 2.0](LICENSE). See also [NOTICE](NOTICE).

TikTok and TikTok for Business are trademarks of ByteDance Ltd. and its affiliates.
**This project is not affiliated with, endorsed by, or sponsored by TikTok or ByteDance.**
It is an independent client of a public API.

## MCP contracts and desktop bundle

Every tool declares read/write annotations, parameter descriptions and a structured output schema. Successful calls expose the payload as `structuredContent.result`; errors retain `isError: true`. The generated [server card](server-card.json) contains definitions only.

Run `npm run bundle -- /path/to/output` to build a `.mcpb` desktop bundle from the current catalog. Credentials are entered locally during installation. Write tools remain disabled unless explicitly enabled.

## More from getmcpads

[Meta Ads](https://github.com/get-mcp-ads/meta-ads-mcp-server) · [Google Ads](https://github.com/get-mcp-ads/google-ads-mcp-server) · [Google Analytics 4](https://github.com/get-mcp-ads/google-analytics-mcp-server) · [Google Search Console](https://github.com/get-mcp-ads/google-search-console-mcp-server) · [Pinterest Ads](https://github.com/get-mcp-ads/pinterest-ads-mcp-server) · [X Ads](https://github.com/get-mcp-ads/x-ads-mcp-server)

Maintained by **the getmcpads team** at [getmcpads](https://www.getmcpads.com). Questions: [hello@getmcpads.com](mailto:hello@getmcpads.com).
