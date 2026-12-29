import fs from 'node:fs';
import path from 'node:path';
import express, { Application, NextFunction, Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import multer from 'multer';
import {
  FRONTEND_DIST_DIR,
  MEDIA_ROOT,
  STUDIO_RENDERS_DIR,
  ensureLocalDirectories,
} from './config/local-paths';
import { getLanUrls } from './config/network';
import { chatRoutes } from './routes/chat.routes';
import { mediaRoutes } from './routes/media.routes';
import { redditRoutes } from './routes/reddit.routes';
import { studioRoutes } from './routes/studio.routes';
import { userRoutes } from './routes/user.routes';
import { authRoutes } from './services/auth.routes';
import { getEarshotStatus } from './services/earshot.service';
import {
  configureMediaBinaries,
  isRenderBusy,
} from './services/hyperframes-render.service';

dotenv.config();
ensureLocalDirectories();
const mediaBinaries = configureMediaBinaries();

const API_ROUTE_PREFIXES = [
  '/studio',
  '/reddit',
  '/chat',
  '/users',
  '/sessions',
  '/health',
  '/render',
];

const FRONTEND_INDEX_FILE = path.join(FRONTEND_DIST_DIR, 'index.html');

const app: Application = express();

app.use(
  cors({
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['X-Saved-Video-Path', 'X-Saved-Sfx-Wav-Path'],
    optionsSuccessStatus: 200,
  }),
);

app.use(express.json({ limit: '10mb' }));

// Health check unificado (API + Render HyperFrames + FFmpeg + Earshot + Rede LAN)
app.get('/health', async (_req: Request, res: Response) => {
  const earshot = await getEarshotStatus();
  const port = Number(process.env.PORT || 3000);
  res.status(200).json({
    status: 'ok',
    mode: 'localhost-unified',
    engine: 'hyperframes-producer',
    version: '0.10.70',
    ffmpegReady: mediaBinaries.ffmpegReady,
    earshotReady: earshot.available,
    earshotHint: earshot.installHint,
    nodeVersion: process.version,
    busy: isRenderBusy(),
    frontendServed: fs.existsSync(FRONTEND_INDEX_FILE),
    networkUrls: getLanUrls(port),
    paths: {
      mediaDir: MEDIA_ROOT,
      rendersDir: STUDIO_RENDERS_DIR,
    },
    timestamp: new Date(),
  });
});

app.use(userRoutes);
app.use(authRoutes);
app.use(chatRoutes);
app.use(redditRoutes);
app.use(studioRoutes);
app.use(mediaRoutes);

// Em modo LAN/build (npm run start:lan), o próprio Express serve o frontend compilado
if (fs.existsSync(FRONTEND_INDEX_FILE)) {
  app.use(express.static(FRONTEND_DIST_DIR));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    const isApiRequest = API_ROUTE_PREFIXES.some(
      (prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`),
    );
    if (isApiRequest) {
      next();
      return;
    }
    res.sendFile(FRONTEND_INDEX_FILE);
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    const detail =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Arquivo muito grande (limite local: 2 GB).'
        : `Erro no upload: ${err.message}`;
    res.status(400).json({ message: detail });
    return;
  }
  const message = err instanceof Error ? err.message : 'Erro interno no servidor local.';
  res.status(500).json({ message });
});

export { app };
