import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Request, Response } from 'express';
import { z } from 'zod';
import { EarshotService, getEarshotStatus } from '../services/earshot.service';
import {
  getRenderStatus,
  isRenderBusy,
  runHyperframesRender,
  type RenderSfxConfigInput,
} from '../services/hyperframes-render.service';
import {
  LocalMediaService,
  SFX_CATEGORIES,
  getAudioMimeType,
  getVideoMimeType,
  type SfxCategory,
  type SfxPack,
} from '../services/local-media.service';
import { OpenverseSfxService } from '../services/openverse-sfx.service';

const renderFieldsSchema = z.object({
  html: z.string().min(20, 'O HTML da composição HyperFrames é obrigatório.'),
  hyperframesJson: z.string().optional(),
  fps: z.enum(['30', '60']).optional().default('30'),
  quality: z.enum(['draft', 'standard', 'high']).optional().default('standard'),
  format: z.enum(['mp4', 'webm']).optional().default('mp4'),
  titleHint: z.string().max(160).optional(),
  localBackgroundId: z.string().max(512).optional(),
  sfxConfigJson: z.string().max(500_000).optional(),
});

const sfxConfigSchema = z.object({
  enabled: z.boolean().default(true),
  autoDucking: z.boolean().default(true),
  exportSfxWav: z.boolean().default(false),
  tracks: z
    .array(
      z.object({
        assetId: z.string().min(1).max(512),
        startSec: z.number().finite().min(0).max(7200),
        volume: z.number().finite().min(0).max(1.5),
      }),
    )
    .max(40)
    .default([]),
});

const sfxLibraryQuerySchema = z.object({
  category: z.enum(SFX_CATEGORIES).optional(),
  pack: z.enum(['starter', 'openverse', 'custom']).optional(),
  theme: z.string().max(60).optional(),
  q: z.string().max(120).optional(),
});

const openverseSearchQuerySchema = z.object({
  q: z.string().min(1, 'Informe um termo de busca.').max(120),
  license: z.enum(['cc0', 'commercial']).optional().default('cc0'),
  page: z.coerce.number().int().min(1).max(20).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(20).optional().default(12),
});

const openverseImportSchema = z.object({
  openverseId: z.string().min(1).max(120),
  title: z.string().min(1).max(200),
  audioUrl: z.string().url('URL de áudio inválida.').max(1500),
  creator: z.string().max(200).optional(),
  license: z.string().max(40).optional(),
  attribution: z.string().max(600).optional(),
  category: z.enum(SFX_CATEGORIES).optional(),
  filetype: z.string().max(20).optional(),
});

const uploadSfxBodySchema = z.object({
  name: z.string().max(120).optional(),
  category: z.enum(SFX_CATEGORIES).optional(),
});

const uploadBgBodySchema = z.object({
  label: z.string().max(120).optional(),
});

const earshotGenerateSchema = z.object({
  prompt: z.string().min(3, 'Descreva o efeito sonoro desejado.').max(300),
  name: z.string().max(120).optional(),
  category: z.enum(SFX_CATEGORIES).optional(),
});

const earshotCritiqueSchema = z.object({
  filePath: z.string().max(1000).optional(),
});

async function safeUnlink(filePath?: string): Promise<void> {
  if (!filePath) return;
  try {
    await fsp.unlink(filePath);
  } catch {
    // Arquivo já removido.
  }
}

export class MediaController {
  private localMedia = new LocalMediaService();
  private openverse = new OpenverseSfxService();
  private earshot = new EarshotService();

  renderStatus = (_req: Request, res: Response): void => {
    res.status(200).json(getRenderStatus());
  };

