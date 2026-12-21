import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getDb } from './db/database.js';
import { createApiRouter } from './routes/api.js';
import { startDailyScheduler } from './scheduler/dailyJob.js';
import { seedDatabase } from './db/seed.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from backend/.env and repo root .env (platform env vars take precedence)
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

process.env.TZ = process.env.TZ || 'Asia/Dubai';

const PORT = Number(process.env.PORT || 4000);
const app = express();

app.use(cors());
app.use(express.json({ limit: '5mb' }));

const db = getDb();

// Auto-seed sample leads on first launch if database has 0 leads
const existingCount = db.prepare('SELECT COUNT(*) as c FROM leads').get().c;
if (existingCount === 0) {
  seedDatabase(db);
}

app.use('/api', createApiRouter(db));

// Serve built frontend static bundle if present
const frontendDist = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

startDailyScheduler(db);

app.listen(PORT, () => {
  console.log(`UAE Corporate Bank Account Daily Lead Finder API listening on http://localhost:${PORT}`);
});
