/**
 * tiktok-ads-mcp-server: an open-source MCP server for the TikTok Business API.
 * Copyright 2026 GetMCPAds. https://www.getmcpads.com
 * SPDX-License-Identifier: Apache-2.0
 */
import { RateLimitError } from "./errors.js";
import { logger } from "./logger.js";

interface RequestRecord { timestamps: number[]; }

export class RateLimiter {
  private records = new Map<string, RequestRecord>();
  private maxPerSecond = 10;
  private maxPerMinute = 600;
  private maxRetries = 3;

  async acquire(): Promise<void> {
    let record = this.records.get("tiktok");
    if (!record) { record = { timestamps: [] }; this.records.set("tiktok", record); }
    const now = Date.now();
    record.timestamps = record.timestamps.filter((t) => t > now - 60_000);
    const times = record.timestamps;
    let at = Math.max(now, times[times.length - 1] ?? now);
    if (times.length >= this.maxPerSecond) at = Math.max(at, times[times.length - this.maxPerSecond]! + 1050);
    if (times.length >= this.maxPerMinute) at = Math.max(at, times[times.length - this.maxPerMinute]! + 60_100);
    times.push(at);
    if (at > now) {
      logger.debug("tiktok", `Rate limit: waiting ${at - now}ms`);
      await sleep(at - now);
    }
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      await this.acquire();
      try { return await fn(); }
      catch (error) {
        if (isRateLimitError(error) && attempt < this.maxRetries) {
          const backoff = Math.min(1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 500), 30_000);
          logger.warn("tiktok", `Rate limited (attempt ${attempt + 1}/${this.maxRetries}), retrying in ${backoff}ms`);
          await sleep(backoff);
          continue;
        }
        throw error;
      }
    }
    throw new RateLimitError();
  }
}

function isRateLimitError(error: unknown): boolean {
  if (error instanceof RateLimitError) return true;
  if (error instanceof Error) return error.message.toLowerCase().includes("rate limit");
  return false;
}

function sleep(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, ms)); }
