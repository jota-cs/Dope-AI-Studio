import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { MediaController } from '../controllers/media.controller';

const UPLOAD_TMP_DIR = path.join(os.tmpdir(), 'dope-local-uploads');
fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });

const upload = multer({
  dest: UPLOAD_TMP_DIR,
  limits: {
    fileSize: 2 * 1024 * 1024 * 1024, // 2GB para vídeos locais longos
    fieldSize: 20 * 1024 * 1024, // HTML/JSON até 20MB
  },
});

const mediaRoutes = Router();
const mediaController = new MediaController();

// Render unificado HyperFrames + FFmpeg SFX/Ducking
mediaRoutes.get('/render/status', mediaController.renderStatus);
mediaRoutes.post(
  '/render',
  upload.fields([
    { name: 'audio', maxCount: 1 },
    { name: 'backgroundVideo', maxCount: 1 },
  ]),
  mediaController.renderVideo,
);

// Biblioteca local de SFX + streaming
mediaRoutes.get('/studio/sfx/library', mediaController.listSfxLibrary);
mediaRoutes.get('/studio/media/sfx/file/:id', mediaController.streamSfxFile);
mediaRoutes.post('/studio/sfx/upload', upload.single('file'), mediaController.uploadCustomSfx);

// Openverse (busca online + download com cache local em media/sfx/openverse)
mediaRoutes.get('/studio/sfx/openverse/search', mediaController.searchOpenverse);
mediaRoutes.post('/studio/sfx/openverse/import', mediaController.importOpenverse);

// Earshot opcional (CPU local)
mediaRoutes.get('/studio/sfx/earshot/status', mediaController.earshotStatus);
mediaRoutes.post('/studio/sfx/earshot/generate', mediaController.earshotGenerate);
mediaRoutes.post('/studio/sfx/earshot/critique', mediaController.earshotCritique);

// Vídeos de fundo locais (media/backgrounds/)
mediaRoutes.get('/studio/backgrounds/library', mediaController.listBackgrounds);
mediaRoutes.get('/studio/media/backgrounds/file/:id', mediaController.streamBackgroundFile);
mediaRoutes.post(
  '/studio/backgrounds/upload',
  upload.single('file'),
  mediaController.uploadBackground,
);

export { mediaRoutes };
