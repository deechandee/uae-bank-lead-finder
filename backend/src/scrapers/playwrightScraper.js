import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const USER_DATA_DIR = path.resolve(__dirname, '../../data/playwright-profile');

function ensureProfileDir() {
  if (!fs.existsSync(USER_DATA_DIR)) {
    fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  }
}

/**
 * Randomized human-like delay (default 5s–9s) to protect persistent FB/IG sessions.
 */
export function humanDelay(minMs = 5000, maxMs = 9000) {
  const ms = Math.floor(minMs + Math.random() * (maxMs - minMs));
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openPersistentContext({ headless = true } = {}) {
  ensureProfileDir();
  return chromium.launchPersistentContext(USER_DATA_DIR, {
    headless,
    viewport: { width: 1366, height: 900 },
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'en-US',
    timezoneId: 'Asia/Dubai',
  });
}

/**
 * Launch a visible browser window using the persistent profile so the user can sign into
 * Facebook and Instagram once and reuse the authenticated cookies for daily scans.
 */
export async function launchPlaywrightLoginSession(startUrl = 'https://www.instagram.com/') {
  const context = await openPersistentContext({ headless: false });
  const page = context.pages()[0] || (await context.newPage());
  await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  return {
    message:
      'Persistent Playwright browser opened. Sign into Instagram/Facebook, then close the browser window when done.',
    profileDir: USER_DATA_DIR,
  };
}

/**
 * Fetch comments from an Instagram or Facebook post/reel/video using the persistent Playwright session.
 */
export async function fetchCommentsPlaywright(postUrl, platform) {
  const context = await openPersistentContext({ headless: true });
  try {
    const page = context.pages()[0] || (await context.newPage());
    await page.goto(postUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await humanDelay(5000, 9000);

    // Scroll to load recent comments
    for (let i = 0; i < 3; i += 1) {
      await page.mouse.wheel(0, 900);
      await humanDelay(1800, 3200);
    }

    if (platform === 'instagram') {
      const comments = await page.evaluate((currentPostUrl) => {
        const results = [];
        const listItems = document.querySelectorAll('ul li, div[role="button"] ~ div');
        const seenKeys = new Set();

        for (const el of listItems) {
          const timeEl = el.querySelector('time');
          const authorLink = el.querySelector('a[href^="/"]');
          if (!timeEl || !authorLink) continue;

          const href = authorLink.getAttribute('href') || '';
          if (!href || href.startsWith('/p/') || href.startsWith('/reel/') || href.startsWith('/explore/')) {
            continue;
          }

          const authorName = (authorLink.textContent || '').trim();
          const timestampRaw =
            timeEl.getAttribute('datetime') ||
            timeEl.getAttribute('title') ||
            (timeEl.textContent || '').trim();

          // Extract comment text from sibling span elements
          const spans = Array.from(el.querySelectorAll('span'))
            .map((s) => (s.textContent || '').trim())
            .filter(
              (t) =>
                t.length > 3 &&
                t !== authorName &&
                t !== (timeEl.textContent || '').trim() &&
                !/^(reply|like|see translation|\d+\s+likes?)$/i.test(t)
            );

          const commentText = spans.sort((a, b) => b.length - a.length)[0] || '';
          if (!commentText) continue;

          const key = `${href}|${commentText}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);

          results.push({
            author_name: authorName,
            profile_url: `https://www.instagram.com${href}`,
            comment_text: commentText,
            timestamp_raw: timestampRaw,
            post_url: currentPostUrl,
            platform: 'instagram',
          });
        }
        return results;
      }, postUrl);

      return comments;
    }

    // Facebook DOM extraction
    const fbComments = await page.evaluate((currentPostUrl) => {
      const results = [];
      const articles = document.querySelectorAll('div[role="article"]');
      const seenKeys = new Set();

      for (const article of articles) {
        const links = Array.from(article.querySelectorAll('a[href]'));
        const authorLink = links.find((a) => {
          const h = a.getAttribute('href') || '';
          return (
            (h.includes('facebook.com/') || h.startsWith('/')) &&
            !h.includes('/comment') &&
            !h.includes('hashtag') &&
            (a.textContent || '').trim().length > 1
          );
        });
        if (!authorLink) continue;

        const authorName = (authorLink.textContent || '').trim();
        let profileUrl = authorLink.getAttribute('href') || '';
        if (profileUrl.startsWith('/')) {
          profileUrl = `https://www.facebook.com${profileUrl}`;
        }

        // Look for relative timestamp link (e.g. "2d", "1w", "5h")
        const timeLink = links.find((a) =>
          /^(\d+\s*(s|m|h|d|w|mo|y)|just now|yesterday)/i.test((a.textContent || '').trim())
        );
        const timestampRaw = timeLink ? (timeLink.textContent || '').trim() : '';

        const textNodes = Array.from(article.querySelectorAll('div[dir="auto"]'))
          .map((d) => (d.textContent || '').trim())
          .filter((t) => t.length > 3 && t !== authorName);
        const commentText = textNodes.join(' ').trim();
        if (!commentText) continue;

        const key = `${profileUrl}|${commentText}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        results.push({
          author_name: authorName,
          profile_url: profileUrl,
          comment_text: commentText,
          timestamp_raw: timestampRaw,
          post_url: currentPostUrl,
          platform: 'facebook',
        });
      }

      return results;
    }, postUrl);

    return fbComments;
  } finally {
    await context.close();
  }
}

/**
 * Step B Bio Enrichment via Persistent Playwright Session with mandatory 5s–9s human delay.
 * Inspects public Bio text, wa.me / api.whatsapp.com links, tel: links, and business contact fields.
 */
export async function fetchProfileBioPlaywright(profileUrl, platform) {
  if (!profileUrl) return null;
  const context = await openPersistentContext({ headless: true });

  try {
    const page = context.pages()[0] || (await context.newPage());
    // Mandatory 5s–9s human delay before visiting public profile
    await humanDelay(5000, 9000);
    await page.goto(profileUrl, { waitUntil: 'domcontentloaded', timeout: 40000 });
    await humanDelay(2500, 4500);

    const payload = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('a[href]')).map(
        (a) => a.getAttribute('href') || ''
      );
      const waLink =
        links.find((h) => /wa\.me\/|api\.whatsapp\.com/i.test(h)) || '';
      const telLink = links.find((h) => /^tel:/i.test(h)) || '';

      const header = document.querySelector('header') || document.body;
      const bioText = (header?.innerText || document.body?.innerText || '').slice(0, 2000);

      return {
        bio: bioText,
        whatsapp_url: waLink,
        business_phone_number: telLink.replace(/^tel:/i, ''),
        external_urls: links.filter((h) => /^https?:\/\//i.test(h)).slice(0, 15),
      };
    });

    return payload;
  } finally {
    await context.close();
  }
}
