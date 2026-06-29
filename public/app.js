/* ═══════════════════════════════════════════════════════
   app.js — Browser Agent UI client logic
   ═══════════════════════════════════════════════════════ */

// ── State ─────────────────────────────────────────────────
let activeTask = null;   // current taskId
let eventSource = null;  // active SSE connection

// ── DOM refs ──────────────────────────────────────────────
const terminalBody  = document.getElementById('terminalBody');
const terminalTitle = document.getElementById('terminalTitle');
const globalStatus  = document.getElementById('globalStatus');
const galleryGrid   = document.getElementById('galleryGrid');
const lightbox      = document.getElementById('lightbox');
const lightboxImg   = document.getElementById('lightboxImg');
const lightboxCaption = document.getElementById('lightboxCaption');
const toast         = document.getElementById('toast');

// ─────────────────────────────────────────────────────────
// runTask — called by card buttons
// ─────────────────────────────────────────────────────────
async function runTask(task) {
  // Gather arg
  let arg = null;
  if (task === 'youtube') {
    arg = document.getElementById('youtubeQuery').value.trim();
    if (!arg) { showToast('⚠️ Please enter a YouTube search title.'); return; }
  }
  if (task === 'clone') {
    arg = document.getElementById('cloneUrl').value.trim();
    if (!arg) { showToast('⚠️ Please enter a URL to clone.'); return; }
    if (!arg.startsWith('http')) { showToast('⚠️ URL must start with http:// or https://'); return; }
  }

  // Close any previous SSE stream
  if (eventSource) { eventSource.close(); eventSource = null; }

  // Reset terminal
  clearTerminal();
  setStatus('running', `Running ${task}…`);
  setCardState(task, 'running');
  setBtnLoading(task, true);
  setTerminalTitle(`agent.js --${task}${arg ? ' "' + arg + '"' : ''}`);

  appendLog('divider', '─'.repeat(56));
  appendLog('info', `▶ Starting task: ${task.toUpperCase()}${arg ? ' → "' + arg + '"' : ''}`);

  // POST to API
  let taskId;
  try {
    const res  = await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, arg }),
    });
    const data = await res.json();
    if (!res.ok) { throw new Error(data.error || 'Server error'); }
    taskId = data.taskId;
    activeTask = taskId;
  } catch (err) {
    appendLog('error', `❌ Failed to start task: ${err.message}`);
    setStatus('error', 'Error');
    setCardState(task, 'done-error');
    setBtnLoading(task, false);
    return;
  }

  // Open SSE stream
  eventSource = new EventSource(`/api/stream/${taskId}`);

  eventSource.onmessage = (e) => {
    const msg = JSON.parse(e.data);

    if (msg.line) {
      appendLog(classifyLine(msg.line), msg.line);
      scrollTerminalToBottom();
    }

    if (msg.done) {
      eventSource.close();
      eventSource = null;
      setBtnLoading(task, false);

      if (msg.success) {
        setStatus('success', 'Done');
        setCardState(task, 'done-success');
        showToast(`✅ ${task} task completed!`);
      } else {
        setStatus('error', 'Failed');
        setCardState(task, 'done-error');
        showToast(`❌ ${task} task failed. Check the terminal.`);
      }

      // Auto-refresh screenshots after task ends
      setTimeout(loadScreenshots, 1000);
    }
  };

  eventSource.onerror = () => {
    appendLog('warn', '⚠ Connection to agent stream lost.');
    eventSource.close();
    eventSource = null;
    setBtnLoading(task, false);
    setStatus('idle', 'Idle');
  };
}

// ─────────────────────────────────────────────────────────
// Log colouriser — maps raw log line to a CSS class
// ─────────────────────────────────────────────────────────
function classifyLine(line) {
  const l = line.toLowerCase();
  if (l.includes('✅') || l.includes('task finished successfully')) return 'done-ok';
  if (l.includes('❌') || l.includes('task exited'))               return 'done-err';
  if (l.includes('[success]') || l.includes('🎉'))                 return 'success';
  if (l.includes('[error]'))                                        return 'error';
  if (l.includes('[warn]'))                                         return 'warn';
  if (l.includes('[tool]') || l.includes('🔧'))                    return 'tool';
  if (l.includes('[agent]'))                                        return 'agent';
  if (line.startsWith('─') || line.startsWith('━'))                return 'divider';
  return 'info';
}

