import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { REDDIT_BATCHES_DIR, REDDIT_EXTRACTOR_DIR } from '../config/local-paths';
import { redditLibraryService, type SavedRedditPostItem } from './reddit-library.service';

export const AVAILABLE_EXTRACTOR_SUBREDDITS = [
  'UnethicalLifeProTips',
  'NuclearRevenge',
  'ProRevenge',
  'MaliciousCompliance',
  'AmITheDevil',
  'confession',
  'TrueOffMyChest',
  'Adultery',
  'BestofRedditorUpdates',
  'LetsNotMeet',
  'Scams',
  'Glitch_in_the_Matrix',
] as const;

export interface RedditExtractorStatus {
  running: boolean;
  pid: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  selectedSubreddits: string[];
  logs: string[];
  pythonBin: string;
  hasEnvFile: boolean;
  availableSubreddits: string[];
}

export interface RedditExtractorBatchSummary {
  filename: string;
  subreddit: string;
  totalPosts: number;
  method: string;
  extractedAt: string | null;
  sizeBytes: number;
  updatedAt: string;
}

const MAX_LOG_LINES = 250;
const SINGLE_EXTRACT_TIMEOUT_MS = 90_000;
const MAX_REDDIT_URL_LENGTH = 500;

const singleExtractTopCommentSchema = z.union([
  z.string(),
  z.object({
    author: z.string().optional(),
    body: z.string().optional(),
    ups: z.number().optional(),
  }),
]);

const singleExtractOutputSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    post: z.object({
      reddit_id: z.string().optional().nullable(),
      subreddit: z.string().optional().nullable(),
      titulo: z.string(),
      autor: z.string().optional().nullable(),
      upvotes: z.number().optional().nullable(),
      comentarios: z.number().optional().nullable(),
      texto_apoio: z.string().optional().nullable(),
      link: z.string().optional().nullable(),
      top_comments: z.array(singleExtractTopCommentSchema).optional().nullable(),
    }),
  }),
  z.object({
    ok: z.literal(false),
    error: z.string().min(1),
  }),
]);

