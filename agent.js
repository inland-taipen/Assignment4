/**
 * agent.js
 * ─────────────────────────────────────────────────────────
 * Main orchestrator for the website automation agent.
 *
 * ┌─────────────────────────────────────────────────────┐
 * │  CLI Usage                                          │
 * │  node agent.js                   (form-fill)        │
 * │  node agent.js --youtube "title"                    │
 * │  node agent.js --chatgpt                            │
 * │  node agent.js --clone https://example.com          │
 * └─────────────────────────────────────────────────────┘
 */

import 'dotenv/config';
import { logger }                                          from './logger.js';
import { AGENT_CONFIG, TARGET_URL, FORM_DATA }            from './config.js';
import { open_browser, navigate_to_url, take_screenshot,
         send_keys, click_selector, dispatch,
         get_page_context }                               from './tools.js';
import { askVision, askText }                             from './groq_client.js';

// ── New task modules ──────────────────────────────────────
import { runYouTubeTask } from './tasks/youtube_task.js';
import { runChatGPTTask } from './tasks/chatgpt_task.js';
import { runCloneTask }   from './tasks/clone_task.js';

// ── Guard: ensure API key is set ─────────────────────────
if (!process.env.GROQ_API_KEY || process.env.GROQ_API_KEY === 'your_groq_api_key_here') {
  console.error('\n❌  GROQ_API_KEY is not set. Please add it to your .env file.\n');
  process.exit(1);
}

// ─────────────────────────────────────────────────────────
// CLI Argument Parsing
// ─────────────────────────────────────────────────────────
function parseCLI() {
  const args = process.argv.slice(2);

  if (args.includes('--youtube')) {
    const idx = args.indexOf('--youtube');
    const arg = args.slice(idx + 1).join(' ').trim();
    if (!arg) {
      console.error('\n❌  --youtube requires a search title.\n    Example: node agent.js --youtube "lo-fi beats"\n');
      process.exit(1);
    }
    return { task: 'youtube', arg };
  }

  if (args.includes('--chatgpt')) {
    return { task: 'chatgpt', arg: null };
  }

  if (args.includes('--clone')) {
    const idx = args.indexOf('--clone');
    const arg = args[idx + 1];
    if (!arg || !arg.startsWith('http')) {
      console.error('\n❌  --clone requires a valid URL.\n    Example: node agent.js --clone https://example.com\n');
      process.exit(1);
    }
    return { task: 'clone', arg };
  }

  return { task: 'form', arg: null };
}

// ─────────────────────────────────────────────────────────
// Phase 1: Deterministic fast-path (form-fill)
// ─────────────────────────────────────────────────────────
async function tryDirectFill(page) {
  logger.divider('PHASE 1 — Deterministic Direct Fill');
  logger.info('Trying known CSS selectors without AI...');

  const usernameCandidates = ["input[name='username']", "input[name='name']", "#username", "#name", "input[type='text']"];
  const bioCandidates      = ["textarea[name='bio']", "textarea[name='description']", "textarea", "#bio", "#description"];
  const submitCandidates   = ["button[type='submit']", "button:has-text('Submit')", "input[type='submit']"];

  let usernameFilled = false;
  for (const sel of usernameCandidates) {
    const result = await send_keys(page, FORM_DATA.name, sel);
    if (result.success) {
      logger.success(`Username filled via selector: ${sel}`);
      usernameFilled = true;
      break;
    }
    logger.info(`Selector "${sel}" not found, trying next...`);
  }

  if (!usernameFilled) {
    logger.warn('Phase 1: Could not find username field — falling back to AI loop.');
    return false;
  }

  let bioFilled = false;
  for (const sel of bioCandidates) {
    const result = await send_keys(page, FORM_DATA.description, sel);
    if (result.success) {
      logger.success(`Bio filled via selector: ${sel}`);
      bioFilled = true;
      break;
    }
    logger.info(`Selector "${sel}" not found, trying next...`);
  }

  if (!bioFilled) {
    logger.warn('Phase 1: Could not find bio/description field — falling back to AI loop.');
    return false;
  }

  await take_screenshot(page, 'form_filled_before_submit');

  let submitted = false;
  for (const sel of submitCandidates) {
    const result = await click_selector(page, sel);
    if (result.success) {
      logger.success(`Submit clicked via selector: ${sel}`);
      submitted = true;
      break;
    }
  }

  if (!submitted) {
    logger.warn('Phase 1: Could not find submit button — falling back to AI loop.');
    return false;
  }

  await page.waitForTimeout(1500);
  await take_screenshot(page, 'FINAL_submitted');
  return true;
}

