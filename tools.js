/**
 * tools.js
 * ─────────────────────────────────────────────────────────
 * All 8 browser automation tools required by the assignment.
 * Each tool:
 *   - Is an async function that accepts a Playwright Page object
 *   - Logs its invocation via logger
 *   - Returns { success: boolean, result: any, error?: string }
 *   - Has try/catch with descriptive error messages
 *
 * Tools:
 *   1. open_browser       — Launch Chromium browser
 *   2. navigate_to_url    — Go to a URL
 *   3. take_screenshot    — Capture page → save PNG + return base64
 *   4. click_on_screen    — Click at (x, y) pixel coordinates
 *   5. send_keys          — Type text into a selector or focused element
 *   6. scroll             — Scroll the page up/down
 *   7. double_click       — Double-click at (x, y) coordinates
 *   8. get_page_context   — Extract DOM text/structure for fallback reasoning
 */

import fs   from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { logger }   from './logger.js';
import { BROWSER_CONFIG, AGENT_CONFIG } from './config.js';

// ── Ensure screenshots directory exists ───────────────────
if (!fs.existsSync(AGENT_CONFIG.screenshotDir)) {
  fs.mkdirSync(AGENT_CONFIG.screenshotDir, { recursive: true });
}

// ─────────────────────────────────────────────────────────
// Tool 1: open_browser
// ─────────────────────────────────────────────────────────
/**
 * Initialises and launches a Chromium browser instance.
 * @returns {{ success, result: { browser, context, page } }}
 */
