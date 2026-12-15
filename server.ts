import crypto from 'crypto';
import dns from 'dns';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { encryptPassword, verifyPassword } from './src/utils/passwordCrypto.ts';

dns.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ACTIVE_PRODUCTION_SUPABASE_URL = 'https://apuyokqzskpmbnmekpyd.supabase.co';
const ACTIVE_PRODUCTION_SUPABASE_KEY = 'sb_publishable_6eYg1IuvvXOtj7e8Kf-kVg_UDPgI7Gs';

function resolveServerSupabaseOrigin(envUrl?: string): string {
  const trimmed = (envUrl || '').trim();
  if (
    /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(trimmed) &&
    !trimmed.toLowerCase().includes('wxfassadxuxfvywvnlxs') &&
    !trimmed.toLowerCase().includes('your_supabase') &&
    !trimmed.toLowerCase().includes('placeholder')
  ) {
    return trimmed;
  }
  return ACTIVE_PRODUCTION_SUPABASE_URL;
}

function resolveServerSupabaseKey(envKey?: string): string {
  const trimmed = (envKey || '').trim();
  if (
    trimmed.length > 20 &&
    !trimmed.includes('mhYrcHRIdU') &&
    !trimmed.includes('PoZ2FWjuW1D2qEk39zlWow') &&
    !trimmed.startsWith('sb_secret_') &&
    !trimmed.toUpperCase().includes('YOUR_SUPABASE') &&
    !trimmed.toUpperCase().includes('PLACEHOLDER') &&
    (trimmed.startsWith('sb_publishable_') || trimmed.startsWith('eyJ'))
  ) {
    return trimmed;
  }
  return ACTIVE_PRODUCTION_SUPABASE_KEY;
}

const SUPABASE_TARGET_ORIGIN = resolveServerSupabaseOrigin(process.env.VITE_SUPABASE_URL);
const SUPABASE_DEFAULT_KEY = resolveServerSupabaseKey(process.env.VITE_SUPABASE_ANON_KEY);

const parsedTargetOrigin = new URL(SUPABASE_TARGET_ORIGIN).origin;

// Per-IP sliding-window rate limiter for /api/sb-proxy to prevent abuse / DoS
const ipRequestBuckets = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 6000;

function checkProxyRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (ipRequestBuckets.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipRequestBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  ipRequestBuckets.set(ip, recent);
  if (ipRequestBuckets.size > 5000) {
    for (const [key, timestamps] of ipRequestBuckets.entries()) {
      if (timestamps.every((ts) => now - ts >= RATE_LIMIT_WINDOW_MS)) {
        ipRequestBuckets.delete(key);
      }
    }
  }
  return true;
}

function isAllowedSupabaseSubPath(subPath: string): boolean {
  if (!subPath.startsWith('/')) return false;
  let decoded = subPath;
  try {
    decoded = decodeURIComponent(subPath);
  } catch {
    return false;
  }
  if (
    subPath.startsWith('//') ||
    decoded.startsWith('//') ||
    subPath.includes('..') ||
    decoded.includes('..') ||
    subPath.includes('\\') ||
    decoded.includes('\\') ||
    decoded.includes('\0')
  ) {
    return false;
  }
  return (
    decoded.startsWith('/rest/v1/') ||
    decoded.startsWith('/auth/v1/') ||
    decoded.startsWith('/storage/v1/') ||
    decoded.startsWith('/functions/v1/')
  );
}

