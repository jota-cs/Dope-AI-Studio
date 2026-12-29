import { Request, Response } from 'express';
import { z } from 'zod';
import {
  RedditExtractorService,
  assertValidRedditPostUrl,
} from '../services/reddit-extractor.service';
import { redditLibraryService } from '../services/reddit-library.service';
import { RedditService } from '../services/reddit.service';

const redditBodySchema = z.object({
  url: z.string().url('Insira uma URL válida do Reddit (Post ou Subreddit).'),
});

const extractUrlBodySchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'Informe uma URL de post do Reddit.')
    .max(500, 'URL excede o limite máximo de 500 caracteres.')
    .refine(
      (value) => {
        try {
          assertValidRedditPostUrl(value);
          return true;
        } catch {
          return false;
        }
      },
      { message: 'Informe uma URL válida de post do Reddit (reddit.com ou redd.it).' },
    ),
});

const listPostsQuerySchema = z.object({
  subreddit: z.string().trim().max(100).optional(),
  search: z.string().trim().max(200).optional(),
  source: z.enum(['all', 'batch', 'single_link']).optional(),
  sort: z.enum(['recent', 'upvotes', 'shortest', 'longest']).optional(),
});

const postIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(120),
});

const runExtractorBodySchema = z.object({
  subreddits: z.array(z.string().min(1).max(80)).max(20).optional(),
});

const batchParamsSchema = z.object({
  filename: z.string().min(1).max(200),
});

export class RedditController {
  private extractor = new RedditExtractorService();

  handle = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { url } = redditBodySchema.parse(req.body);
      const redditService = new RedditService();
      const content = await redditService.execute(url);
      return res.status(200).json(content);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: 'Erro de validação', errors: error.errors });
      }
      const message = error instanceof Error ? error.message : 'Erro ao buscar dados do Reddit.';
      return res.status(500).json({ message });
    }
  };

  extractorStatus = (_req: Request, res: Response): Response => {
    return res.status(200).json(this.extractor.getStatus());
  };

  runExtractor = (req: Request, res: Response): Response => {
    try {
      const parsed = runExtractorBodySchema.parse(req.body || {});
      const status = this.extractor.start(parsed.subreddits);
      return res.status(202).json(status);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: 'Erro de validação', errors: error.errors });
      }
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      const message = error instanceof Error ? error.message : 'Erro ao iniciar extrator Reddit.';
      return res.status(statusCode).json({ message });
    }
  };

  stopExtractor = (_req: Request, res: Response): Response => {
    return res.status(200).json(this.extractor.stop());
  };

  extractUrl = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { url } = extractUrlBodySchema.parse(req.body);
      const result = await this.extractor.extractSingleUrl(url);
      return res.status(200).json(result);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: 'Erro de validação', errors: error.errors });
      }
      const typedErr = error as { statusCode?: number; logs?: string[] };
      const statusCode = typedErr.statusCode || 500;
      const message = error instanceof Error ? error.message : 'Erro ao extrair URL do Reddit.';
      return res.status(statusCode).json(
        typedErr.logs ? { message, logs: typedErr.logs } : { message },
      );
    }
  };

  listPosts = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query = listPostsQuerySchema.parse(req.query);
      const result = await redditLibraryService.listPosts(query);
      return res.status(200).json(result);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: 'Parâmetros de filtro inválidos.', errors: error.errors });
      }
      const message =
        error instanceof Error ? error.message : 'Erro ao listar posts salvos do Reddit.';
      return res.status(500).json({ message });
    }
  };

  syncPosts = async (_req: Request, res: Response): Promise<Response> => {
    try {
      const result = await redditLibraryService.syncOutputBatches(true);
      return res.status(200).json(result);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro ao sincronizar lotes do Reddit.';
      return res.status(500).json({ message });
    }
  };

  deletePost = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } = postIdParamsSchema.parse(req.params);
      await redditLibraryService.deletePost(id);
      return res.status(200).json({ deleted: true });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: 'ID inválido.', errors: error.errors });
      }
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      const message =
        error instanceof Error ? error.message : 'Erro ao excluir post da biblioteca Reddit.';
      return res.status(statusCode).json({ message });
    }
  };

  listBatches = async (_req: Request, res: Response): Promise<Response> => {
    try {
      const items = await this.extractor.listBatches();
      return res.status(200).json({ count: items.length, items });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Erro ao listar lotes do extrator.';
      return res.status(500).json({ message });
    }
  };

  getBatch = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { filename } = batchParamsSchema.parse(req.params);
      const data = await this.extractor.readBatch(filename);
      return res.status(200).json(data);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: 'Parâmetro inválido.', errors: error.errors });
      }
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      const message = error instanceof Error ? error.message : 'Erro ao ler lote JSON.';
      return res.status(statusCode).json({ message });
    }
  };
}
