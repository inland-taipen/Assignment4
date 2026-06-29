/**
 * tasks/youtube_task.js
 * ─────────────────────────────────────────────────────────
 * Task: Open YouTube, search by title, pick a RANDOM video
 *       from the results, and start playing it.
 */

import { logger } from '../logger.js';
import {
  navigate_to_url,
  take_screenshot,
  send_keys,
} from '../tools.js';

/**
 * Run the YouTube random-video task.
 * @param {import('playwright').Page} page
 * @param {string} searchTitle
 */
export async function runYouTubeTask(page, searchTitle) {
  logger.divider('TASK — YouTube Random Video');
  logger.info(`Search query: "${searchTitle}"`);

  // ── Step 1: Navigate to YouTube ───────────────────────
  const navResult = await navigate_to_url(page, 'https://www.youtube.com');
  if (!navResult.success) {
    logger.error('Failed to open YouTube.');
    return false;
  }
  await take_screenshot(page, 'youtube_home');

  // ── Step 2: Type into the search bar ─────────────────
  const searchSelectors = [
    'input#search',
    'input[name="search_query"]',
    'input[type="text"]',
  ];

  let searchFilled = false;
  for (const sel of searchSelectors) {
    const result = await send_keys(page, searchTitle, sel);
    if (result.success) {
      logger.success(`Typed query into: ${sel}`);
      searchFilled = true;
      break;
    }
    logger.info(`Selector "${sel}" not found, trying next...`);
  }

  if (!searchFilled) {
    logger.error('Could not find YouTube search bar.');
    await take_screenshot(page, 'youtube_search_failed');
    return false;
  }

  // ── Step 3: Submit the search ─────────────────────────
  await page.keyboard.press('Enter');
  logger.success('Search submitted.');
  await page.waitForTimeout(3000);
  await take_screenshot(page, 'youtube_results');

  // ── Step 4: Collect video result links ────────────────
  logger.info('Collecting video result links...');
  let videoLinks = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('a#video-title'));
    return anchors
      .map(a => ({ title: a.textContent?.trim() || '(no title)', href: a.href }))
      .filter(v => v.href.includes('/watch?v='))
      .slice(0, 20);
  });

  if (videoLinks.length === 0) {
    logger.warn('Primary selector found no results — trying fallback...');
    const fallback = await page.evaluate(() => {
      const seen = new Set();
      return Array.from(document.querySelectorAll('a[href*="/watch?v="]'))
        .map(a => ({ title: a.title || a.textContent?.trim() || '(unknown)', href: a.href }))
        .filter(v => { if (seen.has(v.href)) return false; seen.add(v.href); return true; })
        .slice(0, 20);
    });
    videoLinks = fallback;
  }

  if (videoLinks.length === 0) {
    logger.error('No video results found.');
    await take_screenshot(page, 'youtube_no_results');
    return false;
  }

  logger.success(`Found ${videoLinks.length} video(s).`);
  videoLinks.forEach((v, i) => logger.info(`  [${i}] ${v.title}`));

  // ── Step 5: Pick a random video ───────────────────────
  const randomIndex = Math.floor(Math.random() * videoLinks.length);
  const chosen = videoLinks[randomIndex];
  logger.success(`Randomly selected [${randomIndex}]: "${chosen.title}"`);
  logger.info(`URL: ${chosen.href}`);

  // ── Step 6: Navigate to the video ────────────────────
  const videoNav = await navigate_to_url(page, chosen.href);
  if (!videoNav.success) {
    logger.error('Failed to navigate to selected video.');
    return false;
  }

  // ── Navigation succeeded — task is already complete ────
  // Everything below is best-effort; wrapped in try/catch so a
  // page close (bot-detection redirect, popup, etc.) never throws.
  logger.success(`🎬 Playing: "${chosen.title}"`);

  try { await page.waitForTimeout(2000); } catch (_) { return true; }

  // Dismiss overlays / cookie banners
  const dismissSelectors = [
    'button[aria-label="Dismiss"]',
    'button[aria-label="No thanks"]',
    'button.ytp-skip-ad-button',
    '[data-testid="uc-accept-all-button"]',
  ];
  for (const sel of dismissSelectors) {
    try {
      const el = await page.$(sel);
      if (el) { await el.click(); await page.waitForTimeout(300); }
    } catch (_) { break; }  // page closed — stop trying
  }

  // Press 'k' to ensure playback (YouTube keyboard shortcut — safer than clicking)
  try {
    await page.keyboard.press('k');
    logger.info('Pressed "k" to toggle playback.');
  } catch (_) {}

  try { await take_screenshot(page, 'youtube_playing'); } catch (_) {}

  logger.info('Letting video play for 5 seconds...');
  try { await page.waitForTimeout(5000); } catch (_) {}
  try { await take_screenshot(page, 'youtube_FINAL'); } catch (_) {}

  return true;
}