export function assertValidRedditPostUrl(rawUrl: string): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed || trimmed.length > MAX_REDDIT_URL_LENGTH || trimmed.startsWith('-')) {
    const err = new Error('URL do Reddit inválida.') as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    const err = new Error('URL do Reddit malformada.') as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const err = new Error('A URL do Reddit deve usar protocolo http ou https.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const host = parsed.hostname.toLowerCase();
  const isRedditHost =
    host === 'reddit.com' || host.endsWith('.reddit.com') || host === 'redd.it';
  if (!isRedditHost) {
    const err = new Error('A URL deve pertencer a reddit.com ou redd.it.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  return parsed.toString();
}

function terminateChildTree(child: ChildProcess): void {
  const pid = child.pid;
  if (process.platform === 'win32' && pid) {
    try {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } catch {
      child.kill('SIGTERM');
    }
  } else {
    child.kill('SIGTERM');
  }
}

function createExtractorError(
  message: string,
  statusCode: number,
  logs?: string[],
): Error & { statusCode: number; logs?: string[] } {
  const err = new Error(message) as Error & { statusCode: number; logs?: string[] };
  err.statusCode = statusCode;
  if (logs) {
    err.logs = logs;
  }
  return err;
}

let activeChild: ChildProcess | null = null;
let state: {
  running: boolean;
  pid: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  selectedSubreddits: string[];
  logs: string[];
} = {
  running: false,
  pid: null,
  startedAt: null,
  finishedAt: null,
  exitCode: null,
  selectedSubreddits: [],
  logs: [],
};

function timestampTag(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function appendLog(rawLine: string): void {
  const line = rawLine.trimEnd();
  if (!line) return;
  state.logs.push(`[${timestampTag()}] ${line}`);
  if (state.logs.length > MAX_LOG_LINES) {
    state.logs = state.logs.slice(-MAX_LOG_LINES);
  }
}

function attachStreamLogger(stream: NodeJS.ReadableStream | null, prefix = ''): void {
  if (!stream) return;
  let buffer = '';
  stream.on('data', (chunk: Buffer | string) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      appendLog(prefix ? `${prefix}${line}` : line);
    }
  });
  stream.on('end', () => {
    if (buffer.trim().length > 0) {
      appendLog(prefix ? `${prefix}${buffer}` : buffer);
    }
  });
}

export function resolvePythonBinary(): string {
  const configured = process.env.PYTHON_BIN?.trim();
  if (configured) return configured;

  const winVenv = path.join(REDDIT_EXTRACTOR_DIR, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(winVenv)) return winVenv;

  const posixVenv = path.join(REDDIT_EXTRACTOR_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(posixVenv)) return posixVenv;

  return process.platform === 'win32' ? 'python' : 'python3';
}

function sanitizeBatchFilename(rawFilename: string): string | null {
  if (!rawFilename || rawFilename.includes('\0')) return null;
  if (rawFilename !== path.basename(rawFilename)) return null;
  if (!rawFilename.toLowerCase().endsWith('.json')) return null;
  const rootResolved = path.resolve(REDDIT_BATCHES_DIR);
  const targetResolved = path.resolve(REDDIT_BATCHES_DIR, rawFilename);
  if (!targetResolved.startsWith(rootResolved + path.sep)) return null;
  return targetResolved;
}

export class RedditExtractorService {
  getStatus(): RedditExtractorStatus {
    return {
      running: state.running,
      pid: state.pid,
      startedAt: state.startedAt,
      finishedAt: state.finishedAt,
      exitCode: state.exitCode,
      selectedSubreddits: [...state.selectedSubreddits],
      logs: [...state.logs],
      pythonBin: resolvePythonBinary(),
      hasEnvFile: fs.existsSync(path.join(REDDIT_EXTRACTOR_DIR, '.env')),
      availableSubreddits: [...AVAILABLE_EXTRACTOR_SUBREDDITS],
    };
  }

  start(subreddits?: string[]): RedditExtractorStatus {
    if (state.running && activeChild) {
      const err = new Error('O extrator do Reddit já está em execução.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 409;
      throw err;
    }

    const scriptPath = path.join(REDDIT_EXTRACTOR_DIR, 'main.py');
    if (!fs.existsSync(scriptPath)) {
      const err = new Error('Script RedditUltimateContentExtractor/main.py não encontrado.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 404;
      throw err;
    }

    const validSet = new Map(
      AVAILABLE_EXTRACTOR_SUBREDDITS.map((name) => [name.toLowerCase(), name]),
    );
    const filteredSubs = Array.isArray(subreddits)
      ? Array.from(
          new Set(
            subreddits
              .map((s) => validSet.get(s.trim().toLowerCase()))
              .filter((s): s is (typeof AVAILABLE_EXTRACTOR_SUBREDDITS)[number] => Boolean(s)),
          ),
        )
      : [];

    const pythonBin = resolvePythonBinary();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
    };

    if (filteredSubs.length > 0) {
      env.REDDIT_EXTRACTOR_SUBREDDITS = filteredSubs.join(',');
    } else {
      delete env.REDDIT_EXTRACTOR_SUBREDDITS;
    }

    state = {
      running: true,
      pid: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null,
      selectedSubreddits: filteredSubs,
      logs: [],
    };

    appendLog(
      `Iniciando extrator (${pythonBin}) — ${
        filteredSubs.length > 0 ? filteredSubs.join(', ') : `todos (${AVAILABLE_EXTRACTOR_SUBREDDITS.length})`
      }...`,
    );

    const child = spawn(pythonBin, ['-u', 'main.py'], {
      cwd: REDDIT_EXTRACTOR_DIR,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false,
    });

    activeChild = child;
    state.pid = child.pid ?? null;

    attachStreamLogger(child.stdout);
    attachStreamLogger(child.stderr, '[stderr] ');

    child.on('error', (spawnErr) => {
      appendLog(`Erro ao iniciar processo Python: ${spawnErr.message}`);
      if (activeChild === child) {
        activeChild = null;
        state.running = false;
        state.pid = null;
        state.exitCode = -1;
        state.finishedAt = new Date().toISOString();
      }
    });

    child.on('close', (code) => {
      appendLog(`Extrator finalizado (código ${code ?? 'desconhecido'}).`);
      if (activeChild === child) {
        activeChild = null;
        state.running = false;
        state.pid = null;
        state.exitCode = code;
        state.finishedAt = new Date().toISOString();
      }
      if (code === 0) {
        void redditLibraryService.syncOutputBatches(true).catch(() => {});
      }
    });

    return this.getStatus();
  }

  async extractSingleUrl(rawUrl: string): Promise<{ post: SavedRedditPostItem; logs: string[] }> {
    if (state.running && activeChild) {
      throw createExtractorError('O extrator do Reddit já está em execução.', 409);
    }

    const validatedUrl = assertValidRedditPostUrl(rawUrl);

    const scriptPath = path.join(REDDIT_EXTRACTOR_DIR, 'extract_url.py');
    if (!fs.existsSync(scriptPath)) {
      throw createExtractorError(
        'Script RedditUltimateContentExtractor/extract_url.py não encontrado.',
        404,
      );
    }

    const pythonBin = resolvePythonBinary();
    const tempOutputPath = path.join(os.tmpdir(), `dope-reddit-extract-${randomUUID()}.json`);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
    };

    state = {
      running: true,
      pid: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null,
      selectedSubreddits: [],
      logs: [],
    };

    appendLog(`Extraindo post único (${pythonBin}): ${validatedUrl}`);

    let timeoutHandle: NodeJS.Timeout | null = null;
    let timedOut = false;
    let exitCode: number | null = null;
    let spawnError: Error | null = null;
    let childRef: ChildProcess | null = null;

    try {
      exitCode = await new Promise<number | null>((resolve) => {
        const child = spawn(
          pythonBin,
          ['-u', 'extract_url.py', '--url', validatedUrl, '--output', tempOutputPath],
          {
            cwd: REDDIT_EXTRACTOR_DIR,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: false,
            windowsHide: false,
          },
        );

        childRef = child;
        activeChild = child;
        state.pid = child.pid ?? null;

        attachStreamLogger(child.stdout);
        attachStreamLogger(child.stderr, '[stderr] ');

        timeoutHandle = setTimeout(() => {
          timedOut = true;
          appendLog('Tempo limite de 90s atingido na extração do post. Encerrando processo...');
          terminateChildTree(child);
        }, SINGLE_EXTRACT_TIMEOUT_MS);

        child.on('error', (err) => {
          spawnError = err;
          appendLog(`Erro ao iniciar processo Python: ${err.message}`);
          resolve(-1);
        });

        child.on('close', (code) => {
          appendLog(`Extração de URL finalizada (código ${code ?? 'desconhecido'}).`);
          resolve(code);
        });
      });

      if (timedOut) {
        throw createExtractorError(
          'A extração do link do Reddit excedeu o tempo limite de 90 segundos.',
          502,
          [...state.logs],
        );
      }

      if (spawnError) {
        throw createExtractorError(
          `Falha ao iniciar o extrator Python: ${(spawnError as Error).message}`,
          502,
          [...state.logs],
        );
      }

      if (!fs.existsSync(tempOutputPath)) {
        throw createExtractorError(
          `O extrator finalizou (código ${exitCode ?? 'desconhecido'}) sem gerar saída JSON.`,
          502,
          [...state.logs],
        );
      }

      let parsedRaw: unknown;
      try {
        const rawJson = await fsp.readFile(tempOutputPath, 'utf-8');
        parsedRaw = JSON.parse(rawJson);
      } catch (parseErr) {
        const message = parseErr instanceof Error ? parseErr.message : String(parseErr);
        appendLog(`Erro ao ler JSON de saída do extrator: ${message}`);
        throw createExtractorError(
          `Saída JSON inválida do extrator: ${message}`,
          502,
          [...state.logs],
        );
      }

      const validated = singleExtractOutputSchema.safeParse(parsedRaw);
      if (!validated.success) {
        appendLog(`Formato JSON inesperado do extrator: ${validated.error.message}`);
        throw createExtractorError(
          'O extrator retornou um formato JSON inválido.',
          502,
          [...state.logs],
        );
      }

      if (!validated.data.ok) {
        appendLog(`Extrator reportou erro: ${validated.data.error}`);
        throw createExtractorError(validated.data.error, 502, [...state.logs]);
      }

      const extracted = validated.data.post;
      const savedPost = await redditLibraryService.upsertPost(
        {
          redditId: extracted.reddit_id ?? null,
          subreddit: extracted.subreddit ?? null,
          title: extracted.titulo,
          author: extracted.autor ?? null,
          ups: extracted.upvotes ?? 0,
          numComments: extracted.comentarios ?? 0,
          permalink: extracted.link ?? validatedUrl,
          selftext: extracted.texto_apoio ?? '',
          topComments: extracted.top_comments ?? undefined,
          extractedAt: new Date(),
        },
        'single_link',
        null,
      );

      appendLog(`Post salvo na biblioteca local SQLite: ${savedPost.subreddit} (${savedPost.redditId}).`);
      return {
        post: savedPost,
        logs: [...state.logs],
      };
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
      if (activeChild === childRef) {
        activeChild = null;
        state.running = false;
        state.pid = null;
        state.exitCode = exitCode;
        state.finishedAt = new Date().toISOString();
      }

      try {
        await fsp.unlink(tempOutputPath);
      } catch {
        // Ignora se arquivo temporário não existir.
      }
    }
  }

  stop(): RedditExtractorStatus {
    if (!state.running || !activeChild) {
      return this.getStatus();
    }

    const child = activeChild;
    appendLog('Solicitado encerramento manual da extração...');
    terminateChildTree(child);

    activeChild = null;
    state.running = false;
    state.pid = null;
    state.finishedAt = new Date().toISOString();
    state.exitCode = null;
    return this.getStatus();
  }

  async listBatches(): Promise<RedditExtractorBatchSummary[]> {
    if (!fs.existsSync(REDDIT_BATCHES_DIR)) {
      return [];
    }

    const entries = await fsp.readdir(REDDIT_BATCHES_DIR, { withFileTypes: true });
    const summaries: RedditExtractorBatchSummary[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
      const fullPath = path.join(REDDIT_BATCHES_DIR, entry.name);
      try {
        const stat = await fsp.stat(fullPath);
        const raw = await fsp.readFile(fullPath, 'utf-8');
        const parsed = JSON.parse(raw) as {
          subreddit?: unknown;
          total_extraido?: unknown;
          metodo_extracao?: unknown;
          data_extracao?: unknown;
          posts_relevantes?: unknown;
        };

        const postsCount = Array.isArray(parsed.posts_relevantes)
          ? parsed.posts_relevantes.length
          : typeof parsed.total_extraido === 'number'
            ? parsed.total_extraido
            : 0;

        summaries.push({
          filename: entry.name,
          subreddit:
            typeof parsed.subreddit === 'string' && parsed.subreddit.trim()
              ? parsed.subreddit.trim()
              : entry.name.replace(/^reddit_extracao_|\.json$/gi, ''),
          totalPosts: postsCount,
          method: typeof parsed.metodo_extracao === 'string' ? parsed.metodo_extracao : 'json',
          extractedAt: typeof parsed.data_extracao === 'string' ? parsed.data_extracao : null,
          sizeBytes: stat.size,
          updatedAt: stat.mtime.toISOString(),
        });
      } catch {
        // Ignora JSON corrompido sem derrubar a listagem.
      }
    }

    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async readBatch(filename: string): Promise<unknown> {
    const targetPath = sanitizeBatchFilename(filename);
    if (!targetPath) {
      const err = new Error('Nome de arquivo de lote inválido.') as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    if (!fs.existsSync(targetPath)) {
      const err = new Error('Lote JSON não encontrado em output_lotes/.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 404;
      throw err;
    }
    const raw = await fsp.readFile(targetPath, 'utf-8');
    return JSON.parse(raw);
  }
}
