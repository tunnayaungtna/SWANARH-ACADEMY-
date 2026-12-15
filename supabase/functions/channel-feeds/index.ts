// Supabase Edge Function: supabase/functions/channel-feeds/index.ts
// Deploy with: supabase functions deploy channel-feeds --no-verify-jwt
// Enables real-time TikTok & YouTube channel feed discovery even from static GitHub Pages.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

function decodeTikTokTimestampMs(videoId: string): number {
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

function formatDate(tsMs: number): string | undefined {
  if (!tsMs) return undefined;
  return new Date(tsMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    let platform = 'tiktok';
    let rawHandle = 'dr..si.thu.aung.s';

    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      if (typeof body?.platform === 'string') platform = body.platform.toLowerCase();
      if (typeof body?.handle === 'string' && body.handle.trim()) rawHandle = body.handle.trim();
    } else {
      const url = new URL(req.url);
      platform = (url.searchParams.get('platform') || 'tiktok').toLowerCase();
      rawHandle = (url.searchParams.get('handle') || 'dr..si.thu.aung.s').trim();
    }

    if (platform !== 'tiktok') {
      return new Response(JSON.stringify({ ok: false, videos: [], message: 'Unsupported platform' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Strict handle validation to prevent SSRF
    const cleanHandle = rawHandle
      .replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, '')
      .split(/[/?#]/)[0]
      .replace(/^@+/, '')
      .trim();

    if (!/^[a-zA-Z0-9._-]{2,60}$/.test(cleanHandle)) {
      return new Response(JSON.stringify({ ok: false, videos: [], message: 'Invalid TikTok handle' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const resp = await fetch(`https://www.tiktok.com/embed/@${encodeURIComponent(cleanHandle)}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cache-Control': 'no-cache',
      },
    });

    if (!resp.ok) {
      return new Response(JSON.stringify({ ok: false, videos: [] }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const html = await resp.text();
    const videos: Array<{
      videoId: string;
      title: string;
      publishedAt?: string;
      timestampMs?: number;
      thumbnailUrl?: string;
      videoUrl: string;
    }> = [];
    const seen = new Set<string>();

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
          vList.forEach((v: Record<string, unknown>, idx: number) => {
            const vid = String(v?.id || '').replace(/\D/g, '');
            if (vid.length >= 17 && vid.length <= 21 && !seen.has(vid)) {
              seen.add(vid);
              const rawDesc = String(v?.desc || '')
                .replace(/\s+/g, ' ')
                .trim();
              const tsMs = decodeTikTokTimestampMs(vid);
              videos.push({
                videoId: vid,
                title: rawDesc
                  ? rawDesc.slice(0, 160)
                  : `Dr. Si Thu Aung (@${cleanHandle}) TikTok Video #${idx + 1}`,
                timestampMs: tsMs || undefined,
                publishedAt: formatDate(tsMs),
                thumbnailUrl:
                  (typeof v?.coverUrl === 'string' && v.coverUrl) ||
                  (typeof v?.originCoverUrl === 'string' && v.originCoverUrl) ||
                  undefined,
                videoUrl: `https://www.tiktok.com/@${cleanHandle}/video/${vid}`,
              });
            }
          });
        }
      } catch {
        // fallback below
      }
    }

    videos.sort((a, b) => {
      try {
        const idA = BigInt(a.videoId.replace(/\D/g, '') || '0');
        const idB = BigInt(b.videoId.replace(/\D/g, '') || '0');
        return idB > idA ? 1 : idB < idA ? -1 : 0;
      } catch {
        return 0;
      }
    });

    return new Response(
      JSON.stringify({ ok: videos.length > 0, handle: cleanHandle, videos, fetchedAt: Date.now() }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ ok: false, videos: [], message: msg }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
