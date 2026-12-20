# UAE Corporate Bank Account — Daily Lead Finder

Full-stack web application that automatically extracts fresh buyer leads from Facebook & Instagram post/video/reel comments on a daily `Asia/Dubai` schedule and outputs clean, deduplicated contact lists focused on **Name, Mobile / WhatsApp Number, and Requirement**.

## Features

- **Strict 30-Day Freshness Filter (`backend/src/utils/dateFilter.js`):** Discards comments older than 30 days (`5w+`, `Xmo`, `Xy`, or exact dates older than `now - max_age_days`) before AI processing or database insertion. Supports both `30`-day full scan and `2`-day fast daily incremental mode.
- **Multi-Layer Deduplication (`backend/src/services/deduplicator.js`):** Normalizes FB/IG profile URLs and E.164 phone numbers (`+971...`), hashes comments (SHA-256) in `seen_comments`, and enforces uniqueness on both `normalized_profile_url` and `mobile_number`—appending new context instead of creating duplicates.
- **Two-Step Mobile / WhatsApp Extraction (`backend/src/services/contactExtractor.js`):** Extracts UAE (`+971`, `050/052/054/055/056/058`, `04`, spaced/spoken/Arabic digits, `wa.me/` links) and international numbers from comments (Step A) and public profile bios/contact fields (Step B with 5s–9s human delay).
- **Gemini 2.5 Flash Classifier (`backend/src/services/aiClassifier.js`):** Uses `@google/genai` (`gemini-2.5-flash`) with structured JSON output to filter out `COMPETITOR`, `SPAM`, and `IRRELEVANT` comments and summarize genuine buyer requirements.
- **Automated Daily Scheduler (`backend/src/scheduler/dailyJob.js`):** `node-cron` schedule (default `0 9 * * *` `Asia/Dubai`) editable from the UI, plus manual **"Run Today's Scan Now"** trigger and audit log (`daily_runs`).
- **Outreach-Focused React UI (`frontend/`):** Toggle between **With Mobile Number Only** and **All Buyer Leads**, one-click **Open WhatsApp Chat** (`https://wa.me/...`), Copy button, status tracking (`New`, `Contacted`, `Converted`, `Not Interested`), and one-click **Export Today's Leads (CSV / Excel-ready)**.

## Tech Stack

- **Backend:** Node.js, Express, SQLite (`better-sqlite3`), `node-cron`, Playwright, `@google/genai`, Axios
- **Frontend:** React (Vite), Tailwind CSS, Lucide Icons

## Quick Start

```bash
# 1. Install dependencies
npm run install:all

# 2. Configure environment variables
cp backend/.env.example backend/.env
# Edit backend/.env and add GEMINI_API_KEY (and optional APIFY_API_TOKEN)

# 3. Seed sample UAE corporate banking leads (optional)
npm run seed

# 4. Build frontend & start server on http://localhost:4000
npm run build:frontend
npm run start:backend
```

### Development Mode (Hot Reload)

```bash
npm run dev:backend   # API on http://localhost:4000
npm run dev:frontend  # Vite dev server on http://localhost:5173
```

### Run Verification Tests

```bash
npm test
```
