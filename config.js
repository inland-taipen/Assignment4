/**
 * config.js
 * ─────────────────────────────────────────────────────────
 * Central configuration for the automation agent.
 * Edit FORM_DATA to change what gets filled into the form.
 */

// ── Target task ───────────────────────────────────────────
export const TARGET_URL =
  'https://ui.shadcn.com/docs/forms/react-hook-form';

// ── Form values the agent will fill in ───────────────────
export const FORM_DATA = {
  name: 'Anika',
  description: 'AI-powered browser automation agent built with Playwright and Groq Vision.',
};

// ── Groq model configuration ──────────────────────────────
export const GROQ_MODELS = {
  /** Primary model — multimodal, sees screenshots */
  vision: 'meta-llama/llama-4-scout-17b-16e-instruct',
  /** Fallback model — text-only, reads DOM context */
  fallback: 'llama-3.3-70b-versatile',
};

// ── Browser settings ──────────────────────────────────────
export const BROWSER_CONFIG = {
  headless: false,        // true = invisible, false = visible window (good for viva)
  slowMo: 50,           // ms delay between actions — makes it easier to follow
  viewport: { width: 1280, height: 720 },
  defaultTimeout: 15_000,       // ms before Playwright gives up on an element
};

// ── Agent loop settings ───────────────────────────────────
export const AGENT_CONFIG = {
  maxSteps: 20,           // max actions before agent gives up
  screenshotDir: './screenshots',
  logDir: './logs',
  clonedDir: './cloned',   // output directory for cloned websites
};