function isTrustedCorsOrigin(origin?: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'swanarhclassroom.online' ||
      host.endsWith('.swanarhclassroom.online') ||
      host === 'swanarhacademy.com' ||
      host.endsWith('.swanarhacademy.com') ||
      host.endsWith('.run.app') ||
      host.endsWith('.github.io')
    );
  } catch {
    return false;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = 8_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const PORT = Number(process.env.PORT) || 3000;

  // Security & Origin-Validated CORS headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (reqOrigin && isTrustedCorsOrigin(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Origin, X-Requested-With, Content-Type, Accept, Accept-Profile, Content-Profile, Authorization, apikey, Prefer, Range, x-client-info, x-supabase-api-version, x-supabase-target-origin'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Range, Range-Unit, X-Total-Count, Content-Location, Preference-Applied'
    );
    if (
      req.path === '/sw.js' ||
      req.path === '/' ||
      req.path === '/index.html'
    ) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health check endpoint
  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      ok: true,
      region: 'global-vpn-free-relay',
      timestamp: Date.now(),
    });
  });

  // Live YouTube Channel Feed Resolver & RSS + Multi-Tab Parser (resolves @swanarhacademy or any YouTube channel URL to latest videos automatically)
  const ytFeedCache = new Map<
    string,
    {
      channelId: string;
      channelTitle: string;
      videos: Array<{
        videoId: string;
        title: string;
        publishedAt: string;
        thumbnailUrl: string;
        videoUrl: string;
      }>;
      fetchedAt: number;
    }
  >();
  const ytVideoTitleCache = new Map<string, string>();
  let latestSyncedYtVideos: Array<{
    videoId: string;
    title: string;
    publishedAt: string;
    thumbnailUrl: string;
    videoUrl: string;
  }> = [];
  let latestSyncedTtVideos: Array<{
    videoId: string;
    title: string;
    publishedAt?: string;
    timestampMs?: number;
    thumbnailUrl?: string;
    videoUrl: string;
  }> = [];
  let latestSyncedYtChannelId = 'UCk0VikA7fYKBuoJkI_cOxRg';
  let lastSupabaseFeedPushAt = 0;

  async function pushLiveFeedsToSupabase(forcePush: boolean = false): Promise<void> {
    if (latestSyncedYtVideos.length === 0 && latestSyncedTtVideos.length === 0) return;
    const now = Date.now();
    if (!forcePush && now - lastSupabaseFeedPushAt < 15_000) return;
    lastSupabaseFeedPushAt = now;
    try {
      // 1. Read existing cloud row first so we NEVER overwrite YouTube with [] or wipe older TikTok videos
      let existingYt: typeof latestSyncedYtVideos = [];
      let existingTt: typeof latestSyncedTtVideos = [];
      let existingYtChannelId = latestSyncedYtChannelId;
      try {
        const getRes = await fetchWithTimeout(
          `${parsedTargetOrigin}/rest/v1/notifications?id=eq.libfeed-live-channels&select=id,message`,
          {
            method: 'GET',
            headers: {
              apikey: SUPABASE_DEFAULT_KEY,
              Authorization: `Bearer ${SUPABASE_DEFAULT_KEY}`,
            },
          },
          6_000
        );
        if (getRes.ok) {
          const rows = (await getRes.json()) as Array<{ message?: string }>;
          if (Array.isArray(rows) && rows[0]?.message) {
            const parsed = JSON.parse(String(rows[0].message));
            if (Array.isArray(parsed?.youtubeVideos)) existingYt = parsed.youtubeVideos;
            if (Array.isArray(parsed?.tiktokVideos)) existingTt = parsed.tiktokVideos;
            if (typeof parsed?.youtubeChannelId === 'string' && parsed.youtubeChannelId) {
              existingYtChannelId = parsed.youtubeChannelId;
            }
          }
        }
      } catch {
        // proceed with in-memory data if read fails
      }

      // 2. Merge YouTube videos (fresh first, then existing)
      const ytMap = new Map<string, (typeof latestSyncedYtVideos)[number]>();
      for (const v of [...latestSyncedYtVideos, ...existingYt]) {
        if (v && /^[a-zA-Z0-9_-]{11}$/.test(v.videoId) && !ytMap.has(v.videoId)) {
          ytMap.set(v.videoId, v);
        }
      }

      // 3. Merge TikTok videos (prefer richer titles, preserve older catalog, sort strictly newest-first by Snowflake ID)
      const ttMap = new Map<string, (typeof latestSyncedTtVideos)[number]>();
      for (const v of [...latestSyncedTtVideos, ...existingTt]) {
        if (v && /^\d{15,22}$/.test(v.videoId)) {
          const prev = ttMap.get(v.videoId);
          const isGenericTitle = !v.title || v.title.endsWith('TikTok Video');
          if (!prev) {
            ttMap.set(v.videoId, v);
          } else if (prev.title.endsWith('TikTok Video') && !isGenericTitle) {
            ttMap.set(v.videoId, { ...prev, ...v });
          } else if (!prev.thumbnailUrl && v.thumbnailUrl) {
            ttMap.set(v.videoId, { ...prev, thumbnailUrl: v.thumbnailUrl });
          }
        }
      }
      const mergedTt = Array.from(ttMap.values()).sort((a, b) => {
        try {
          const idA = BigInt(String(a.videoId || '').replace(/\D/g, '') || '0');
          const idB = BigInt(String(b.videoId || '').replace(/\D/g, '') || '0');
          if (idB > idA) return 1;
          if (idB < idA) return -1;
          return 0;
        } catch {
          return (b.timestampMs || 0) - (a.timestampMs || 0);
        }
      });

      const mergedYt = Array.from(ytMap.values());
      if (mergedYt.length === 0 && mergedTt.length === 0) return;

      const expiresMs = now + 365 * 24 * 60 * 60 * 1000;
      const row = {
        id: 'libfeed-live-channels',
        user_id: 'SYSTEM_LIBRARY_CONFIG',
        course_id: 'GLOBAL_LIBRARY',
        course_code: 'LIBRARY_FEED',
        course_title: 'Live Channel Video Feeds',
        post_id: 'LIVE_FEEDS',
        author_name: 'System Sync',
        author_role: 'admin',
        title: 'Live YouTube & TikTok Channel Feeds',
        message: JSON.stringify({
          id: 'libfeed-live-channels',
          youtubeChannelId: latestSyncedYtChannelId || existingYtChannelId,
          youtubeVideos: mergedYt.slice(0, 65),
          tiktokVideos: mergedTt.slice(0, 65),
          updatedAtMs: now,
        }),
        type: 'post',
        is_read: true,
        created_at: new Date(now).toISOString(),
        expires_at: new Date(expiresMs).toISOString(),
      };
      await fetchWithTimeout(
        `${parsedTargetOrigin}/rest/v1/notifications?on_conflict=id`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_DEFAULT_KEY,
            Authorization: `Bearer ${SUPABASE_DEFAULT_KEY}`,
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify([row]),
        },
        8_000
      );
    } catch {
      // ignore background cloud push failure
    }
  }

  app.get('/api/youtube-feed', async (req, res) => {
    try {
      const clientIp =
        (typeof req.headers['x-forwarded-for'] === 'string'
          ? req.headers['x-forwarded-for'].split(',')[0].trim()
          : req.socket.remoteAddress) || 'unknown';
      if (!checkProxyRateLimit(clientIp)) {
        res.status(429).json({ ok: false, videos: [], message: 'Too many requests.' });
        return;
      }

      const rawHandle = String(req.query.handle || '@swanarhacademy').trim();
      const rawChannelId = String(req.query.channelId || '').trim();
      const force = req.query.force === '1';

      // Strict validation to prevent SSRF: only allow valid YouTube handles (@...) or UC... channel IDs
      const cleanHandle = rawHandle.replace(/^https?:\/\/(www\.)?youtube\.com\//i, '').split(/[/?#]/)[0].trim();
      const handlePath = cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle.replace(/^@+/, '')}`;
      const isSwanarhDefault = handlePath.toLowerCase() === '@swanarhacademy';
      const validChannelId = /^UC[a-zA-Z0-9_-]{20,28}$/.test(rawChannelId)
        ? rawChannelId
        : isSwanarhDefault
        ? 'UCk0VikA7fYKBuoJkI_cOxRg'
        : '';
      const cacheKey = `${handlePath.toLowerCase()}:${validChannelId}`;

      const cached = ytFeedCache.get(cacheKey);
      if (!force && cached && Date.now() - cached.fetchedAt < 60 * 1000 && cached.videos.length > 0) {
        res.status(200).json({ ok: true, ...cached });
        return;
      }

      if (!/^@[a-zA-Z0-9._-]{2,60}$/.test(handlePath)) {
        res.status(400).json({ ok: false, message: 'Invalid YouTube handle format.' });
        return;
      }

      const ytHeaders = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg',
      };

      let resolvedChannelId = validChannelId;
      if (!resolvedChannelId) {
        const pageRes = await fetchWithTimeout(`https://www.youtube.com/${handlePath}`, {
          headers: ytHeaders,
        });
        if (pageRes.ok) {
          const html = await pageRes.text();
          const cidMatch =
            html.match(/"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,28})"/) ||
            html.match(/channel_id=(UC[a-zA-Z0-9_-]{20,28})/) ||
            html.match(/"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,28})"/);
          if (cidMatch && cidMatch[1]) {
            resolvedChannelId = cidMatch[1];
          }
        }
      }

      let channelTitle = isSwanarhDefault ? 'SwanArh Academy' : handlePath;
      const videoMap = new Map<
        string,
        {
          videoId: string;
          title: string;
          publishedAt: string;
          thumbnailUrl: string;
          videoUrl: string;
        }
      >();

      // 1. Parse YouTube Atom RSS Feed for latest videos & publish timestamps
      if (resolvedChannelId) {
        try {
          const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(
            resolvedChannelId
          )}`;
          const rssRes = await fetchWithTimeout(rssUrl, { headers: ytHeaders });
          if (rssRes.ok) {
            const xml = await rssRes.text();
            const channelTitleMatch = xml.match(/<title>([^<]+)<\/title>/);
            if (channelTitleMatch && channelTitleMatch[1]) {
              channelTitle = channelTitleMatch[1].trim();
            }

            const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
            let match: RegExpExecArray | null;
            while ((match = entryRegex.exec(xml)) !== null && videoMap.size < 50) {
              const block = match[1];
              const vidMatch = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
              const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
              const pubMatch = block.match(/<published>([^<]+)<\/published>/);
              if (vidMatch && vidMatch[1]) {
                const videoId = vidMatch[1].trim();
                if (/^[a-zA-Z0-9_-]{11}$/.test(videoId) && !videoMap.has(videoId)) {
                  const rawTitle = (titleMatch ? titleMatch[1] : 'YouTube Video')
                    .replace(/&amp;/g, '&')
                    .replace(/&quot;/g, '"')
                    .replace(/&#39;/g, "'")
                    .replace(/&lt;/g, '<')
                    .replace(/&gt;/g, '>')
                    .trim();
                  const publishedAt = pubMatch ? pubMatch[1].trim() : new Date().toISOString();
                  ytVideoTitleCache.set(videoId, rawTitle);
                  videoMap.set(videoId, {
                    videoId,
                    title: rawTitle,
                    publishedAt,
                    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                    videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
                  });
                }
              }
            }
          }
        } catch {
          // continue to channel page scraping
        }
      }

      // 2. Also scrape /videos and /shorts tabs to discover full channel catalog beyond the 15-item RSS limit
      const extraIds: string[] = [];
      for (const tab of ['videos', 'shorts']) {
        try {
          const tabRes = await fetchWithTimeout(`https://www.youtube.com/${handlePath}/${tab}`, {
            headers: ytHeaders,
          });
          if (!tabRes.ok) continue;
          const html = await tabRes.text();
          if (!resolvedChannelId) {
            const cidMatch =
              html.match(/"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,28})"/) ||
              html.match(/"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,28})"/);
            if (cidMatch && cidMatch[1]) {
              resolvedChannelId = cidMatch[1];
            }
          }
          const vidRegex = /"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/g;
          let vm: RegExpExecArray | null;
          while ((vm = vidRegex.exec(html)) !== null) {
            const vid = vm[1];
            if (!videoMap.has(vid) && !extraIds.includes(vid) && videoMap.size + extraIds.length < 40) {
              extraIds.push(vid);
            }
          }
        } catch {
          // ignore tab fetch error
        }
      }

      if (extraIds.length > 0) {
        const resolvedExtras = await Promise.all(
          extraIds.map(async (vid) => {
            let title = ytVideoTitleCache.get(vid) || '';
            if (!title) {
              try {
                const oRes = await fetchWithTimeout(
                  `https://www.youtube.com/oembed?url=${encodeURIComponent(
                    `https://www.youtube.com/watch?v=${vid}`
                  )}&format=json`
                );
                if (oRes.ok) {
                  const oData = (await oRes.json()) as { title?: string };
                  if (oData.title) {
                    title = String(oData.title).trim();
                    ytVideoTitleCache.set(vid, title);
                  }
                }
              } catch {
                // ignore oembed failure
              }
            }
            return {
              videoId: vid,
              title: title || `${channelTitle} — သင်ခန်းစာ ဗီဒီယို`,
              publishedAt: 'SwanArh Academy',
              thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              videoUrl: `https://www.youtube.com/watch?v=${vid}`,
            };
          })
        );
        for (const item of resolvedExtras) {
          if (!videoMap.has(item.videoId)) {
            videoMap.set(item.videoId, item);
          }
        }
      }

      const videos = Array.from(videoMap.values());
      const payload = {
        channelId: resolvedChannelId || (isSwanarhDefault ? 'UCk0VikA7fYKBuoJkI_cOxRg' : ''),
        channelTitle,
        videos,
        fetchedAt: Date.now(),
      };
      if (videos.length > 0) {
        ytFeedCache.set(cacheKey, payload);
        if (isSwanarhDefault) {
          latestSyncedYtVideos = videos;
          latestSyncedYtChannelId = payload.channelId || latestSyncedYtChannelId;
          pushLiveFeedsToSupabase(force).catch(() => {});
        }
      }
      res.status(200).json({ ok: videos.length > 0, ...payload });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(200).json({ ok: false, videos: [], message: msg });
    }
  });

  // Helper to decode exact Unix timestamp (ms) from 64-bit TikTok Snowflake video ID
  function getTikTokVideoTimestampMs(videoId: string): number {
    try {
      const clean = String(videoId || '').replace(/\D/g, '');
      if (clean.length < 15) return 0;
      const sec = Number(BigInt(clean) >> 32n);
      if (sec > 1400000000 && sec < 4000000000) {
        return sec * 1000;
      }
      return 0;
    } catch {
      return 0;
    }
  }

  // Live TikTok Creator Feed Resolver (discovers video IDs & metadata from @dr..si.thu.aung.s automatically)
  const ttFeedCache = new Map<
    string,
    {
      handle: string;
      videos: Array<{
        videoId: string;
        title: string;
        publishedAt?: string;
        timestampMs?: number;
        thumbnailUrl?: string;
        videoUrl: string;
      }>;
      fetchedAt: number;
    }
  >();

  app.get('/api/tiktok-feed', async (req, res) => {
    try {
      const clientIp =
        (typeof req.headers['x-forwarded-for'] === 'string'
          ? req.headers['x-forwarded-for'].split(',')[0].trim()
          : req.socket.remoteAddress) || 'unknown';
      if (!checkProxyRateLimit(clientIp)) {
        res.status(429).json({ ok: false, videos: [], message: 'Too many requests.' });
        return;
      }

      const rawHandle = String(req.query.handle || 'dr..si.thu.aung.s').trim();
      const force = req.query.force === '1';
      const cleanHandle = rawHandle
        .replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, '')
        .split(/[/?#]/)[0]
        .replace(/^@+/, '')
        .trim();

      if (!/^[a-zA-Z0-9._-]{2,60}$/.test(cleanHandle)) {
        res.status(400).json({ ok: false, videos: [], message: 'Invalid TikTok handle.' });
        return;
      }

      const cached = ttFeedCache.get(cleanHandle);
      if (!force && cached && Date.now() - cached.fetchedAt < 45 * 1000) {
        res.status(200).json({ ok: true, ...cached });
        return;
      }

      const videos: Array<{
        videoId: string;
        title: string;
        publishedAt?: string;
        timestampMs?: number;
        thumbnailUrl?: string;
        videoUrl: string;
      }> = [];
      const seenIds = new Set<string>();

      const endpoints = [
        `https://www.tiktok.com/embed/@${cleanHandle}`,
        `https://www.tiktok.com/@${cleanHandle}`,
      ];

      for (const ep of endpoints) {
        try {
          const resp = await fetchWithTimeout(ep, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9',
              'Cache-Control': 'no-cache',
            },
          });
          if (!resp.ok) continue;
          const html = await resp.text();

          // 1. Parse structured __FRONTITY_CONNECT_STATE__ from TikTok embed page (includes full Myanmar descriptions & cover images)
          const frontityMatch = html.match(
            /<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/i
          );
          if (frontityMatch && frontityMatch[1]) {
            try {
              const stateObj = JSON.parse(frontityMatch[1]);
              const dataMap = stateObj?.source?.data || {};
              for (const k of Object.keys(dataMap)) {
                const vList = dataMap[k]?.videoList;
                if (Array.isArray(vList)) {
                  vList.forEach((v: Record<string, unknown>, idx: number) => {
                    const vid = String(v?.id || '').replace(/\D/g, '');
                    if (vid.length >= 17 && vid.length <= 21 && !seenIds.has(vid)) {
                      seenIds.add(vid);
                      const rawDesc = String(v?.desc || '')
                        .replace(/\s+/g, ' ')
                        .trim();
                      const cleanTitle = rawDesc
                        ? rawDesc.slice(0, 160)
                        : `Dr. Si Thu Aung (@${cleanHandle}) TikTok Video #${idx + 1}`;
                      const cover =
                        typeof v?.coverUrl === 'string' && v.coverUrl
                          ? v.coverUrl
                          : typeof v?.originCoverUrl === 'string' && v.originCoverUrl
                          ? v.originCoverUrl
                          : undefined;
                      const tsMs = getTikTokVideoTimestampMs(vid);
                      videos.push({
                        videoId: vid,
                        title: cleanTitle,
                        timestampMs: tsMs || undefined,
                        publishedAt: tsMs
                          ? new Date(tsMs).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : undefined,
                        thumbnailUrl: cover,
                        videoUrl: `https://www.tiktok.com/@${cleanHandle}/video/${vid}`,
                      });
                    }
                  });
                }
              }
            } catch {
              // fallback to regex extraction below
            }
          }

          // 2. Also parse __UNIVERSAL_DATA_FOR_REHYDRATION__ or SIGI_STATE if present
          for (const scriptId of ['__UNIVERSAL_DATA_FOR_REHYDRATION__', 'SIGI_STATE']) {
            const sMatch = html.match(
              new RegExp(`<script id="${scriptId}"[^>]*>([\\s\\S]*?)<\\/script>`, 'i')
            );
            if (!sMatch || !sMatch[1]) continue;
            try {
              const obj = JSON.parse(sMatch[1]);
              const itemModule =
                obj?.ItemModule ||
                obj?.__DEFAULT_SCOPE__?.['webapp.user-detail']?.itemList ||
                null;
              const items: Array<Record<string, unknown>> = Array.isArray(itemModule)
                ? itemModule
                : itemModule && typeof itemModule === 'object'
                ? (Object.values(itemModule) as Array<Record<string, unknown>>)
                : [];
              items.forEach((v) => {
                const vid = String(v?.id || '').replace(/\D/g, '');
                if (vid.length >= 17 && vid.length <= 21 && !seenIds.has(vid)) {
                  seenIds.add(vid);
                  const rawDesc = String(v?.desc || '')
                    .replace(/\s+/g, ' ')
                    .trim();
                  const tsMs = getTikTokVideoTimestampMs(vid);
                  videos.push({
                    videoId: vid,
                    title: rawDesc
                      ? rawDesc.slice(0, 160)
                      : `Dr. Si Thu Aung (@${cleanHandle}) TikTok Video`,
                    timestampMs: tsMs || undefined,
                    publishedAt: tsMs
                      ? new Date(tsMs).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : undefined,
                    videoUrl: `https://www.tiktok.com/@${cleanHandle}/video/${vid}`,
                  });
                }
              });
            } catch {
              // continue to regex extraction
            }
          }

          // 3. Fallback regex extraction for any additional video IDs
          const idMatches = html.match(/\/video\/(\d{17,21})/g) || [];
          for (const raw of idMatches) {
            const digits = raw.replace(/\D/g, '');
            if (digits.length >= 17 && digits.length <= 21 && !seenIds.has(digits)) {
              seenIds.add(digits);
            }
          }
        } catch {
          // ignore endpoint error
        }
      }

      const existingIds = new Set(videos.map((v) => v.videoId));
      const remainingIds = Array.from(seenIds)
        .filter((id) => !existingIds.has(id))
        .slice(0, 18);

      await Promise.all(
        remainingIds.map(async (vid) => {
          const vUrl = `https://www.tiktok.com/@${cleanHandle}/video/${vid}`;
          const tsMs = getTikTokVideoTimestampMs(vid);
          const pubDate = tsMs
            ? new Date(tsMs).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })
            : undefined;
          try {
            const oeRes = await fetchWithTimeout(
              `https://www.tiktok.com/oembed?url=${encodeURIComponent(vUrl)}`
            );
            if (oeRes.ok) {
              const oe = (await oeRes.json()) as {
                title?: string;
                thumbnail_url?: string;
              };
              if (oe.title || oe.thumbnail_url) {
                videos.push({
                  videoId: vid,
                  title: oe.title || `Dr. Si Thu Aung (@${cleanHandle}) TikTok Video`,
                  timestampMs: tsMs || undefined,
                  publishedAt: pubDate,
                  thumbnailUrl: oe.thumbnail_url,
                  videoUrl: vUrl,
                });
                return;
              }
            }
          } catch {
            // fallback
          }
          videos.push({
            videoId: vid,
            title: `Dr. Si Thu Aung (@${cleanHandle}) TikTok Video`,
            timestampMs: tsMs || undefined,
            publishedAt: pubDate,
            videoUrl: vUrl,
          });
        })
      );

      // Sort strictly by Snowflake videoId descending (newest uploaded video first, so older pinned videos don't hide brand-new uploads)
      videos.sort((a, b) => {
        try {
          const idA = BigInt(a.videoId.replace(/\D/g, '') || '0');
          const idB = BigInt(b.videoId.replace(/\D/g, '') || '0');
          if (idB > idA) return 1;
          if (idB < idA) return -1;
          return 0;
        } catch {
          return (b.timestampMs || 0) - (a.timestampMs || 0);
        }
      });

      const payload = {
        handle: cleanHandle,
        videos,
        fetchedAt: Date.now(),
      };
      if (videos.length > 0) {
        ttFeedCache.set(cleanHandle, payload);
        if (cleanHandle.toLowerCase() === 'dr..si.thu.aung.s') {
          latestSyncedTtVideos = videos;
          if (force) {
            await pushLiveFeedsToSupabase(true);
          } else {
            pushLiveFeedsToSupabase(false).catch(() => {});
          }
        }
      }
      res.status(200).json({ ok: videos.length > 0, ...payload });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(200).json({ ok: false, videos: [], message: msg });
    }
  });

  // Resolve any YouTube or TikTok Video Link (including mobile vt.tiktok.com / vm.tiktok.com short links)
  app.get('/api/resolve-video-link', async (req, res) => {
    try {
      const clientIp =
        (typeof req.headers['x-forwarded-for'] === 'string'
          ? req.headers['x-forwarded-for'].split(',')[0].trim()
          : req.socket.remoteAddress) || 'unknown';
      if (!checkProxyRateLimit(clientIp)) {
        res.status(429).json({ ok: false, message: 'Too many requests.' });
        return;
      }

      const rawUrl = String(req.query.url || '').trim();
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        res.status(400).json({ ok: false, message: 'Invalid video URL.' });
        return;
      }
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      const isTikTokHost =
        host === 'tiktok.com' ||
        host.endsWith('.tiktok.com');
      const isYouTubeHost =
        host === 'youtube.com' ||
        host.endsWith('.youtube.com') ||
        host === 'youtu.be';

      if (!isTikTokHost && !isYouTubeHost) {
        res.status(400).json({ ok: false, message: 'Only YouTube and TikTok URLs are supported.' });
        return;
      }

      let finalUrl = parsed.toString();
      if (isTikTokHost && !/\/video\/\d{15,22}/.test(finalUrl)) {
        try {
          let currentHopUrl = finalUrl;
          for (let hop = 0; hop < 3; hop++) {
            const redirRes = await fetchWithTimeout(currentHopUrl, {
              method: 'GET',
              redirect: 'manual',
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              },
            });
            const loc = redirRes.headers.get('location');
            if (!loc || redirRes.status < 300 || redirRes.status >= 400) {
              break;
            }
            const nextParsed = new URL(loc, currentHopUrl);
            const nextHost = nextParsed.hostname.toLowerCase();
            if (
              nextParsed.protocol !== 'https:' ||
              (nextHost !== 'tiktok.com' && !nextHost.endsWith('.tiktok.com'))
            ) {
              break;
            }
            currentHopUrl = nextParsed.toString();
            finalUrl = currentHopUrl;
            if (/\/video\/\d{15,22}/.test(finalUrl)) {
              break;
            }
          }
        } catch {
          // ignore redirect error
        }
      }

      if (isTikTokHost) {
        const m = finalUrl.match(/\/video\/(\d{15,22})/) || finalUrl.match(/\/v\/(\d{15,22})/);
        let videoId = m && m[1] ? m[1] : '';
        let title = '';
        let thumbnailUrl = '';
        let authorName = 'Dr. Si Thu Aung';
        try {
          const oeRes = await fetchWithTimeout(
            `https://www.tiktok.com/oembed?url=${encodeURIComponent(finalUrl)}`
          );
          if (oeRes.ok) {
            const oe = (await oeRes.json()) as {
              title?: string;
              thumbnail_url?: string;
              author_name?: string;
              embed_product_id?: string;
            };
            if (oe.title) title = String(oe.title).trim();
            if (oe.thumbnail_url) thumbnailUrl = String(oe.thumbnail_url).trim();
            if (oe.author_name) authorName = String(oe.author_name).trim();
            if (!videoId && oe.embed_product_id && /^\d{15,22}$/.test(oe.embed_product_id)) {
              videoId = oe.embed_product_id;
            }
          }
        } catch {
          // ignore
        }
        if (!videoId) {
          res.status(200).json({ ok: false, message: 'Could not extract TikTok video ID.' });
          return;
        }
        const tsMs = getTikTokVideoTimestampMs(videoId);
        const publishedAt = tsMs
          ? new Date(tsMs).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : undefined;
        res.status(200).json({
          ok: true,
          platform: 'tiktok',
          videoId,
          title: title || 'Dr. Si Thu Aung (@dr..si.thu.aung.s) TikTok သင်ခန်းစာ',
          authorName,
          thumbnailUrl: thumbnailUrl || undefined,
          timestampMs: tsMs || undefined,
          publishedAt,
          videoUrl: `https://www.tiktok.com/@dr..si.thu.aung.s/video/${videoId}`,
        });
        return;
      }

      // YouTube resolution
      const ytPatterns = [
        /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/i,
        /[?&]v=([a-zA-Z0-9_-]{11})/i,
      ];
      let ytId = '';
      for (const p of ytPatterns) {
        const m = finalUrl.match(p);
        if (m && m[1]) {
          ytId = m[1];
          break;
        }
      }
      if (!ytId) {
        res.status(200).json({ ok: false, message: 'Could not extract YouTube video ID.' });
        return;
      }
      let ytTitle = ytVideoTitleCache.get(ytId) || '';
      let authorName = 'SwanArh Academy';
      try {
        const oeRes = await fetchWithTimeout(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(
            `https://www.youtube.com/watch?v=${ytId}`
          )}&format=json`
        );
        if (oeRes.ok) {
          const oe = (await oeRes.json()) as { title?: string; author_name?: string };
          if (oe.title) {
            ytTitle = String(oe.title).trim();
            ytVideoTitleCache.set(ytId, ytTitle);
          }
          if (oe.author_name) authorName = String(oe.author_name).trim();
        }
      } catch {
        // ignore
      }
      res.status(200).json({
        ok: true,
        platform: 'youtube',
        videoId: ytId,
        title: ytTitle || 'SwanArh Academy YouTube သင်ခန်းစာ',
        authorName,
        publishedAt: new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }),
        thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        videoUrl: `https://www.youtube.com/watch?v=${ytId}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(200).json({ ok: false, message: msg });
    }
  });

  // Hardened /api/sb-proxy reverse proxy with strict SSRF & path validation
  app.use(
    '/api/sb-proxy',
    express.raw({ type: '*/*', limit: '50mb' }),
    async (req, res) => {
      try {
        const clientIp =
          (typeof req.headers['x-forwarded-for'] === 'string'
            ? req.headers['x-forwarded-for'].split(',')[0].trim()
            : req.socket.remoteAddress) || 'unknown';

        if (!checkProxyRateLimit(clientIp)) {
          res.status(429).json({
            message: 'Too many requests. Please wait a moment and try again.',
          });
          return;
        }

        const rawSub = req.originalUrl.replace(/^\/api\/sb-proxy/, '') || '/';
        const normalizedSub = rawSub.startsWith('/') ? rawSub : `/${rawSub}`;

        if (!isAllowedSupabaseSubPath(normalizedSub)) {
          res.status(403).json({
            message: 'Forbidden proxy path.',
          });
          return;
        }

        const customOriginHeader = req.headers['x-supabase-target-origin'];
        let activeTargetOrigin = parsedTargetOrigin;
        if (
          typeof customOriginHeader === 'string' &&
          /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(customOriginHeader.trim()) &&
          !customOriginHeader.toLowerCase().includes('wxfassadxuxfvywvnlxs')
        ) {
          activeTargetOrigin = new URL(customOriginHeader.trim()).origin;
        }

        const targetUrl = new URL(normalizedSub, activeTargetOrigin);
        if (
          targetUrl.origin !== activeTargetOrigin ||
          !isAllowedSupabaseSubPath(targetUrl.pathname)
        ) {
          res.status(403).json({
            message: 'Invalid target origin or path.',
          });
          return;
        }

        const forwardHeaders = new Headers();
        const allowedIncomingHeaders = [
          'accept',
          'accept-profile',
          'authorization',
          'apikey',
          'content-profile',
          'content-type',
          'prefer',
          'range',
          'x-client-info',
          'x-supabase-api-version',
          'x-session-token',
        ];

        for (const h of allowedIncomingHeaders) {
          const val = req.headers[h];
          if (typeof val === 'string' && val.length > 0) {
            if (
              (h === 'apikey' || h === 'authorization') &&
              (val.includes('mhYrcHRIdU') ||
                val.includes('PoZ2FWjuW1D2qEk39zlWow') ||
                val.includes('sb_secret_'))
            ) {
              continue;
            }
            forwardHeaders.set(h, val);
          }
        }

        // Only attach default server key if proxying to the default project origin
        if (activeTargetOrigin === parsedTargetOrigin) {
          if (!forwardHeaders.has('apikey')) {
            forwardHeaders.set('apikey', SUPABASE_DEFAULT_KEY);
          }
          if (!forwardHeaders.has('authorization')) {
            forwardHeaders.set('authorization', `Bearer ${SUPABASE_DEFAULT_KEY}`);
          }
        }

        const hasBody =
          req.method !== 'GET' &&
          req.method !== 'HEAD' &&
          req.body &&
          Buffer.isBuffer(req.body) &&
          req.body.length > 0;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15_000);

        try {
          const upstreamRes = await fetch(targetUrl.toString(), {
            method: req.method,
            headers: forwardHeaders,
            body: hasBody ? new Uint8Array(req.body) : undefined,
            signal: controller.signal,
          });

          // If Edge Function is not yet deployed via Supabase CLI (returns 404), execute server-side in Express
          if (
            upstreamRes.status === 404 &&
            req.method === 'POST' &&
            (targetUrl.pathname === '/functions/v1/classroom-login' ||
              targetUrl.pathname === '/functions/v1/classroom-admin')
          ) {
            const serviceKey =
              process.env.SUPABASE_SERVICE_ROLE_KEY ||
              forwardHeaders.get('apikey') ||
              SUPABASE_DEFAULT_KEY;
            const sbRestHeaders = {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            };
            const bodyJson = hasBody ? JSON.parse(req.body.toString('utf8')) : {};

            if (targetUrl.pathname === '/functions/v1/classroom-login') {
              const rawId = String(bodyJson.identifier || '').trim();
              const rawPwd = String(bodyJson.password || '').trim();
              const expectedRole = bodyJson.expectedRole
                ? String(bodyJson.expectedRole).trim()
                : undefined;
              const deviceId = String(bodyJson.deviceId || 'dev_browser').trim();
              const forceTakeover = Boolean(bodyJson.forceTakeover);
              const compactId = rawId
                .normalize('NFC')
                .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
                .replace(/^@+/, '')
                .replace(/[,()"'\\]/g, '')
                .replace(/\s+/g, '')
                .toLowerCase();

              if (!compactId || !rawPwd) {
                res.status(200).json({
                  user: null,
                  error: 'Username သို့မဟုတ် Email နှင့် Password ပြည့်စုံစွာ ရိုက်ထည့်ပေးပါ။',
                });
                return;
              }
              const isEmail = compactId.includes('@');
              const localPart = isEmail ? compactId.split('@')[0].trim() : compactId;
              const orFilter = isEmail
                ? `email.ilike.*${compactId}*,username.ilike.*${localPart}*,title.ilike.*||USR:${localPart}*`
                : `username.ilike.*${compactId}*,title.ilike.*||USR:${compactId}*,email.ilike.*${compactId}@*`;

              const profRes = await fetch(
                `${activeTargetOrigin}/rest/v1/profiles?select=*&or=(${encodeURIComponent(orFilter)})&limit=25`,
                { headers: sbRestHeaders }
              );
              const rows = profRes.ok ? ((await profRes.json()) as Record<string, unknown>[]) : [];
              const candidates = Array.isArray(rows)
                ? rows.filter((r) => {
                    const t = String(r.title || '');
                    const usrMarker = t.includes('||USR:')
                      ? t.split('||USR:')[1].split('||')[0].trim().toLowerCase()
                      : '';
                    const em = String(r.email || '').trim().toLowerCase();
                    const emLocal = em.includes('@') ? em.split('@')[0].trim() : '';
                    const un = String(r.username || '').trim().toLowerCase() || usrMarker || emLocal;
                    return isEmail
                      ? em === compactId || un === localPart || emLocal === localPart
                      : un === compactId || emLocal === compactId || em === compactId;
                  })
                : [];

              let matchedRow: Record<string, unknown> | null = null;
              for (const cand of candidates) {
                const cRole = (String(cand.role || 'student') as 'admin' | 'co_admin' | 'student');
                const rawT = String(cand.title || '');
                const pwdEnc = rawT.includes('||PWD_ENC:')
                  ? rawT.split('||PWD_ENC:')[1].split('||')[0].trim()
                  : '';
                const storedPwd = String(cand.password || '').trim() || pwdEnc;
                if (verifyPassword(rawPwd, storedPwd, cRole)) {
                  matchedRow = cand;
                  break;
                }
              }

              if (!matchedRow) {
                res.status(200).json({
                  user: null,
                  error:
                    'Username သို့မဟုတ် Email နှင့် Password မှားယွင်းနေပါသည်။ ကျေးဇူးပြု၍ ပြန်လည်စစ်ဆေးပြီး ဝင်ရောက်ပါ။',
                });
                return;
              }

              const actualRole = String(matchedRow.role || 'student');
              if (expectedRole && actualRole !== expectedRole) {
                res.status(200).json({
                  user: null,
                  error: `🚫 ဝင်ရောက်ခွင့် မပြုပါ: ဤအကောင့်သည် ${actualRole.toUpperCase()} အကောင့် ဖြစ်ပါသည်။`,
                });
                return;
              }

              const rawTitle = String(matchedRow.title || '');
              const rulesAccepted =
                Boolean(matchedRow.rules_accepted) || rawTitle.includes('||RULES_OK:');
              const rulesAcceptedAt = rawTitle.includes('||RULES_OK:')
                ? rawTitle.split('||RULES_OK:')[1].split('||')[0].trim()
                : undefined;
              const mustChangePwd = rawTitle.includes('||MUST_CHG_PWD:1');
              const pwdChangedAt =
                rawTitle.includes('||MUST_CHG_PWD:0~')
                  ? rawTitle.split('||MUST_CHG_PWD:0~')[1].split('||')[0].trim()
                  : undefined;
              let existingDevId = '';
              if (rawTitle.includes('||DEV_SES:')) {
                existingDevId = rawTitle.split('||DEV_SES:')[1].split('||')[0].split('~')[0].trim();
              }

              if (
                actualRole === 'student' &&
                rulesAccepted &&
                !mustChangePwd &&
                existingDevId &&
                existingDevId !== 'LOGGED_OUT' &&
                existingDevId !== deviceId &&
                !forceTakeover
              ) {
                res.status(200).json({
                  user: null,
                  deviceLocked: true,
                  error:
                    'ဤကျောင်းသားအကောင့်သည် အခြားစက် (Device) တစ်ခုတွင် လက်ရှိ Login ဝင်ရောက်သုံးစွဲနေပါသည်။ ကျောင်းသားအကောင့်တစ်ခုလျှင် စက်တစ်ခုတည်းသာ (1 Student Account = 1 Device Only) အသုံးပြုခွင့်ရှိပါသည်။',
                });
                return;
              }

              const sessionToken = `ses_${crypto.randomUUID().replace(/-/g, '')}_${crypto.randomBytes(16).toString('hex')}`;
              const nowMs = Date.now();
              const userId = String(matchedRow.id);

              // Try saving in public.user_sessions table if created
              try {
                await fetch(`${activeTargetOrigin}/rest/v1/user_sessions`, {
                  method: 'POST',
                  headers: { ...sbRestHeaders, Prefer: 'resolution=merge-duplicates' },
                  body: JSON.stringify([
                    {
                      token: sessionToken,
                      user_id: userId,
                      role: actualRole,
                      device_id: deviceId,
                      created_at: new Date(nowMs).toISOString(),
                      expires_at: new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString(),
                    },
                  ]),
                });
              } catch {
                // ignore if table not yet created
              }

              const cleanBaseTitle =
                rawTitle
                  .split('||RULES_OK:')[0]
                  .split('||DEV_SES:')[0]
                  .split('||USR:')[0]
                  .split('||MUST_CHG_PWD:')[0]
                  .split('||PWD_ENC:')[0]
                  .trim() || undefined;

              const rawEm = String(matchedRow.email || '').trim().toLowerCase();
              const emLocal = rawEm.includes('@') ? rawEm.split('@')[0].trim() : '';
              const usrMarker = rawTitle.includes('||USR:')
                ? rawTitle.split('||USR:')[1].split('||')[0].trim().toLowerCase()
                : '';
              const resolvedUsername =
                String(matchedRow.username || '').trim().toLowerCase() ||
                usrMarker ||
                emLocal ||
                'user';

              res.status(200).json({
                user: {
                  id: userId,
                  name: String(matchedRow.name || 'User'),
                  username: resolvedUsername,
                  email: rawEm || `${resolvedUsername}@swanarh.edu`,
                  role: actualRole,
                  phone: String(matchedRow.phone || ''),
                  avatar: actualRole === 'admin' ? String(matchedRow.avatar || '') : '',
                  title: cleanBaseTitle,
                  gender: matchedRow.gender ? String(matchedRow.gender) : undefined,
                  address: matchedRow.address ? String(matchedRow.address) : undefined,
                  rulesAccepted,
                  rulesAcceptedAt,
                  mustChangePassword: mustChangePwd,
                  passwordChangedAt: pwdChangedAt,
                  activeDeviceId: actualRole === 'student' ? deviceId : existingDevId || undefined,
                  activeSessionToken: sessionToken,
                  sessionUpdatedAtMs: nowMs,
                },
                sessionToken,
              });
              return;
            }
          }

          res.status(upstreamRes.status);

          const passthroughResponseHeaders = [
            'content-type',
            'content-range',
            'range-unit',
            'x-total-count',
            'content-location',
            'preference-applied',
          ];
          for (const h of passthroughResponseHeaders) {
            const val = upstreamRes.headers.get(h);
            if (val) {
              res.setHeader(h, val);
            }
          }

          const arrayBuf = await upstreamRes.arrayBuffer();
          res.send(Buffer.from(arrayBuf));
        } finally {
          clearTimeout(timeout);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(502).json({
          message: `Global Relay Proxy Error: ${msg}`,
        });
      }
    }
  );

  // Reject any unknown /api/* route with JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'API route not found.' });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SwanArh Global VPN-Free Classroom Server listening on http://0.0.0.0:${PORT}`);

    // Automatic background sync for official TikTok & YouTube channels into Supabase
    const runBackgroundChannelFeedSync = async () => {
      try {
        await Promise.allSettled([
          fetchWithTimeout(
            `http://127.0.0.1:${PORT}/api/tiktok-feed?handle=dr..si.thu.aung.s&force=1`,
            {},
            15_000
          ),
          fetchWithTimeout(
            `http://127.0.0.1:${PORT}/api/youtube-feed?handle=@swanarhacademy&force=1`,
            {},
            15_000
          ),
        ]);
      } catch {
        // ignore transient network errors
      }
    };

    setTimeout(() => {
      runBackgroundChannelFeedSync().catch(() => {});
    }, 3_000);
    setInterval(() => {
      runBackgroundChannelFeedSync().catch(() => {});
    }, 15 * 60 * 1000);
  });
}

startServer();
