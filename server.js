/**
 * server.js
 * ─────────────────────────────────────────────────────────
 * Express API server for the Browser Automation Agent UI.
 *
 * Endpoints:
 *   POST /api/run          — Start a task (youtube / chatgpt / clone)
 *   GET  /api/stream/:id   — SSE stream of live logs for a task
 *   GET  /api/screenshots  — List latest screenshots
 *   GET  /screenshots/:f   — Serve a screenshot file
 */

import 'dotenv/config';
import express    from 'express';
import { spawn }  from 'child_process';
import path       from 'path';
import fs         from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app  = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Serve screenshots directory
const SCREENSHOTS_DIR = path.join(__dirname, 'screenshots');
if (!fs.existsSync(SCREENSHOTS_DIR)) fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
app.use('/screenshots', express.static(SCREENSHOTS_DIR));

// ── In-memory task store ──────────────────────────────────
// taskId → { logs: string[], done: boolean, success: boolean, clients: Set }
const tasks = new Map();
let taskCounter = 0;

// ─────────────────────────────────────────────────────────
// POST /api/run
// Body: { task: 'youtube'|'chatgpt'|'clone', arg?: string }
// ─────────────────────────────────────────────────────────
app.post('/api/run', (req, res) => {
  const { task, arg } = req.body;

  // Validate
  if (!['youtube', 'chatgpt', 'clone'].includes(task)) {
    return res.status(400).json({ error: 'Invalid task. Use: youtube, chatgpt, clone' });
  }
  if (task === 'youtube' && !arg?.trim()) {
    return res.status(400).json({ error: 'YouTube task requires a search title.' });
  }
  if (task === 'clone' && (!arg?.trim() || !arg.startsWith('http'))) {
    return res.status(400).json({ error: 'Clone task requires a valid URL starting with http.' });
  }

  const taskId = `task-${++taskCounter}`;
  const taskData = { logs: [], done: false, success: false, clients: new Set(), startTime: Date.now() };
  tasks.set(taskId, taskData);

  // Build CLI args
  const cliArgs = ['agent.js', `--${task}`];
  if (arg?.trim()) cliArgs.push(arg.trim());

  // Spawn the agent process
  const proc = spawn('node', cliArgs, {
    cwd: __dirname,
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const push = (line) => {
    taskData.logs.push(line);
    // Broadcast to all connected SSE clients
    taskData.clients.forEach(client => {
      client.write(`data: ${JSON.stringify({ line })}\n\n`);
    });
  };

  proc.stdout.on('data', chunk => {
    chunk.toString().split('\n').forEach(l => { if (l) push(l); });
  });
  proc.stderr.on('data', chunk => {
    chunk.toString().split('\n').forEach(l => { if (l) push(`[STDERR] ${l}`); });
  });

  proc.on('close', code => {
    taskData.done    = true;
    taskData.success = code === 0;
    taskData.elapsed = Date.now() - taskData.startTime;

    const doneMsg = code === 0
      ? `✅ Task finished successfully (${(taskData.elapsed / 1000).toFixed(1)}s)`
      : `❌ Task exited with code ${code} (${(taskData.elapsed / 1000).toFixed(1)}s)`;

    push(doneMsg);
    taskData.clients.forEach(client => {
      client.write(`data: ${JSON.stringify({ line: doneMsg, done: true, success: taskData.success })}\n\n`);
      client.end();
    });
    taskData.clients.clear();
  });

  res.json({ taskId });
});

// ─────────────────────────────────────────────────────────
// GET /api/stream/:taskId  (Server-Sent Events)
// ─────────────────────────────────────────────────────────
app.get('/api/stream/:taskId', (req, res) => {
  const taskData = tasks.get(req.params.taskId);
  if (!taskData) return res.status(404).json({ error: 'Task not found' });

  res.setHeader('Content-Type',  'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection',    'keep-alive');
  res.flushHeaders();

  // Send all buffered logs immediately (catch-up)
  taskData.logs.forEach(line => {
    res.write(`data: ${JSON.stringify({ line })}\n\n`);
  });

  // If already done, close immediately
  if (taskData.done) {
    res.write(`data: ${JSON.stringify({ done: true, success: taskData.success })}\n\n`);
    return res.end();
  }

  // Otherwise register as a live client
  taskData.clients.add(res);
  req.on('close', () => taskData.clients.delete(res));
});

// ─────────────────────────────────────────────────────────
// GET /api/screenshots — list latest 20 screenshots
// ─────────────────────────────────────────────────────────
app.get('/api/screenshots', (req, res) => {
  try {
    const files = fs.readdirSync(SCREENSHOTS_DIR)
      .filter(f => f.endsWith('.png'))
      .sort()
      .reverse()
      .slice(0, 20)
      .map(f => ({ name: f, url: `/screenshots/${f}` }));
    res.json(files);
  } catch {
    res.json([]);
  }
});

// ─────────────────────────────────────────────────────────
// GET /api/tasks/:taskId/status
// ─────────────────────────────────────────────────────────
app.get('/api/tasks/:taskId/status', (req, res) => {
  const t = tasks.get(req.params.taskId);
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ done: t.done, success: t.success, logCount: t.logs.length });
});

app.listen(PORT, () => {
  console.log(`\n🚀  Browser Automation UI running at http://localhost:${PORT}\n`);
});
