# Website Automation Agent 🤖

An intelligent browser automation agent that uses **Playwright** for browser control and **Groq's Vision AI** to *see* and interact with web pages autonomously — just like a human would.

## What It Does

The agent navigates to [shadcn/ui React Hook Form docs](https://ui.shadcn.com/docs/forms/react-hook-form), locates the live form demo, fills in the **Name** and **Description** fields, and submits the form — all without any human input.

---

## Architecture

```
agent.js          ← Orchestrator: runs the vision loop
  │
  ├── tools.js         ← 8 browser tools (Playwright)
  ├── groq_client.js   ← Groq Vision + Text API wrapper
  ├── config.js        ← URLs, form values, model names
  └── logger.js        ← Colour-coded console + file logs
```

### Agent Decision Loop

```
Take Screenshot → Send to Groq Vision → Parse JSON tool call → Execute tool → Repeat
       ↓ if vision fails
Extract DOM text → Send to Groq Text → Parse JSON tool call → Execute tool → Repeat
```

Every screenshot is saved to `/screenshots/` and every decision is logged to `/logs/agent.log`.

---

## Setup

### 1. Install dependencies

```bash
npm install
npx playwright install chromium
```

### 2. Add your Groq API key

Edit the `.env` file:

```
GROQ_API_KEY=your_actual_key_here
```

Get a free key at [console.groq.com](https://console.groq.com).

### 3. Run the agent

```bash
node agent.js
```

A browser window will open and you can watch the agent work in real time.

---

## Configuration

Edit [`config.js`](./config.js) to customise:

| Setting | Default | Description |
|---------|---------|-------------|
| `FORM_DATA.name` | `"Anika"` | Value for the Name field |
| `FORM_DATA.description` | `"AI-powered browser automation..."` | Value for the Description field |
| `BROWSER_CONFIG.headless` | `false` | `true` = invisible browser |
| `BROWSER_CONFIG.slowMo` | `50` | Delay (ms) between actions |
| `AGENT_CONFIG.maxSteps` | `20` | Maximum actions before giving up |

---

## The 8 Tools

| Tool | Description |
|------|-------------|
| `open_browser` | Launch Chromium browser |
| `navigate_to_url` | Navigate to a URL |
| `take_screenshot` | Capture viewport → save PNG + return base64 for Groq Vision |
| `click_on_screen(x, y)` | Click at pixel coordinates |
| `send_keys(text, selector)` | Type text into a form field |
| `scroll(direction, amount)` | Scroll the page |
| `double_click(x, y)` | Double-click at pixel coordinates |
| `get_page_context` | Extract DOM elements as text (fallback for vision) |

---

## AI Models Used

| Role | Model |
|------|-------|
| **Vision** — sees screenshots and decides actions | `meta-llama/llama-4-scout-17b-16e-instruct` |
| **Fallback** — reads DOM text when vision fails | `llama-3.3-70b-versatile` |

Both models are served by Groq for ultra-low latency inference.

---

## Output

After running, you'll find:
- **`/screenshots/`** — timestamped PNG of every agent step + a `FINAL_completed.png`
- **`/logs/agent.log`** — full decision trail with thoughts, tool calls, and results

---

## Error Handling

- Network/navigation failures → logged and agent exits cleanly
- Vision model failure → automatic fallback to DOM text reasoning
- Element not found → Playwright timeout with descriptive error message
- Max steps exceeded → agent stops, saves "incomplete" screenshot, prints history
- Missing API key → immediate error with clear message before browser launches

---

## Dependencies

```json
{
  "playwright": "^1.45.0",
  "groq-sdk": "^0.13.0",
  "dotenv": "^16.4.5"
}
```