  renderVideo = async (req: Request, res: Response): Promise<void> => {
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const audioFile = files?.audio?.[0];
    const bgVideoFile = files?.backgroundVideo?.[0];

    const cleanupUploads = async (): Promise<void> => {
      await Promise.all([safeUnlink(audioFile?.path), safeUnlink(bgVideoFile?.path)]);
    };

    if (isRenderBusy()) {
      await cleanupUploads();
      res.status(409).json({
        message: 'O servidor já está renderizando outro vídeo. Aguarde concluir.',
      });
      return;
    }

    try {
      const parsed = renderFieldsSchema.parse(req.body);
      const fpsNum: 30 | 60 = parsed.fps === '60' ? 60 : 30;

      let sfxConfig: RenderSfxConfigInput | undefined;
      if (parsed.sfxConfigJson && parsed.sfxConfigJson.trim().length > 0) {
        const rawSfx: unknown = JSON.parse(parsed.sfxConfigJson);
        sfxConfig = sfxConfigSchema.parse(rawSfx);
      }

      const result = await runHyperframesRender({
        html: parsed.html,
        hyperframesJson: parsed.hyperframesJson,
        fps: fpsNum,
        quality: parsed.quality,
        format: parsed.format,
        titleHint: parsed.titleHint,
        audioTempPath: audioFile?.path,
        audioFilename: audioFile?.originalname,
        backgroundVideoTempPath: bgVideoFile?.path,
        backgroundVideoFilename: bgVideoFile?.originalname,
        localBackgroundId: parsed.localBackgroundId?.trim() || undefined,
        sfxConfig,
      });

      await cleanupUploads();

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.setHeader('X-Saved-Video-Path', encodeURI(result.savedVideoPath));
      if (result.savedSfxWavPath) {
        res.setHeader('X-Saved-Sfx-Wav-Path', encodeURI(result.savedSfxWavPath));
      }

      const stat = await fsp.stat(result.outputPath);
      res.setHeader('Content-Length', String(stat.size));

      const stream = fs.createReadStream(result.outputPath);
      let cleaned = false;
      const runCleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        void result.cleanup();
      };

      stream.on('close', runCleanup);
      stream.on('error', (streamErr) => {
        console.error('[render] Erro no stream de saída:', streamErr);
        runCleanup();
        if (!res.headersSent) {
          res.status(500).json({ message: 'Erro ao transmitir o vídeo renderizado.' });
        } else {
          res.destroy(streamErr);
        }
      });
      res.on('close', runCleanup);
      stream.pipe(res);
    } catch (error: unknown) {
      await cleanupUploads();
      if (error instanceof z.ZodError) {
        res.status(400).json({
          message: 'Parâmetros inválidos para renderização HyperFrames.',
          errors: error.errors,
        });
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Erro interno ao renderizar vídeo.';
      console.error('[render] Falha no /render:', message);
      res.status(500).json({ message });
    }
  };

