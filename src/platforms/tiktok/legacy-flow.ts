/** Copyright 2026 GetMCPAds. SPDX-License-Identifier: Apache-2.0 */
/**
 * TikTok ends the classic creation flow for these objectives on 2027-01-01:
 * from then on, outside Search, they are created as upgraded Smart+ only.
 * Before that date nothing is refused.
 */
export const TIKTOK_LEGACY_CUTOFF = "2027-01-01";
const CUTOFF_MS = Date.parse(`${TIKTOK_LEGACY_CUTOFF}T00:00:00Z`);
export const SMART_PLUS_ONLY_OBJECTIVES: ReadonlySet<string> = new Set(["WEB_CONVERSIONS", "PRODUCT_SALES", "APP_PROMOTION", "LEAD_GENERATION"]);

type Campaign = { objective_type?: unknown; is_search_campaign?: unknown };

export const legacyCutoffPassed = (now = Date.now()) => now >= CUTOFF_MS;

export const smartPlusOnly = (campaign: Campaign) =>
  SMART_PLUS_ONLY_OBJECTIVES.has(String(campaign.objective_type ?? "")) && campaign.is_search_campaign !== true;

export const legacyFlowClosed = (campaign: Campaign, now = Date.now()) => legacyCutoffPassed(now) && smartPlusOnly(campaign);

export const legacyFlowMessage = (what: string, objective: unknown) =>
  `${what}: since ${TIKTOK_LEGACY_CUTOFF} TikTok no longer creates or copies classic ${String(objective)} campaigns outside Search, nor ad groups or ads under them. Use upgraded Smart+ instead: tiktok_create_smart_plus_campaign, tiktok_create_smart_plus_adgroup, then tiktok_create_smart_plus_ad. Nothing was changed.`;

export function assertLegacyFlowOpen(campaign: Campaign, what: string, now = Date.now()) {
  if (legacyFlowClosed(campaign, now)) throw new Error(legacyFlowMessage(what, campaign.objective_type));
}
