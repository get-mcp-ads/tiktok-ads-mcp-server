/** Copyright 2026 GetMCPAds. SPDX-License-Identifier: Apache-2.0 */
/**
 * MP3 (MPEG audio Layer III) read from its own bytes, never from a file name
 * or a claimed type. TikTok takes an advertiser's own music for image and
 * carousel ads only as MP3, 10 MB at most, at least 2 seconds long
 * (TikTok Business API music upload documentation and the carousel
 * specifications in the TikTok Ads help centre).
 */
export const MP3_MAX_BYTES = 10_000_000;
export const MP3_MIN_SECONDS = 2;

export type Mp3Info = { durationSeconds: number; sampleRate: number; bitrateKbps: number; vbr: boolean };

// Layer III bitrates (kbps) by bitrate index: MPEG-1, then MPEG-2 and 2.5.
const BITRATES = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
} as const;
const SAMPLE_RATES: Record<number, readonly number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

type Frame = { length: number; samples: number; sampleRate: number; bitrate: number; mpeg1: boolean; mono: boolean };

/** One Layer III frame header at offset i, or null. Free-format bitrates are refused. */
function frameAt(b: Uint8Array, i: number): Frame | null {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3;
  if (version === 1 || layer !== 1) return null;
  const mpeg1 = version === 3, bitrate = (mpeg1 ? BITRATES[1] : BITRATES[2])[(b[i + 2] >> 4) & 15];
  const rateIndex = (b[i + 2] >> 2) & 3;
  if (!bitrate || rateIndex === 3) return null;
  const sampleRate = SAMPLE_RATES[version][rateIndex], samples = mpeg1 ? 1152 : 576;
  const length = Math.floor((samples / 8) * bitrate * 1000 / sampleRate) + ((b[i + 2] >> 1) & 1);
  return { length, samples, sampleRate, bitrate, mpeg1, mono: (b[i + 3] >> 6) === 3 };
}

/** Where the audio starts: after an ID3v2 tag (with its footer when flagged). */
function audioStart(b: Uint8Array): number {
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;
  const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
  return 10 + size + (b[5] & 0x10 ? 10 : 0);
}

/** The first bytes of an MP3: an ID3v2 tag or a Layer III frame header. */
export function isMp3Head(b: Uint8Array): boolean {
  return b.length >= 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 || frameAt(b, 0) !== null;
}

const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];

/**
 * Duration from the Xing/Info or VBRI frame count when the encoder wrote one,
 * otherwise from the constant bitrate of the first frame. Two consecutive
 * frame headers are required, so a stray 0xFF in other bytes is not an MP3.
 */
export function mp3Info(b: Uint8Array): Mp3Info | null {
  let i = audioStart(b);
  const limit = Math.min(b.length, i + 64 * 1024);
  let frame: Frame | null = null;
  for (; i < limit; i++) {
    const f = frameAt(b, i);
    if (f && (i + f.length >= b.length || frameAt(b, i + f.length))) { frame = f; break; }
  }
  if (!frame) return null;
  const side = frame.mpeg1 ? (frame.mono ? 17 : 32) : (frame.mono ? 9 : 17);
  const xing = i + 4 + side, tag = xing + 8 <= b.length ? ascii(b, xing, 4) : "";
  let frames = 0, vbr = false;
  if ((tag === "Xing" || tag === "Info") && u32(b, xing + 4) & 1 && xing + 12 <= b.length) { frames = u32(b, xing + 8); vbr = tag === "Xing"; }
  else if (i + 36 + 18 <= b.length && ascii(b, i + 36, 4) === "VBRI") { frames = u32(b, i + 36 + 14); vbr = true; }
  const trailer = b.length >= 128 && ascii(b, b.length - 128, 3) === "TAG" ? 128 : 0;
  const durationSeconds = frames > 0 ? frames * frame.samples / frame.sampleRate : (b.length - i - trailer) * 8 / (frame.bitrate * 1000);
  return { durationSeconds, sampleRate: frame.sampleRate, bitrateKbps: frame.bitrate, vbr };
}
