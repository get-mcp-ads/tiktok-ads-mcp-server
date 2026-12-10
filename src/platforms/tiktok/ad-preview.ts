/** Copyright 2026 GetMCPAds. SPDX-License-Identifier: Apache-2.0 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { formatMcpToolError } from "../../core/errors.js";
import { TikTokApiException, type TikTokClient } from "./client.js";

type ToolResult = { content: Array<{ type: "text"; text: string }> };
type Warning = { area: string; message: string; suggestion?: string };

/**
 * The only host a returned preview link may point to. The server never calls
 * it: the link is handed to the person, who opens it.
 */
export const TIKTOK_PREVIEW_HOST = "ads.tiktok.com";

const PREVIEW_DAYS = 30;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** The preview link TikTok returns, directly or inside its iframe markup, kept only on TikTok's own host. */
export function tiktokPreviewUrl(response: unknown): string | null {
  const data = record(record(response)?.data);
  const candidates: unknown[] = [data?.preview_link];
  const frame = typeof data?.iframe === "string" ? data.iframe.match(/\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i) : null;
  if (frame) candidates.push(frame[1] ?? frame[2]);
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    try {
      const url = new URL(candidate.replace(/&amp;/g, "&"));
      if (url.protocol === "https:" && url.hostname === TIKTOK_PREVIEW_HOST && url.port === "" && !url.username && !url.password) return url.toString();
    } catch {
      continue;
    }
  }
  return null;
}

function tips(response: unknown): string[] {
  const list = record(record(response)?.data)?.tips;
  if (!Array.isArray(list)) return [];
  return list.flatMap((tip) => {
    const messages = record(tip)?.messages;
    return Array.isArray(messages) ? messages.filter((m): m is string => typeof m === "string").slice(0, 5) : [];
  }).slice(0, 8);
}

function refusal(error: unknown): string {
  if (error instanceof TikTokApiException) return `${error.message}${error.code ? ` (code ${error.code})` : ""}`;
  return error instanceof Error ? error.message : String(error);
}

function query(path: string, params: Record<string, unknown>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, typeof v === "string" ? v : JSON.stringify(v));
  return `${path}?${q.toString()}`;
}

function label(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

/** The ad row, read quietly: a missing row only leaves the facts empty. */
async function adRow(client: TikTokClient, advertiserId: string, adId: string): Promise<Record<string, unknown> | undefined> {
  try {
    const response = await client.fetchUrl(query("/ad/get/", {
      advertiser_id: advertiserId,
      fields: ["ad_id", "ad_name", "campaign_name", "operation_status", "smart_plus_ad_id"],
      filtering: { ad_ids: [adId], primary_status: "STATUS_ALL" },
      page_size: 10,
    }));
    const list = record(record(response)?.data)?.list;
    return Array.isArray(list) ? list.map(record).find((r) => String(r?.ad_id ?? "") === adId) : undefined;
  } catch {
    return undefined;
  }
}

export function registerTikTokAdPreviewTool(server: McpServer, client: TikTokClient, ok: (data: unknown) => ToolResult): void {
  server.tool(
    "tiktok_get_ad_preview",
    "Get a shareable TikTok feed preview link for an existing ad, regular or upgraded Smart+. Changes nothing on the ad. The link is served by TikTok and valid for 30 days. Use it to check ads created paused before activating them.",
    {
      advertiserId: z.string().trim().regex(/^\d+$/).describe("Advertiser that owns the ad"),
      adId: z.string().trim().regex(/^\d+$/).describe("Ad ID, or upgraded Smart+ ad ID, to preview"),
      kind: z.enum(["auto", "regular", "smart_plus"]).optional().describe("auto (default) tries a regular ad, then an upgraded Smart+ ad"),
    },
    async ({ advertiserId, adId, kind }) => {
      try {
        const warnings: Warning[] = [];
        const order: Array<"regular" | "smart_plus"> = kind === "regular" ? ["regular"] : kind === "smart_plus" ? ["smart_plus"] : ["regular", "smart_plus"];
        const ad = await adRow(client, advertiserId, adId);
        let response: unknown;
        let used: "regular" | "smart_plus" | undefined;
        let smartPlusId = adId;
        for (const attempt of order) {
          // An ad of a Smart+ ad is previewed through its parent Smart+ ad ID.
          if (attempt === "smart_plus" && kind !== "smart_plus") {
            const parent = ad?.smart_plus_ad_id;
            if (typeof parent === "string" && /^\d+$/.test(parent)) smartPlusId = parent;
            else if (typeof parent === "number") smartPlusId = String(parent);
          }
          try {
            response = await client.previewExistingAd(advertiserId, attempt === "smart_plus" ? smartPlusId : adId, attempt);
            used = attempt;
            break;
          } catch (error) {
            if (!(error instanceof TikTokApiException)) throw error;
            warnings.push({ area: `ad_preview_${attempt}`, message: `TikTok refused the ${attempt === "smart_plus" ? "Smart+" : "regular"} preview: ${refusal(error)}` });
          }
        }
        const url = used ? tiktokPreviewUrl(response) : null;
        if (used && !url) warnings.push({ area: "ad_preview", message: "TikTok returned no preview link for this ad." });
        const previews = url ? [{
          format: "TIKTOK_FEED",
          label: "TikTok feed",
          url,
          expiresAt: new Date(Date.now() + PREVIEW_DAYS * 86_400_000).toISOString(),
        }] : [];
        if (!previews.length && !warnings.some((w) => w.area === "ad_preview")) {
          warnings.push({ area: "ad_preview", message: "TikTok could not render a preview for this ad.", suggestion: "Check that the ad exists in this advertiser and that the token has Operator or Admin access to it." });
        }
        return ok({
          ad: {
            id: adId,
            kind: used,
            smartPlusAdId: used === "smart_plus" ? smartPlusId : undefined,
            name: label(ad?.ad_name),
            campaignName: label(ad?.campaign_name),
            status: label(ad?.operation_status),
          },
          adAccountId: advertiserId,
          previews,
          count: previews.length,
          tips: tips(response),
          warnings: previews.length ? [] : warnings,
          limitations: [
            "The link is valid for 30 days and opens without a login for anyone who has it: share it only with intended reviewers.",
            "TikTok renders the ad in its feed; delivery can still differ with Smart+ creative automation.",
          ],
        });
      } catch (e) {
        return formatMcpToolError(e);
      }
    },
  );
}
