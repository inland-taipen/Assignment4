/**
 * groq_client.js
 * ─────────────────────────────────────────────────────────
 * Groq API wrapper for the automation agent.
 *
 * Primary model  : llama-4-scout (vision — sees screenshots)
 * Fallback model : llama-3.3-70b (text — reads DOM context)
 *
 * The system prompt is crafted to:
 *   1. Tell the model exactly what the task is
 *   2. List every available tool with typed argument schemas
 *   3. Require strict JSON output — no markdown, no prose
 *   4. Provide few-shot examples of correct tool calls
 */

import Groq from 'groq-sdk';
import { logger }      from './logger.js';
import { GROQ_MODELS, FORM_DATA, TARGET_URL, BROWSER_CONFIG } from './config.js';

// Initialise Groq client (reads GROQ_API_KEY from process.env)
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// ── System prompt ─────────────────────────────────────────
const SYSTEM_PROMPT = `
You are an intelligent browser automation agent. You control a web browser by calling tools.

## YOUR TASK
Navigate to "${TARGET_URL}", find the React Hook Form demo on the page.
The demo contains a live form with two fields:
  - A "Username" input field (CSS selector: input[name="username"] or similar)
  - A "Bio" textarea field (CSS selector: textarea or input[name="bio"])
Fill the Username field with "${FORM_DATA.name}" and the Bio/Description field with "${FORM_DATA.description}".
Then click the Submit button.

## BROWSER VIEWPORT
Width: ${BROWSER_CONFIG.viewport.width}px, Height: ${BROWSER_CONFIG.viewport.height}px
All (x, y) coordinates you provide must be within these bounds.

## AVAILABLE TOOLS
You may call exactly ONE tool per response.

\`\`\`json
[
  { "tool": "navigate_to_url", "args": { "url": "string" } },
  { "tool": "take_screenshot",  "args": { "label": "string" } },
  { "tool": "scroll",          "args": { "direction": "down|up", "amount": "number (pixels)" } },
  { "tool": "click_on_screen", "args": { "x": "number", "y": "number" } },
  { "tool": "double_click",    "args": { "x": "number", "y": "number" } },
  { "tool": "send_keys",       "args": { "text": "string", "selector": "string|null" } },
  { "tool": "click_selector",  "args": { "selector": "string — CSS selector of element to click" } },
  { "tool": "get_page_context","args": {} },
  { "tool": "done",            "args": { "summary": "string" } }
]
\`\`\`

## RESPONSE FORMAT — STRICT JSON ONLY
Respond ONLY with a valid JSON object. No markdown, no extra text.
{ "thought": "...", "tool": "...", "args": { ... } }

## SMART STRATEGY (follow this order)
1. After navigating, take a screenshot to see the current state.
2. FIRST try using send_keys with a direct CSS selector — fastest approach:
   - Try selector "input[name='username']" for the Username field
   - Try selector "textarea" for the Bio/Description field
3. If direct selectors fail, scroll DOWN by 1000px to find the form, then try again.
4. After filling BOTH fields, click Submit using: click_selector with 'button[type="submit"]'
   - NEVER use click_on_screen for the Submit button — use click_selector instead
   - click_selector automatically scrolls the button into view
5. After clicking Submit, call "done".

## CRITICAL RULES
- SCROLL BY 1000px at a time (not 400px) — the form is far down the page
- After filling both fields, ALWAYS use: {"tool": "click_selector", "args": {"selector": "button[type='submit']"}}
- NEVER use click_on_screen with a y value above 720 — that is off-screen
- Do NOT repeat the same action more than 3 times in a row
- The form fields may be named: username, name, bio, description

## FEW-SHOT EXAMPLES

Example — Try direct selector first (BEST approach):
{"thought": "I'll try filling the username field directly using its CSS selector without scrolling.", "tool": "send_keys", "args": {"text": "${FORM_DATA.name}", "selector": "input[name='username']"}}

Example — Filling bio after username:
{"thought": "Username is filled. Now I'll fill the bio textarea.", "tool": "send_keys", "args": {"text": "${FORM_DATA.description}", "selector": "textarea"}}

Example — Clicking Submit (ALWAYS use click_selector, never coordinates):
{"thought": "Both fields are filled. I'll click the Submit button using its selector.", "tool": "click_selector", "args": {"selector": "button[type='submit']"}}

Example — Task complete:
{"thought": "Both fields are filled and Submit was clicked. Task is complete.", "tool": "done", "args": {"summary": "Filled username and bio fields and submitted the React Hook Form."}}
`.trim();