// ─────────────────────────────────────────────────────────
// Phase 2: AI Vision loop (form-fill fallback)
// ─────────────────────────────────────────────────────────
async function runAILoop(page) {
  logger.divider('PHASE 2 — AI Vision Loop');
  logger.info('Direct selectors failed. Entering Groq Vision loop...');

  const history   = [];
  let   stepCount = 0;
  let   taskDone  = false;

  while (stepCount < AGENT_CONFIG.maxSteps && !taskDone) {
    stepCount++;
    logger.divider(`STEP ${stepCount} / ${AGENT_CONFIG.maxSteps}`);

    const ssResult = await take_screenshot(page, `step_${stepCount}`);

    let decision = null;
    if (ssResult.success) {
      decision = await askVision(ssResult.result.base64, history);
    }

    if (!decision) {
      logger.warn('Vision unavailable — using DOM text fallback...');
      const ctxResult = await get_page_context(page);
      if (ctxResult.success) decision = await askText(ctxResult.result, history);
    }

    if (!decision) {
      logger.error('Both vision and DOM fallback returned null. Aborting.');
      break;
    }

    const { thought, tool, args } = decision;
    logger.agent(thought);

    if (tool === 'done') {
      logger.success('🎉 Agent completed the task!', { summary: args?.summary });
      await take_screenshot(page, 'FINAL_completed');
      taskDone = true;
      break;
    }

    const toolResult = await dispatch(tool, args ?? {}, page);

    const isSubmitClick = tool === 'click_selector' &&
      typeof args?.selector === 'string' &&
      args.selector.toLowerCase().includes('submit');

    if (isSubmitClick && toolResult.success) {
      logger.success('🎉 Submit clicked — task complete!');
      await page.waitForTimeout(1500);
      await take_screenshot(page, 'FINAL_submitted');
      taskDone = true;
      break;
    }

    const summary = `Step ${stepCount}: ${tool}(${JSON.stringify(args)}) → ${toolResult.success ? 'success' : 'FAILED: ' + toolResult.error}`;
    history.push(summary);
    logger.info(summary);

    await page.waitForTimeout(500);
  }

  return taskDone;
}

// ─────────────────────────────────────────────────────────
// Main entry point
// ─────────────────────────────────────────────────────────
async function runAgent() {
  const { task, arg } = parseCLI();

  logger.divider('AGENT START');
  logger.info(`Task mode: ${task.toUpperCase()}${arg ? ` | Argument: "${arg}"` : ''}`);

  // ── Open browser ──────────────────────────────────────
  const browserResult = await open_browser();
  if (!browserResult.success) {
    logger.error('Browser failed to open.');
    process.exit(1);
  }
  const { browser, page } = browserResult.result;

  let taskDone = false;

  try {
    switch (task) {

      case 'youtube':
        taskDone = await runYouTubeTask(page, arg);
        break;

      case 'chatgpt':
        taskDone = await runChatGPTTask(page);
        break;

      case 'clone':
        taskDone = await runCloneTask(page, arg);
        break;

      case 'form':
      default: {
        const navResult = await navigate_to_url(page, TARGET_URL);
        if (!navResult.success) {
          logger.error('Navigation failed.');
          break;
        }
        await take_screenshot(page, 'initial');
        taskDone = await tryDirectFill(page);
        if (!taskDone) {
          taskDone = await runAILoop(page);
        }
        break;
      }
    }
  } finally {
    logger.divider('AGENT FINISHED');
    if (taskDone) {
      logger.success('✅ Task completed successfully!');
    } else {
      logger.warn('Task could not be completed.');
      try { await take_screenshot(page, 'STOPPED_incomplete'); } catch (_) {}
    }

    logger.info('Closing browser in 8 seconds...');
    try { await page.waitForTimeout(8000); } catch (_) {}
    try { await browser.close(); } catch (_) {}
    logger.success('Browser closed. Run complete.');
  }
}

// ── Run ───────────────────────────────────────────────────
runAgent().catch(err => {
  logger.error('Unhandled error', { message: err.message, stack: err.stack });
  process.exit(1);
});
