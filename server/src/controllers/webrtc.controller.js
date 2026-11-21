import crypto from 'crypto';

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun2.l.google.com:19302',
];

const USAGE_CACHE_TTL_MS = 5 * 60 * 1000; // Cache kết quả kiểm tra dung lượng 5 phút
const usageCache = {
  checkedAt: 0,
  egressBytes: 0,
  quotaExceeded: false,
};

export function _resetCloudflareUsageCache() {
  usageCache.checkedAt = 0;
  usageCache.egressBytes = 0;
  usageCache.quotaExceeded = false;
}

function getDefaultStunServers() {
  const rawStunUrls = (process.env.STUN_URLS || '').trim();
  const stunList = rawStunUrls
    ? rawStunUrls
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : DEFAULT_STUN_URLS;

  return [{ urls: stunList }];
}

/**
 * Kiểm tra tổng lưu lượng egressBytes của Cloudflare TURN trong tháng UTC hiện tại
 * qua GraphQL Analytics API. Nếu vượt ngưỡng an toàn (mặc định 700 GB) -> ngắt TURN.
 */
async function isCloudflareTurnQuotaExceeded() {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const analyticsToken = (process.env.CLOUDFLARE_ANALYTICS_TOKEN || '').trim();
  if (!accountId || !analyticsToken) {
    return false;
  }

  const maxGbRaw = Number(process.env.CLOUDFLARE_TURN_MAX_GB || 700);
  const maxGb = Number.isFinite(maxGbRaw) && maxGbRaw > 0 ? maxGbRaw : 700;
  const maxBytes = maxGb * 1024 * 1024 * 1024;

  const nowMs = Date.now();
  if (usageCache.checkedAt > 0 && nowMs - usageCache.checkedAt < USAGE_CACHE_TTL_MS) {
    return usageCache.quotaExceeded;
  }

  try {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));

    const query = `
      query TurnMonthlyUsage($accountTag: String!, $start: Time!, $end: Time!) {
        viewer {
          accounts(filter: { accountTag: $accountTag }) {
            turnAnalyticsAdaptiveGroups(
              filter: { datetime_geq: $start, datetime_leq: $end }
              limit: 1000
            ) {
              sum {
                egressBytes
              }
            }
          }
        }
      }
    `;

    const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${analyticsToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        variables: {
          accountTag: accountId,
          start: monthStart.toISOString(),
          end: now.toISOString(),
        },
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      console.warn(`[WebRTC TURN] Cloudflare Analytics HTTP ${res.status}`);
      return usageCache.quotaExceeded;
    }

    const payload = await res.json();
    const groups = payload?.data?.viewer?.accounts?.[0]?.turnAnalyticsAdaptiveGroups;
    if (!Array.isArray(groups)) {
      return usageCache.quotaExceeded;
    }

    const totalEgressBytes = groups.reduce(
      (sum, g) => sum + (Number(g?.sum?.egressBytes) || 0),
      0
    );

    usageCache.checkedAt = nowMs;
    usageCache.egressBytes = totalEgressBytes;
    usageCache.quotaExceeded = totalEgressBytes >= maxBytes;

    if (usageCache.quotaExceeded) {
      console.warn(
        `[WebRTC TURN] Đã chạm ngưỡng an toàn ${maxGb} GB/tháng. Tạm ngưng cấp Cloudflare TURN.`
      );
    }

    return usageCache.quotaExceeded;
  } catch (err) {
    console.warn('[WebRTC TURN] Không thể kiểm tra Cloudflare Analytics:', err?.message);
    return usageCache.quotaExceeded;
  }
}

/**
 * Xin ICE/TURN credentials ngắn hạn từ Cloudflare Realtime TURN API
 */
