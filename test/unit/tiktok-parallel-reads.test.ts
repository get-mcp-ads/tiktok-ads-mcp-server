import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { collect } from "./catalogue";
import { RateLimiter } from "../../src/core/rate-limiter";

const ADV = "1000000000000000001";
type Answer = (url: URL) => Response | Record<string, unknown>;

function tiktok(answer: Answer, latency = 15) {
  let active = 0, peak = 0;
  const seen: URL[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    seen.push(url);
    active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, latency));
    active--;
    const body = answer(url);
    return body instanceof Response ? body : Response.json(body);
  }));
  return { seen, peak: () => peak };
}
const report = (totalPages: number, perPage = 2) => (url: URL) => {
  const page = Number(url.searchParams.get("page") ?? 1);
  if (!url.pathname.includes("report/integrated")) return { code: 0, message: "OK", data: { list: [], page_info: { page: 1, page_size: 100, total_number: 0, total_page: 1 } } };
  const list = Array.from({ length: page < totalPages ? perPage : 1 }, (_, i) => ({ dimensions: { campaign_id: `c${page}-${i}`, stat_time_day: "2026-12-01 00:00:00" }, metrics: { spend: String(page) } }));
  return { code: 0, message: "OK", data: { list, page_info: { page, page_size: perPage, total_number: (totalPages - 1) * perPage + 1, total_page: totalPages } } };
};
/** Calls a tool as the MCP SDK does: arguments parsed by its schema, defaults applied. */
const call = (name: string, args: Record<string, unknown>) => {
  const tool = collect("tiktok_ads", { accessToken: "x", allowedAccountIds: [ADV] }).find((t) => t.name === name)!;
  return tool.handler(z.object(tool.shape).parse(args));
};
const insights = (extra: Record<string, unknown> = {}) => call("tiktok_get_insights", { advertiserId: ADV, metrics: ["spend"], dimensions: ["campaign_id", "stat_time_day"], dataLevel: "AUCTION_CAMPAIGN", startDate: "2026-12-01", endDate: "2026-12-07", ...extra });
const body = (out: unknown) => JSON.parse((out as { content: { text: string }[] }).content[0].text);
const reportPages = (seen: URL[]) => seen.filter((u) => u.pathname.includes("report/integrated")).map((u) => Number(u.searchParams.get("page")));

