// Automated Live Channel Feed Sync Script (TikTok @dr..si.thu.aung.s & YouTube @swanarhacademy -> Supabase)
// Used by `.github/workflows/sync-channel-feeds.yml` to keep static GitHub Pages & all student devices automatically updated.

const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  ''
).trim();

const TIKTOK_HANDLE = 'dr..si.thu.aung.s';
const YOUTUBE_CHANNEL_ID = 'UCk0VikA7fYKBuoJkI_cOxRg';

function decodeTikTokTimestampMs(videoId) {
  try {
    const clean = String(videoId || '').replace(/\D/g, '');
    if (clean.length < 15) return 0;
    const sec = Number(BigInt(clean) >> 32n);
    if (sec > 1400000000 && sec < 4000000000) return sec * 1000;
    return 0;
  } catch {
    return 0;
  }
}

function formatDate(tsMs) {
  if (!tsMs) return undefined;
  return new Date(tsMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

async function fetchLiveTikTokVideos(handle) {
  const videos = [];
  const seen = new Set();
  const res = await fetch(`https://www.tiktok.com/embed/@${encodeURIComponent(handle)}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
      'Cache-Control': 'no-cache',
    },
  });
  if (!res.ok) return videos;
  const html = await res.text();

  const frontityMatch = html.match(
    /<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/i
  );
  if (frontityMatch && frontityMatch[1]) {
    try {
      const stateObj = JSON.parse(frontityMatch[1]);
      const dataMap = stateObj?.source?.data || {};
      for (const k of Object.keys(dataMap)) {
        const vList = dataMap[k]?.videoList;
        if (!Array.isArray(vList)) continue;
        vList.forEach((v, idx) => {
          const vid = String(v?.id || '').replace(/\D/g, '');
          if (vid.length >= 17 && vid.length <= 21 && !seen.has(vid)) {
            seen.add(vid);
            const rawDesc = String(v?.desc || '')
              .replace(/\s+/g, ' ')
              .trim();
            const tsMs = decodeTikTokTimestampMs(vid);
            videos.push({
              videoId: vid,
              title: rawDesc ? rawDesc.slice(0, 160) : `Dr. Si Thu Aung (@${handle}) TikTok Video #${idx + 1}`,
              timestampMs: tsMs || undefined,
              publishedAt: formatDate(tsMs),
              thumbnailUrl:
                (typeof v?.coverUrl === 'string' && v.coverUrl) ||
                (typeof v?.originCoverUrl === 'string' && v.originCoverUrl) ||
                undefined,
              videoUrl: `https://www.tiktok.com/@${handle}/video/${vid}`,
            });
          }
        });
      }
    } catch {
      // ignore parse error
    }
  }

  return videos;
}

async function fetchLiveYouTubeVideos(channelId) {
  const videos = [];
  const seen = new Set();
  const rssRes = await fetch(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
    }
  );
  if (!rssRes.ok) return videos;
  const xml = await rssRes.text();
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let match;
  while ((match = entryRegex.exec(xml)) !== null && videos.length < 40) {
    const block = match[1];
    const vidMatch = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
    const pubMatch = block.match(/<published>([^<]+)<\/published>/);
    if (!vidMatch || !vidMatch[1]) continue;
    const videoId = vidMatch[1].trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);
    const title = (titleMatch ? titleMatch[1] : 'SwanArh Academy Video')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();
    videos.push({
      videoId,
      title,
      publishedAt: pubMatch ? pubMatch[1].trim() : new Date().toISOString(),
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
    });
  }
  return videos;
}

async function main() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables.');
    process.exit(1);
  }

  const [freshTt, freshYt] = await Promise.all([
    fetchLiveTikTokVideos(TIKTOK_HANDLE).catch(() => []),
    fetchLiveYouTubeVideos(YOUTUBE_CHANNEL_ID).catch(() => []),
  ]);

  if (freshTt.length === 0 && freshYt.length === 0) {
    console.log('No videos discovered in this run; keeping existing Supabase data unchanged.');
    return;
  }

  // Read existing cloud row to preserve older catalog
  let existingYt = [];
  let existingTt = [];
  const getRes = await fetch(
    `${SUPABASE_URL}/rest/v1/notifications?id=eq.libfeed-live-channels&select=id,message`,
    {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
    }
  );
  if (getRes.ok) {
    const rows = await getRes.json();
    if (Array.isArray(rows) && rows[0]?.message) {
      try {
        const parsed = JSON.parse(String(rows[0].message));
        if (Array.isArray(parsed?.youtubeVideos)) existingYt = parsed.youtubeVideos;
        if (Array.isArray(parsed?.tiktokVideos)) existingTt = parsed.tiktokVideos;
      } catch {
        // ignore
      }
    }
  }

  const ytMap = new Map();
  for (const v of [...freshYt, ...existingYt]) {
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v.videoId) && !ytMap.has(v.videoId)) {
      ytMap.set(v.videoId, v);
    }
  }

  const ttMap = new Map();
  for (const v of [...freshTt, ...existingTt]) {
    if (v && /^\d{15,22}$/.test(v.videoId)) {
      const prev = ttMap.get(v.videoId);
      const isGeneric = !v.title || v.title.endsWith('TikTok Video');
      if (!prev || (prev.title.endsWith('TikTok Video') && !isGeneric)) {
        ttMap.set(v.videoId, v);
      }
    }
  }

  const mergedTt = Array.from(ttMap.values()).sort((a, b) => {
    try {
      const idA = BigInt(String(a.videoId || '').replace(/\D/g, '') || '0');
      const idB = BigInt(String(b.videoId || '').replace(/\D/g, '') || '0');
      return idB > idA ? 1 : idB < idA ? -1 : 0;
    } catch {
      return 0;
    }
  });

  const mergedYt = Array.from(ytMap.values());
  const now = Date.now();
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
      youtubeChannelId: YOUTUBE_CHANNEL_ID,
      youtubeVideos: mergedYt.slice(0, 65),
      tiktokVideos: mergedTt.slice(0, 65),
      updatedAtMs: now,
    }),
    type: 'post',
    is_read: true,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + 3650 * 24 * 60 * 60 * 1000).toISOString(),
  };

  const upsertRes = await fetch(`${SUPABASE_URL}/rest/v1/notifications?on_conflict=id`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify([row]),
  });

  if (!upsertRes.ok) {
    console.error('Supabase upsert failed:', upsertRes.status, await upsertRes.text());
    process.exit(1);
  }

  console.log(
    `Synced successfully! YouTube: ${mergedYt.length} videos, TikTok: ${mergedTt.length} videos (newest TikTok: ${mergedTt[0]?.videoId} / ${mergedTt[0]?.publishedAt}).`
  );
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