  listSfxLibrary = (req: Request, res: Response): void => {
    try {
      const filters = sfxLibraryQuerySchema.parse(req.query);
      const items = this.localMedia.listSfxAssets({
        category: filters.category as SfxCategory | undefined,
        pack: filters.pack as SfxPack | undefined,
        theme: filters.theme,
        q: filters.q,
      });
      const themes = Array.from(
        new Set(items.map((item) => item.theme).filter((t): t is string => Boolean(t))),
      ).sort();
      res.status(200).json({
        count: items.length,
        themes,
        categories: SFX_CATEGORIES,
        items,
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: 'Filtros inválidos.', errors: error.errors });
        return;
      }
      res.status(500).json({
        message: error instanceof Error ? error.message : 'Erro ao listar biblioteca de SFX.',
      });
    }
  };

  streamSfxFile = (req: Request, res: Response): void => {
    const filePath = this.localMedia.resolveSfxFilePath(req.params.id || '');
    if (!filePath) {
      res.status(404).json({ message: 'Efeito sonoro não encontrado.' });
      return;
    }
    const stat = fs.statSync(filePath);
    res.setHeader('Content-Type', getAudioMimeType(filePath));
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    fs.createReadStream(filePath).pipe(res);
  };

  uploadCustomSfx = async (req: Request, res: Response): Promise<void> => {
    const file = req.file;
    try {
      if (!file) {
        res.status(400).json({ message: 'Envie um arquivo de áudio.' });
        return;
      }
      const parsed = uploadSfxBodySchema.parse(req.body || {});
      const asset = await this.localMedia.saveUploadedCustomSfx(file.path, file.originalname, parsed);
      res.status(201).json(asset);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: 'Dados inválidos.', errors: error.errors });
        return;
      }
      res.status(500).json({
        message: error instanceof Error ? error.message : 'Erro ao salvar SFX customizado.',
      });
    } finally {
      await safeUnlink(file?.path);
    }
  };

  searchOpenverse = async (req: Request, res: Response): Promise<void> => {
    try {
      const parsed = openverseSearchQuerySchema.parse(req.query);
      const data = await this.openverse.search({
        q: parsed.q,
        licenseFilter: parsed.license,
        page: parsed.page,
        pageSize: parsed.pageSize,
      });
      res.status(200).json(data);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: 'Parâmetros inválidos.', errors: error.errors });
        return;
      }
      res.status(502).json({
        message: error instanceof Error ? error.message : 'Falha ao consultar API do Openverse.',
      });
    }
  };

  importOpenverse = async (req: Request, res: Response): Promise<void> => {
    try {
      const parsed = openverseImportSchema.parse(req.body);
      const asset = await this.openverse.importToLocal(parsed);
      res.status(201).json(asset);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: 'Payload inválido.', errors: error.errors });
        return;
      }
      res.status(502).json({
        message: error instanceof Error ? error.message : 'Falha ao baixar áudio do Openverse.',
      });
    }
  };

  earshotStatus = async (_req: Request, res: Response): Promise<void> => {
    const status = await getEarshotStatus(true);
    res.status(200).json(status);
  };

  earshotGenerate = async (req: Request, res: Response): Promise<void> => {
    try {
      const parsed = earshotGenerateSchema.parse(req.body);
      const asset = await this.earshot.generateSfx(parsed);
      res.status(201).json(asset);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: 'Dados inválidos.', errors: error.errors });
        return;
      }
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({
        message: error instanceof Error ? error.message : 'Falha ao gerar SFX com Earshot.',
      });
    }
  };

  earshotCritique = async (req: Request, res: Response): Promise<void> => {
    try {
      const parsed = earshotCritiqueSchema.parse(req.body || {});
      const report = await this.earshot.critiqueRender(parsed.filePath);
      res.status(200).json(report);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: 'Dados inválidos.', errors: error.errors });
        return;
      }
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({
        message: error instanceof Error ? error.message : 'Falha ao analisar render com Earshot.',
      });
    }
  };

  listBackgrounds = (_req: Request, res: Response): void => {
    try {
      const items = this.localMedia.listLocalBackgrounds();
      res.status(200).json({ count: items.length, items });
    } catch (error: unknown) {
      res.status(500).json({
        message: error instanceof Error ? error.message : 'Erro ao listar vídeos de fundo.',
      });
    }
  };

  streamBackgroundFile = (req: Request, res: Response): void => {
    const filePath = this.localMedia.resolveBackgroundFilePath(req.params.id || '');
    if (!filePath) {
      res.status(404).json({ message: 'Vídeo de fundo não encontrado.' });
      return;
    }
    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const range = req.headers.range;
    const mimeType = getVideoMimeType(filePath);

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;
      if (Number.isNaN(start) || start >= totalSize) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const safeEnd = Math.min(end, totalSize - 1);
      const chunkSize = safeEnd - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${safeEnd}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mimeType,
      });
      fs.createReadStream(filePath, { start, end: safeEnd }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Length': totalSize,
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(filePath).pipe(res);
  };

  uploadBackground = async (req: Request, res: Response): Promise<void> => {
    const file = req.file;
    try {
      if (!file) {
        res.status(400).json({ message: 'Envie um arquivo de vídeo.' });
        return;
      }
      const parsed = uploadBgBodySchema.parse(req.body || {});
      const asset = await this.localMedia.saveUploadedBackground(
        file.path,
        file.originalname,
        parsed.label,
      );
      res.status(201).json(asset);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: 'Dados inválidos.', errors: error.errors });
        return;
      }
      res.status(500).json({
        message: error instanceof Error ? error.message : 'Erro ao salvar vídeo de fundo.',
      });
    } finally {
      await safeUnlink(file?.path);
    }
  };
}
