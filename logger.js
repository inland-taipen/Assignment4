/**
 * logger.js
 * ─────────────────────────────────────────────────────────
 * Structured logger for the automation agent.
 * Writes human-readable logs to console AND to logs/agent.log.
 * Every log entry is time-stamped and tagged with a level.
 */

import fs from 'fs';
import path from 'path';

// ── Ensure logs directory exists ──────────────────────────
const LOG_DIR = './logs';
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

const LOG_FILE = path.join(LOG_DIR, 'agent.log');

// ── ANSI colour codes for pretty console output ───────────
const COLOURS = {
  INFO:    '\x1b[36m',  // cyan
  SUCCESS: '\x1b[32m',  // green
  WARN:    '\x1b[33m',  // yellow
  ERROR:   '\x1b[31m',  // red
  AGENT:   '\x1b[35m',  // magenta  — agent "thoughts"
  TOOL:    '\x1b[34m',  // blue     — tool calls
  RESET:   '\x1b[0m',
};

/**
 * Core log function used by all exported helpers.
 * @param {string} level  - INFO | SUCCESS | WARN | ERROR | AGENT | TOOL
 * @param {string} message
 * @param {object} [meta] - Optional extra data to print / persist
 */
function log(level, message, meta = null) {
  const timestamp = new Date().toISOString();
  const colour    = COLOURS[level] ?? COLOURS.INFO;

  // ── Console output ─────────────────────────────────────
  const prefix = `${colour}[${level}]${COLOURS.RESET}`;
  console.log(`${prefix} ${timestamp} — ${message}`);
  if (meta) console.log('         ', JSON.stringify(meta, null, 2));

  // ── File output (plain text) ───────────────────────────
  const line = `[${level}] ${timestamp} — ${message}${meta ? ' | ' + JSON.stringify(meta) : ''}\n`;
  fs.appendFileSync(LOG_FILE, line, 'utf8');
}

// ── Exported convenience methods ──────────────────────────
export const logger = {
  info:    (msg, meta) => log('INFO',    msg, meta),
  success: (msg, meta) => log('SUCCESS', msg, meta),
  warn:    (msg, meta) => log('WARN',    msg, meta),
  error:   (msg, meta) => log('ERROR',   msg, meta),

  /** Log an agent "thought" (Groq's reasoning) */
  agent:   (thought)   => log('AGENT',   `🤖 ${thought}`),

  /** Log a tool invocation with its arguments */
  tool:    (name, args) => log('TOOL', `🔧 ${name}`, args),

  /** Print a clear section divider */
  divider: (label = '') => {
    const line = `\n${'─'.repeat(60)}${label ? '  ' + label : ''}\n`;
    console.log('\x1b[90m' + line + COLOURS.RESET);
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  },
};