async function fetchCloudflareIceServers(userId) {
  const keyId = (process.env.CLOUDFLARE_TURN_KEY_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (!keyId || !apiToken) {
    return null;
  }

  const quotaExceeded = await isCloudflareTurnQuotaExceeded();
  if (quotaExceeded) {
    return { blockedByQuota: true, iceServers: null };
  }

  const ttlRaw = Number(process.env.CLOUDFLARE_TURN_TTL_SECONDS || 7200);
  const ttl = Number.isFinite(ttlRaw) && ttlRaw >= 60 && ttlRaw <= 86400 ? Math.floor(ttlRaw) : 7200;

  try {
    const endpoint = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ttl,
        customIdentifier: String(userId || 'user'),
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      console.warn(`[WebRTC TURN] Cloudflare TURN API trả về HTTP ${res.status}`);
      return null;
    }

    const data = await res.json();
    if (!Array.isArray(data?.iceServers) || data.iceServers.length === 0) {
      return null;
    }

    return { blockedByQuota: false, iceServers: data.iceServers };
  } catch (err) {
    console.warn('[WebRTC TURN] Lỗi kết nối Cloudflare TURN API:', err?.message);
    return null;
  }
}

/**
 * Lấy cấu hình máy chủ ICE (STUN/TURN) phục vụ kết nối WebRTC 1-1
 * Tuyệt đối không hardcode hoặc log credentials/tokens.
 * Hỗ trợ:
 * - Cloudflare Realtime TURN API (CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN) kèm cầu chì ngắt 900 GB
 * - TURN Relay tĩnh qua TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL
 * - TURN Relay động (RFC 5766 REST API HMAC-SHA1) qua TURN_SECRET
 * - Fallback STUN mặc định từ Google khi chưa cấu hình TURN hoặc khi TURN chạm ngưỡng
 */
export const getIceServers = async (req, res, next) => {
  try {
    const defaultStun = getDefaultStunServers();

    // 1. Ưu tiên Cloudflare Realtime TURN nếu đã cấu hình
    const cfKeyId = (process.env.CLOUDFLARE_TURN_KEY_ID || '').trim();
    const cfApiToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
    if (cfKeyId && cfApiToken) {
      const cfResult = await fetchCloudflareIceServers(req.user?._id);
      if (cfResult?.blockedByQuota) {
        return res.status(200).json({
          success: true,
          iceServers: defaultStun,
          hasTurn: false,
          turnQuotaExceeded: true,
        });
      }
      if (cfResult?.iceServers) {
        return res.status(200).json({
          success: true,
          iceServers: [...defaultStun, ...cfResult.iceServers],
          hasTurn: true,
          provider: 'cloudflare',
        });
      }
    }

    // 2. Fallback sang TURN cấu hình thủ công (Metered / Coturn)
    const iceServers = [...defaultStun];
    const rawTurnUrls = (process.env.TURN_URLS || process.env.TURN_URL || '').trim();
    const turnUsername = (process.env.TURN_USERNAME || '').trim();
    const turnCredential = (process.env.TURN_CREDENTIAL || '').trim();
    const turnSecret = (process.env.TURN_SECRET || '').trim();

    let hasTurn = false;

    if (rawTurnUrls) {
      const turnList = rawTurnUrls
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      if (turnSecret) {
        const ttlSeconds = 24 * 3600;
        const timestamp = Math.floor(Date.now() / 1000) + ttlSeconds;
        const username = `${timestamp}:${req.user?._id || 'user'}`;
        const credential = crypto
          .createHmac('sha1', turnSecret)
          .update(username)
          .digest('base64');

        iceServers.push({
          urls: turnList,
          username,
          credential,
        });
        hasTurn = true;
      } else if (turnUsername && turnCredential) {
        iceServers.push({
          urls: turnList,
          username: turnUsername,
          credential: turnCredential,
        });
        hasTurn = true;
      } else {
        iceServers.push({
          urls: turnList,
        });
        hasTurn = true;
      }
    }

    return res.status(200).json({
      success: true,
      iceServers,
      hasTurn,
    });
  } catch (error) {
    next(error);
  }
};