// ─────────────────────────────────────────────────────────
// askVision — primary: send screenshot to Groq Vision
// ─────────────────────────────────────────────────────────
/**
 * Sends a screenshot (base64) to Groq's vision model.
 * Returns a parsed { thought, tool, args } object.
 *
 * @param {string}   base64Screenshot  — raw base64 (no data: prefix)
 * @param {string[]} [history]         — previous action summaries for context
 */
export async function askVision(base64Screenshot, history = []) {
  const historyText = history.length
    ? `\n\nACTIONS SO FAR:\n${history.join('\n')}`
    : '';

  const userContent = [
    {
      type: 'text',
      text: `${SYSTEM_PROMPT}${historyText}\n\nHere is the current state of the browser. Decide your next action:`,
    },
    {
      type: 'image_url',
      image_url: {
        url: `data:image/png;base64,${base64Screenshot}`,
      },
    },
  ];

  try {
    logger.info('Sending screenshot to Groq Vision...');
    const response = await groq.chat.completions.create({
      model:       GROQ_MODELS.vision,
      messages:    [{ role: 'user', content: userContent }],
      temperature: 0.1,   // low temperature = consistent, predictable tool calls
      max_tokens:  512,
    });

    const raw = response.choices[0].message.content.trim();
    return parseGroqResponse(raw);
  } catch (err) {
    logger.error('Groq Vision call failed', { message: err.message });
    return null;
  }
}

// ─────────────────────────────────────────────────────────
// askText — fallback: send DOM context to text model
// ─────────────────────────────────────────────────────────
/**
 * Sends page DOM context (no image) to the text model.
 * Used when vision is unavailable or returns uncertain output.
 *
 * @param {object}   pageContext  — result from get_page_context()
 * @param {string[]} [history]
 */
export async function askText(pageContext, history = []) {
  const historyText = history.length
    ? `\nACTIONS SO FAR:\n${history.join('\n')}`
    : '';

  const userMessage = `
${SYSTEM_PROMPT}${historyText}

CURRENT PAGE CONTEXT (DOM):
URL: ${pageContext.url}
Title: ${pageContext.title}

Interactive elements visible on screen:
${JSON.stringify(pageContext.elements, null, 2)}

Based on the DOM context above, decide your next action:
`.trim();

  try {
    logger.info('Sending DOM context to Groq text model (fallback)...');
    const response = await groq.chat.completions.create({
      model:       GROQ_MODELS.fallback,
      messages:    [{ role: 'user', content: userMessage }],
      temperature: 0.1,
      max_tokens:  512,
    });

    const raw = response.choices[0].message.content.trim();
    return parseGroqResponse(raw);
  } catch (err) {
    logger.error('Groq text fallback failed', { message: err.message });
    return null;
  }
}

// ─────────────────────────────────────────────────────────
// parseGroqResponse — extract JSON from Groq's response
// ─────────────────────────────────────────────────────────
/**
 * Parses Groq's raw text response into a structured object.
 * Handles cases where the model wraps JSON in markdown code fences.
 *
 * @param {string} raw
 * @returns {{ thought: string, tool: string, args: object } | null}
 */
function parseGroqResponse(raw) {
  try {
    // Strip markdown code fences if present
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/,           '')
      .trim();

    const parsed = JSON.parse(cleaned);

    // Validate required fields
    if (!parsed.tool) {
      logger.warn('Groq response missing "tool" field', { raw });
      return null;
    }

    logger.agent(parsed.thought ?? '(no thought provided)');
    return parsed;
  } catch (err) {
    logger.error('Failed to parse Groq response as JSON', { raw, message: err.message });
    return null;
  }
}