describe("TikTok report pages", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("are read together after the first one, four at most, and kept in page order", async () => {
    const t = tiktok(report(6));
    const out = body(await insights());
    expect(reportPages(t.seen).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(reportPages(t.seen)[0]).toBe(1);
    expect(t.peak()).toBeLessThanOrEqual(4);
    expect(t.peak()).toBeGreaterThan(1);
    expect(out.data.map((r: { campaign_id: string }) => r.campaign_id)).toEqual(["c1-0", "c1-1", "c2-0", "c2-1", "c3-0", "c3-1", "c4-0", "c4-1", "c5-0", "c5-1", "c6-0"]);
  });

  it("stop at eight pages and at the row limit", async () => {
    const t = tiktok(report(20));
    await insights();
    expect(reportPages(t.seen).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    vi.unstubAllGlobals();
    const limited = tiktok(report(20));
    const out = body(await insights({ limit: 5 }));
    expect(reportPages(limited.seen).sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(out.data.length).toBeGreaterThanOrEqual(5);
  });

  it("report the error of the earliest failing page, as a sequential read would", async () => {
    tiktok((url) => {
      const page = Number(url.searchParams.get("page") ?? 1);
      if (url.pathname.includes("report/integrated") && page === 2) return { code: 40100, message: "page two refused" };
      if (url.pathname.includes("report/integrated") && page === 3) return { code: 40100, message: "page three refused" };
      return report(4)(url);
    }, 5);
    const out = await insights() as { isError?: boolean; content: { text: string }[] };
    expect(out.isError).toBe(true);
    expect(out.content[0].text).toContain("page two refused");
    expect(out.content[0].text).not.toContain("page three refused");
  });
});

describe("rate limiter under concurrent calls", () => {
  it("never lets more than the per-second budget through, even when waiters wake together", async () => {
    const limiter = new RateLimiter();
    const starts: number[] = [];
    const t0 = Date.now();
    await Promise.all(Array.from({ length: 23 }, () => limiter.execute(async () => { starts.push(Date.now() - t0); })));
    starts.sort((a, b) => a - b);
    for (let i = 0; i < starts.length; i++) {
      expect(starts.filter((s) => s >= starts[i] && s < starts[i] + 1000).length).toBeLessThanOrEqual(10);
    }
  }, 15000);
});

describe("TikTok delivery status", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("reads campaigns, ad groups and ads at the same time with the same filters", async () => {
    const t = tiktok(() => ({ code: 0, message: "OK", data: { list: [], page_info: { page: 1, page_size: 100, total_number: 0, total_page: 1 } } }), 20);
    await call("tiktok_get_delivery_status", { advertiserId: ADV, campaignId: "1801" });
    expect(t.seen.map((u) => u.pathname.replace(/.*v1\.3/, ""))).toEqual(expect.arrayContaining(["/campaign/get/", "/adgroup/get/", "/ad/get/"]));
    expect(t.peak()).toBe(3);
    for (const u of t.seen) expect(u.searchParams.get("filtering")).toContain("1801");
  });
});

describe("TikTok location search", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("sends one POST read to tool/targeting/search for the allowed advertiser, and refuses another", async () => {
    const posts: { url: URL; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init: RequestInit = {}) => {
      posts.push({ url: new URL(String(input)), body: JSON.parse(String(init.body ?? "{}")) });
      return Response.json({ code: 0, message: "OK", data: { targeting_tag_list: [{ id: "6252001", name: "Example" }] } });
    }));
    const out = body(await call("tiktok_search_locations", { advertiserId: ADV, keywords: ["94304"], regionCodes: ["US"] }));
    expect(out).toMatchObject({ endpoint: "tool/targeting/search", readOnly: true });
    expect(posts).toHaveLength(1);
    expect(posts[0].url.pathname).toBe("/open_api/v1.3/tool/targeting/search/");
    expect(posts[0].body).toEqual({ advertiser_id: ADV, targeting_type: "GEO", objective_type: "TRAFFIC", placements: ["PLACEMENT_TIKTOK"], keywords: ["94304"], region_codes: ["US"] });
    const refused = await call("tiktok_search_locations", { advertiserId: "2000000000000000002", keywords: ["Paris"] }) as { isError?: boolean; content: { text: string }[] };
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("TIKTOK_ADVERTISER_IDS");
    expect(posts).toHaveLength(1);
  });

  it("asks the locations catalog for countries unless a level is given", async () => {
    const t = tiktok(() => ({ code: 0, message: "OK", data: {} }), 1);
    await call("tiktok_get_targeting_catalog", { catalog: "locations", advertiserId: ADV });
    expect(t.seen[0].searchParams.get("level_range")).toBe("TO_COUNTRY");
    await call("tiktok_get_targeting_catalog", { catalog: "locations", advertiserId: ADV, parameters: { level_range: "TO_CITY" } });
    expect(t.seen[1].searchParams.get("level_range")).toBe("TO_CITY");
  });
});

describe("TikTok ad preview", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("returns TikTok's preview link, and falls back to the parent Smart+ ad", async () => {
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(String(input));
      if (init.method === "POST") {
        const sent = JSON.parse(String(init.body));
        posts.push({ path: url.pathname, body: sent });
        if (url.pathname.endsWith("/creative/ads_preview/create/")) return Response.json({ code: 40002, message: "Not a regular ad" });
        return Response.json({ code: 0, data: { preview_link: "https://ads.tiktok.com/preview/example?token=fixture" } });
      }
      return Response.json({ code: 0, data: { list: [{ ad_id: "500", ad_name: "Example ad", smart_plus_ad_id: "900", operation_status: "DISABLE" }] } });
    }));
    const out = body(await call("tiktok_get_ad_preview", { advertiserId: ADV, adId: "500" }));
    expect(out.ad).toMatchObject({ id: "500", kind: "smart_plus", smartPlusAdId: "900", name: "Example ad", status: "DISABLE" });
    expect(out.previews[0].url).toBe("https://ads.tiktok.com/preview/example?token=fixture");
    expect(posts.map((p) => p.path)).toEqual(["/open_api/v1.3/creative/ads_preview/create/", "/open_api/v1.3/smart_plus/ad/preview/"]);
    expect(posts[1].body).toEqual({ advertiser_id: ADV, preview_type: "AD", smart_plus_ad_id: "900" });
  });

  it("drops a preview link on any other host", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL, init: RequestInit = {}) => init.method === "POST"
      ? Response.json({ code: 0, data: { preview_link: "https://example.com/preview" } })
      : Response.json({ code: 0, data: { list: [] } })));
    const out = body(await call("tiktok_get_ad_preview", { advertiserId: ADV, adId: "500", kind: "regular" }));
    expect(out.previews).toEqual([]);
    expect(out.warnings[0].message).toContain("no preview link");
  });
});
