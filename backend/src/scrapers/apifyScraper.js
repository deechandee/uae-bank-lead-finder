import axios from 'axios';

const APIFY_BASE = 'https://api.apify.com/v2';

function getApifyToken() {
  const token = process.env.APIFY_API_TOKEN?.trim();
  if (!token || token === 'your_apify_api_token_here') {
    return null;
  }
  return token;
}

/**
 * Fetch recent comments from a Facebook or Instagram post/reel/video using Apify Cloud actors.
 */
export async function fetchCommentsApify(postUrl, platform, maxItems = 100) {
  const token = getApifyToken();
  if (!token) {
    throw new Error(
      'APIFY_API_TOKEN is not configured in backend/.env. Add your Apify token or switch Scraper Mode to Local Playwright or Raw Paste.'
    );
  }

  const isInstagram = platform === 'instagram';
  const actorId = isInstagram
    ? 'apify~instagram-comment-scraper'
    : 'apify~facebook-comments-scraper';

  const input = isInstagram
    ? {
        directUrls: [postUrl],
        resultsLimit: maxItems,
      }
    : {
        startUrls: [{ url: postUrl }],
        resultsLimit: maxItems,
        includeNestedComments: true,
        viewOption: 'RANKED_UNFILTERED',
      };

  const endpoint = `${APIFY_BASE}/acts/${actorId}/run-sync-get-dataset-items?token=${encodeURIComponent(
    token
  )}&timeout=120`;

  const response = await axios.post(endpoint, input, {
    headers: { 'Content-Type': 'application/json' },
    timeout: 130000,
  });

  const items = Array.isArray(response.data) ? response.data : [];

  return items
    .map((item) => {
      if (isInstagram) {
        const username = item.ownerUsername || item.owner?.username || '';
        return {
          author_name: item.ownerFullName || username || 'Instagram User',
          profile_url: username
            ? `https://www.instagram.com/${username}/`
            : item.ownerProfileUrl || '',
          comment_text: item.text || '',
          timestamp_raw: item.timestamp || item.createdAt || item.created_at || '',
          post_url: postUrl,
          platform: 'instagram',
        };
      }

      // Facebook comment item
      return {
        author_name: item.profileName || item.authorName || item.name || 'Facebook User',
        profile_url: item.profileUrl || item.authorUrl || item.facebookUrl || '',
        comment_text: item.text || item.commentText || '',
        timestamp_raw: item.date || item.timestamp || item.createdTime || '',
        post_url: postUrl,
        platform: 'facebook',
      };
    })
    .filter((c) => c.comment_text && c.comment_text.trim().length > 0);
}

/**
 * Step B Bio Enrichment via Apify Profile Scraper.
 */
export async function fetchProfileBioApify(profileUrl, platform) {
  const token = getApifyToken();
  if (!token || !profileUrl) return null;

  const isInstagram = platform === 'instagram';
  const actorId = isInstagram
    ? 'apify~instagram-profile-scraper'
    : 'apify~facebook-pages-scraper';

  const handleMatch = profileUrl.match(/instagram\.com\/([^/?#]+)/i);
  const input = isInstagram
    ? { usernames: [handleMatch ? handleMatch[1] : profileUrl] }
    : { startUrls: [{ url: profileUrl }] };

  const endpoint = `${APIFY_BASE}/acts/${actorId}/run-sync-get-dataset-items?token=${encodeURIComponent(
    token
  )}&timeout=60`;

  const response = await axios.post(endpoint, input, {
    headers: { 'Content-Type': 'application/json' },
    timeout: 70000,
  });

  const items = Array.isArray(response.data) ? response.data : [];
  const profile = items[0];
  if (!profile) return null;

  return {
    bio: profile.biography || profile.about || profile.intro || '',
    external_url: profile.externalUrl || profile.website || '',
    external_urls: Array.isArray(profile.externalUrls)
      ? profile.externalUrls.map((u) => u.url || u)
      : [],
    business_phone_number:
      profile.businessPhoneNumber || profile.phone || profile.publicPhoneNumber || '',
    whatsapp_url: profile.whatsappUrl || '',
  };
}

/**
 * Optional Daily Keyword Discovery via Apify Instagram Hashtag Scraper.
 */
export async function discoverPostsApify(keywordsCsv, limitPerTag = 3) {
  const token = getApifyToken();
  if (!token || !keywordsCsv) return [];

  const hashtags = String(keywordsCsv)
    .split(',')
    .map((k) => k.trim().replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
    .filter(Boolean)
    .slice(0, 4);

  if (hashtags.length === 0) return [];

  const endpoint = `${APIFY_BASE}/acts/apify~instagram-hashtag-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(
    token
  )}&timeout=90`;

  const response = await axios.post(
    endpoint,
    { hashtags, resultsLimit: limitPerTag },
    { headers: { 'Content-Type': 'application/json' }, timeout: 100000 }
  );

  const items = Array.isArray(response.data) ? response.data : [];
  return items
    .filter((item) => item.url)
    .map((item) => ({
      url: item.url,
      platform: 'instagram',
      label: `Discovered: #${item.inputUrl || 'uaebanking'}`,
    }));
}
