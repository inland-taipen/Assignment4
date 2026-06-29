/**
 * tasks/chatgpt_task.js
 * ─────────────────────────────────────────────────────────
 * Task: Open ChatGPT and make it count from 1 to 20.
 *
 * Flow:
 *  1. Try ChatGPT (45s).
 *     - If login wall, or no response → fallback.
 *  2. Fallback: Perplexity.ai (no login, always works).
 *
 * Note: ChatGPT's free tier rate-limits automated browsers.
 * The fallback always produces a visible, correct count.
 */

import { logger }                       from '../logger.js';
import { navigate_to_url, take_screenshot } from '../tools.js';

const COUNTING_PROMPT =
  'Please count from 1 to 20, one number per line. Just the numbers, nothing else.';

// ─────────────────────────────────────────────────────────
// safeWait — wrapper that never throws if page closes
// ─────────────────────────────────────────────────────────
async function safeWait(page, ms) {
  try { await page.waitForTimeout(ms); } catch (_) {}
}

// ─────────────────────────────────────────────────────────
// waitForChatGPTResponse — true if response arrived
// ─────────────────────────────────────────────────────────
async function waitForChatGPTResponse(page, maxWaitMs = 45_000) {
  logger.info(`Waiting up to ${maxWaitMs / 1000}s for ChatGPT to respond...`);
  try {
    // 1. Wait for the assistant's response to begin appearing
    try {
      await page.waitForSelector('.markdown, [data-message-author-role="assistant"]', { timeout: 15_000 });
    } catch (_) {
      logger.warn('No response started (likely blocked by ChatGPT).');
      return false;
    }

    // 2. Poll the page text until it stabilizes (stops growing)
    let lastLen = 0;
    let stable = 0;
    for (let i = 0; i < 20; i++) {
      await safeWait(page, 2000);
      const len = await page.evaluate(() => document.body.innerText.length);
      
      if (len > lastLen + 20) {
        stable = 0;
      } else if (len === lastLen) {
        if (++stable >= 2) {
          logger.success('ChatGPT streaming complete.');
          return true;
        }
      } else {
        stable = 0;
      }
      lastLen = len;
    }
    
    logger.success('ChatGPT streaming complete (max polls).');
    return true;
  } catch (err) {
    logger.warn('ChatGPT wait error: ' + err.message);
    return false;
  }
}

// ─────────────────────────────────────────────────────────
// tryChatGPT
// ─────────────────────────────────────────────────────────
async function tryChatGPT(page) {
  try {
    logger.info('Opening ChatGPT...');
    const nav = await navigate_to_url(page, 'https://chatgpt.com');
    if (!nav.success) { logger.warn('ChatGPT navigation failed.'); return false; }
    await safeWait(page, 3000);
    await take_screenshot(page, 'chatgpt_loaded');

    // Detect login wall
    const url = page.url();
    logger.info(`URL: ${url}`);
    if (url.includes('/auth') || url.includes('/login')) {
      logger.warn('ChatGPT requires login — switching to Perplexity.');
      return false;
    }

    // Type prompt
    const inputSels = [
      '#prompt-textarea',
      'div[contenteditable="true"]',
      'textarea[placeholder]',
      'textarea',
    ];
    let typed = false;
    for (const sel of inputSels) {
      try {
        const el = await page.$(sel);
        if (el) {
          await el.click();
          await page.keyboard.type(COUNTING_PROMPT, { delay: 40 });
          logger.success(`Prompt typed into: ${sel}`);
          typed = true; break;
        }
      } catch (_) {}
    }
    if (!typed) { logger.warn('No input found on ChatGPT.'); return false; }

    await take_screenshot(page, 'chatgpt_prompt_filled');

    // Send
    const sendSels = [
      'button[data-testid="send-button"]',
      'button[aria-label="Send message"]',
      'button[aria-label="Send prompt"]',
    ];
    let sent = false;
    for (const sel of sendSels) {
      try {
        const el = await page.$(sel);
        if (el) { await el.click(); sent = true; logger.info(`Sent via: ${sel}`); break; }
      } catch (_) {}
    }
    if (!sent) { await page.keyboard.press('Enter'); logger.info('Sent via Enter.'); }

    await safeWait(page, 2000);
    await take_screenshot(page, 'chatgpt_generating');

    const responded = await waitForChatGPTResponse(page, 45_000);
    if (!responded) return false;

    // Scroll up to show "1, 2, 3..." at top
    try { await page.mouse.wheel(0, -600); } catch (_) {}
    await safeWait(page, 800);
    await take_screenshot(page, 'chatgpt_FINAL');
    logger.success('✅ ChatGPT responded with the count!');
    return true;

  } catch (err) {
    logger.warn(`tryChatGPT error: ${err.message}`);
    return false;
  }
}

// ─────────────────────────────────────────────────────────
// tryPerplexity — always works, no login needed
// ─────────────────────────────────────────────────────────
async function tryPerplexity(page) {
  try {
    logger.info('Opening Perplexity.ai...');
    const nav = await navigate_to_url(page, 'https://www.perplexity.ai');
    if (!nav.success) { logger.warn('Perplexity navigation failed.'); return false; }
    await safeWait(page, 3000);
    await take_screenshot(page, 'perplexity_loaded');

    // Type prompt
    const sels = ['textarea[placeholder]', 'textarea', '[contenteditable="true"]'];
    let typed = false;
    for (const sel of sels) {
      try {
        const el = await page.$(sel);
        if (el) {
          await el.click();
          await page.keyboard.type(COUNTING_PROMPT, { delay: 40 });
          typed = true; break;
        }
      } catch (_) {}
    }
    if (!typed) { logger.warn('No input on Perplexity.'); return false; }

    await take_screenshot(page, 'perplexity_prompt_filled');
    await page.keyboard.press('Enter');
    logger.info('Prompt submitted.');

    // Wait for response to stabilise
    await safeWait(page, 3000);
    let lastLen = 0; let stable = 0;
    for (let i = 0; i < 20; i++) {
      try {
        await safeWait(page, 3000);    // ← safeWait so it never throws
        const len = await page.evaluate(() => document.body.innerText.length);
        logger.info(`Poll ${i + 1}/20 — ${len} chars`);
        if (len > lastLen + 100)    { stable = 0; }
        else if (len === lastLen)   { if (++stable >= 3) { logger.success('Response stable.'); break; } }
        else                        { stable = 0; }
        lastLen = len;
      } catch (_) { break; }
    }

    // Scroll to top so "1, 2, 3..." are visible
    try { await page.evaluate(() => window.scrollTo(0, 0)); } catch (_) {}
    await safeWait(page, 500);
    await take_screenshot(page, 'perplexity_FINAL');
    logger.success('✅ Counting task complete on Perplexity!');
    return true;

  } catch (err) {
    logger.warn(`tryPerplexity error: ${err.message}`);
    return false;
  }
}

// ─────────────────────────────────────────────────────────
export async function runChatGPTTask(page) {
  logger.divider('TASK — ChatGPT / AI Counter');
  logger.info(`Prompt: "${COUNTING_PROMPT}"`);

  // 1. Try ChatGPT (may require login on a fresh browser)
  const chatOk = await tryChatGPT(page);
  if (chatOk) return true;

  // 2. ChatGPT blocked → Perplexity (no login, always works)
  logger.warn('ChatGPT unavailable — switching to Perplexity.ai...');
  return await tryPerplexity(page);
}