export async function open_browser() {
  logger.tool('open_browser', {});
  try {
    const browser = await chromium.launch({
      headless: BROWSER_CONFIG.headless,
      slowMo:   BROWSER_CONFIG.slowMo,
    });

    const context = await browser.newContext({
      viewport: BROWSER_CONFIG.viewport,
    });

    const page = await context.newPage();
    page.setDefaultTimeout(BROWSER_CONFIG.defaultTimeout);

    // Block web font downloads — prevents screenshot "waiting for fonts" timeout
    await page.route('**/*.{woff,woff2,ttf,otf,eot}', route => route.abort());

    logger.success('Browser launched successfully', BROWSER_CONFIG.viewport);
    return { success: true, result: { browser, context, page } };
  } catch (err) {
    logger.error('Failed to launch browser', { message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool 2: navigate_to_url
// ─────────────────────────────────────────────────────────
/**
 * Navigates the browser to a given URL and waits until the
 * network is idle (page fully loaded).
 * @param {import('playwright').Page} page
 * @param {string} url
 */
export async function navigate_to_url(page, url) {
  logger.tool('navigate_to_url', { url });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    // Give JS-heavy pages extra time to render components
    await page.waitForTimeout(2000);
    const title = await page.title();
    logger.success(`Navigated to: ${url}`, { title });
    return { success: true, result: { url, title } };
  } catch (err) {
    logger.error('Navigation failed', { url, message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool 3: take_screenshot
// ─────────────────────────────────────────────────────────
/**
 * Captures the current browser viewport.
 * Saves a timestamped PNG to /screenshots/ AND returns
 * a base64 string for direct use by Groq Vision.
 *
 * @param {import('playwright').Page} page
 * @param {string} label  — descriptive name (e.g. "initial", "after_scroll")
 * @returns {{ success, result: { path: string, base64: string } }}
 */
export async function take_screenshot(page, label = 'screenshot') {
  logger.tool('take_screenshot', { label });
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename  = `${timestamp}_${label}.png`;
    const filepath  = path.join(AGENT_CONFIG.screenshotDir, filename);

    // Capture as buffer (so we can both save AND base64-encode it)
    const buffer = await page.screenshot({ fullPage: false, timeout: 8000 });

    fs.writeFileSync(filepath, buffer);
    const base64 = buffer.toString('base64');

    logger.success(`Screenshot saved: ${filename}`);
    return { success: true, result: { path: filepath, base64, filename } };
  } catch (err) {
    logger.error('Screenshot failed', { label, message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool 4: click_on_screen
// ─────────────────────────────────────────────────────────
/**
 * Performs a mouse click at exact pixel coordinates (x, y).
 * Groq Vision provides these coordinates after analysing the screenshot.
 *
 * @param {import('playwright').Page} page
 * @param {number} x  — horizontal pixel position
 * @param {number} y  — vertical pixel position
 */
export async function click_on_screen(page, x, y) {
  logger.tool('click_on_screen', { x, y });
  try {
    await page.mouse.click(x, y);
    await page.waitForTimeout(300); // brief pause to let click register
    logger.success(`Clicked at (${x}, ${y})`);
    return { success: true, result: { x, y } };
  } catch (err) {
    logger.error('Click failed', { x, y, message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool 5: send_keys
// ─────────────────────────────────────────────────────────
/**
 * Types text into an element identified by a CSS selector.
 * Falls back to keyboard.type() on the currently focused element
 * if no selector is provided.
 *
 * @param {import('playwright').Page} page
 * @param {string} text       — text to type
 * @param {string} [selector] — CSS selector for the target input
 */
export async function send_keys(page, text, selector = null) {
  logger.tool('send_keys', { selector, text });
  try {
    if (selector) {
      // Clear existing content then fill — most reliable method
      await page.fill(selector, text);
    } else {
      // Type into whatever element currently has focus
      await page.keyboard.type(text, { delay: 50 });
    }
    logger.success(`Typed text into ${selector ?? 'focused element'}`, { text });
    return { success: true, result: { text, selector } };
  } catch (err) {
    logger.error('send_keys failed', { selector, text, message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool 6: scroll
// ─────────────────────────────────────────────────────────
/**
 * Scrolls the page vertically.
 *
 * @param {import('playwright').Page} page
 * @param {'up'|'down'} direction
 * @param {number} amount  — pixels to scroll (default 400)
 */
export async function scroll(page, direction = 'down', amount = 400) {
  logger.tool('scroll', { direction, amount });
  try {
    const deltaY = direction === 'down' ? Number(amount) : -Number(amount); // coerce string→number
    await page.mouse.wheel(0, deltaY);
    await page.waitForTimeout(500); // wait for scroll animation
    logger.success(`Scrolled ${direction} by ${amount}px`);
    return { success: true, result: { direction, amount } };
  } catch (err) {
    logger.error('Scroll failed', { direction, amount, message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool 7: double_click
// ─────────────────────────────────────────────────────────
/**
 * Performs a double-click at exact pixel coordinates.
 * Useful for selecting text in input fields before overtyping.
 *
 * @param {import('playwright').Page} page
 * @param {number} x
 * @param {number} y
 */
export async function double_click(page, x, y) {
  logger.tool('double_click', { x, y });
  try {
    await page.mouse.dblclick(x, y);
    await page.waitForTimeout(300);
    logger.success(`Double-clicked at (${x}, ${y})`);
    return { success: true, result: { x, y } };
  } catch (err) {
    logger.error('Double-click failed', { x, y, message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool 8 (bonus): click_selector
// ─────────────────────────────────────────────────────────
/**
 * Clicks an element identified by a CSS selector.
 * Playwright automatically scrolls the element into view before clicking.
 * Use this instead of click_on_screen when you know the selector
 * (e.g. 'button[type="submit"]') — far more reliable than coordinates.
 *
 * @param {import('playwright').Page} page
 * @param {string} selector — CSS selector for the target element
 */
export async function click_selector(page, selector) {
  logger.tool('click_selector', { selector });
  try {
    await page.click(selector, { timeout: 8000 });
    await page.waitForTimeout(400);
    logger.success(`Clicked element: ${selector}`);
    return { success: true, result: { selector } };
  } catch (err) {
    logger.error('click_selector failed', { selector, message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool 8: get_page_context
// ─────────────────────────────────────────────────────────
/**
 * Extracts a clean, compact text summary of the page's DOM structure.
 * Used as a FALLBACK when Groq Vision needs extra context, e.g.
 * when the element is off-screen or coordinates are ambiguous.
 *
 * Returns: page URL, title, and a list of interactive elements
 * with their labels, types, placeholders, and positions.
 *
 * @param {import('playwright').Page} page
 */
export async function get_page_context(page) {
  logger.tool('get_page_context', {});
  try {
    const context = await page.evaluate(() => {
      const elements = [];
      // Prioritise form-related elements first, then buttons/links
      const selectors = 'input, textarea, button[type="submit"], label, [role="button"]';

      document.querySelectorAll(selectors).forEach((el, idx) => {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        elements.push({
          idx,
          tag:         el.tagName.toLowerCase(),
          type:        el.type        || null,
          id:          el.id          || null,
          name:        el.name        || null,
          placeholder: el.placeholder || null,
          label:       (el.ariaLabel || el.textContent?.trim().slice(0, 40)) || null,
          x:           Math.round(rect.x + rect.width  / 2),
          y:           Math.round(rect.y + rect.height / 2),
        });
      });

      // Cap at 35 elements to stay within Groq's token limit
      return {
        url:      window.location.href,
        title:    document.title,
        elements: elements.slice(0, 35),
      };
    });

    logger.success('Page context extracted', { elementCount: context.elements.length });
    return { success: true, result: context };
  } catch (err) {
    logger.error('get_page_context failed', { message: err.message });
    return { success: false, result: null, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Tool dispatcher — called by the agent loop
// ─────────────────────────────────────────────────────────
/**
 * Routes a tool name + args from Groq to the correct tool function.
 * @param {string} toolName
 * @param {object} args
 * @param {import('playwright').Page} page
 */
export async function dispatch(toolName, args, page) {
  switch (toolName) {
    case 'navigate_to_url':  return navigate_to_url(page, args.url);
    case 'take_screenshot':  return take_screenshot(page, args.label);
    case 'click_on_screen':  return click_on_screen(page, args.x, args.y);
    case 'click_selector':   return click_selector(page, args.selector);
    case 'send_keys':        return send_keys(page, args.text, args.selector);
    case 'scroll':           return scroll(page, args.direction, args.amount);
    case 'double_click':     return double_click(page, args.x, args.y);
    case 'get_page_context': return get_page_context(page);
    default:
      logger.warn(`Unknown tool: ${toolName}`);
      return { success: false, result: null, error: `Unknown tool: ${toolName}` };
  }
}