// ─────────────────────────────────────────────────────────
// Terminal helpers
// ─────────────────────────────────────────────────────────
function appendLog(cls, text) {
  const line = document.createElement('div');
  line.className = `term-line ${cls}`;
  line.innerHTML = `<span class="term-prompt">›</span><span class="term-text">${escHtml(text)}</span>`;
  terminalBody.appendChild(line);
}

function clearTerminal() {
  terminalBody.innerHTML = '';
}

function scrollTerminalToBottom() {
  terminalBody.scrollTop = terminalBody.scrollHeight;
}

function setTerminalTitle(title) {
  terminalTitle.textContent = title;
}

// ─────────────────────────────────────────────────────────
// Status & card state helpers
// ─────────────────────────────────────────────────────────
function setStatus(state, label) {
  const dot   = globalStatus.querySelector('.status-dot');
  const lbl   = globalStatus.querySelector('.status-label');
  dot.className = `status-dot ${state}`;
  lbl.textContent = label;
}

function setCardState(task, state) {
  ['youtube','chatgpt','clone'].forEach(t => {
    document.getElementById(`card-${t}`).classList.remove('running','done-success','done-error');
  });
  document.getElementById(`card-${task}`).classList.add(state);
}

function setBtnLoading(task, loading) {
  const btn     = document.getElementById(`btn-${task}`);
  const spinner = btn.querySelector('.btn-spinner');
  const icon    = btn.querySelector('.btn-icon');
  const lbl     = btn.querySelector('.btn-label');

  btn.disabled = loading;
  spinner.classList.toggle('hidden', !loading);
  icon.classList.toggle('hidden', loading);
  lbl.textContent = loading ? 'Running…' : 'Run Task';
}

// ─────────────────────────────────────────────────────────
// Screenshot gallery
// ─────────────────────────────────────────────────────────
async function loadScreenshots() {
  try {
    const res   = await fetch('/api/screenshots');
    const files = await res.json();

    if (!files.length) {
      galleryGrid.innerHTML = '<div class="gallery-empty">No screenshots yet. Run a task to capture them.</div>';
      return;
    }

    galleryGrid.innerHTML = '';
    files.forEach(f => {
      const item = document.createElement('div');
      item.className = 'gallery-item';
      item.innerHTML = `
        <img src="${f.url}?t=${Date.now()}" alt="${escHtml(f.name)}" loading="lazy" />
        <div class="gallery-caption">${escHtml(f.name)}</div>
      `;
      item.addEventListener('click', () => openLightbox(f.url, f.name));
      galleryGrid.appendChild(item);
    });
  } catch {
    galleryGrid.innerHTML = '<div class="gallery-empty">Failed to load screenshots.</div>';
  }
}

function openLightbox(url, name) {
  lightboxImg.src = url;
  lightboxCaption.textContent = name;
  lightbox.classList.remove('hidden');
}

function closeLightbox() {
  lightbox.classList.add('hidden');
  lightboxImg.src = '';
}

// Close lightbox on Escape
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLightbox(); });

// ─────────────────────────────────────────────────────────
// Toast notifications
// ─────────────────────────────────────────────────────────
let toastTimer = null;
function showToast(msg, duration = 3500) {
  toast.textContent = msg;
  toast.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), duration);
}

// ─────────────────────────────────────────────────────────
// Utility
// ─────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────
loadScreenshots();

// Allow pressing Enter to run YouTube / Clone tasks
document.getElementById('youtubeQuery').addEventListener('keydown', e => {
  if (e.key === 'Enter') runTask('youtube');
});
document.getElementById('cloneUrl').addEventListener('keydown', e => {
  if (e.key === 'Enter') runTask('clone');
});
