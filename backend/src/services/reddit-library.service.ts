import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient, type RedditPost } from '@prisma/client';
import { REDDIT_BATCHES_DIR } from '../config/local-paths';
import type { RedditTopComment } from './reddit.service';

const prisma = new PrismaClient();

const MAX_TITLE_CHARS = 400;
const MAX_SELFTEXT_CHARS = 12000;
const MAX_COMMENT_CHARS = 800;
const MAX_COMMENT_AUTHOR_CHARS = 80;
const MAX_TOP_COMMENTS = 5;
const MAX_PERMALINK_CHARS = 600;
const MAX_AUTHOR_CHARS = 100;
const MAX_SUBREDDIT_CHARS = 100;

export type RedditPostSource = 'batch' | 'single_link';
export type RedditPostsSort = 'recent' | 'upvotes' | 'shortest' | 'longest';

export interface SavedRedditPostItem {
  id: string;
  dbId: string;
  redditId: string;
  subreddit: string;
  title: string;
  author: string;
  ups: number;
  num_comments: number;
  permalink: string;
  selftext: string;
  top_comments?: RedditTopComment[];
  source: RedditPostSource;
  sourceFile: string | null;
  extractedAt: string;
  usedCount: number;
}

export interface RedditPostsQuery {
  subreddit?: string;
  search?: string;
  source?: 'all' | RedditPostSource;
  sort?: RedditPostsSort;
}

export interface RedditPostsLibraryResponse {
  count: number;
  subreddits: string[];
  items: SavedRedditPostItem[];
}

export interface SyncRedditPostsResponse {
  syncedFiles: number;
  upsertedPosts: number;
  totalPosts: number;
}

export interface UpsertRedditPostInput {
  redditId?: string | null;
  subreddit?: string | null;
  title?: string | null;
  author?: string | null;
  ups?: number | null;
  numComments?: number | null;
  permalink?: string | null;
  selftext?: string | null;
  topComments?: unknown;
  extractedAt?: Date | string | null;
}

interface RawBatchPost {
  reddit_id?: unknown;
  id?: unknown;
  subreddit?: unknown;
  titulo?: unknown;
  title?: unknown;
  autor?: unknown;
  author?: unknown;
  upvotes?: unknown;
  ups?: unknown;
  comentarios?: unknown;
  num_comments?: unknown;
  texto_apoio?: unknown;
  selftext?: unknown;
  link?: unknown;
  permalink?: unknown;
  url_externa?: unknown;
  top_comments?: unknown;
}

interface RawBatchFile {
  subreddit?: unknown;
  data_extracao?: unknown;
  posts_relevantes?: unknown;
}

function clampString(value: string, maxChars: number): string {
  return value.length > maxChars ? value.slice(0, maxChars) : value;
}

function toSafeNonNegativeInt(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.round(value));
  }
  if (typeof value === 'string') {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.round(parsed));
    }
  }
  return 0;
}

function toValidDate(value: Date | string | null | undefined): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value.trim());
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

export function normalizeSubreddit(raw?: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^\/?r\//i, '')
    .replace(/^\/+|\/+$/g, '');
  const finalName = cleaned || 'reddit';
  return clampString(`r/${finalName}`, MAX_SUBREDDIT_CHARS);
}

export function normalizeAuthor(raw?: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^\/?u\//i, '')
    .replace(/^\/+|\/+$/g, '');
  const finalName = cleaned || 'anonymous';
  return clampString(`u/${finalName}`, MAX_AUTHOR_CHARS);
}

function normalizePermalink(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    return clampString(`https://www.reddit.com${trimmed}`, MAX_PERMALINK_CHARS);
  }
  return clampString(trimmed, MAX_PERMALINK_CHARS);
}

function buildDeterministicRedditId(
  rawId: string | null | undefined,
  subreddit: string,
  title: string,
): string {
  const trimmed = (rawId ?? '').trim();
  if (trimmed) {
    return clampString(trimmed, 120);
  }
  return crypto
    .createHash('sha1')
    .update(`${subreddit.toLowerCase()}::${title.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 16);
}

export function sanitizeTopComments(raw: unknown): RedditTopComment[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const comments: RedditTopComment[] = [];
  for (const entry of raw) {
    if (comments.length >= MAX_TOP_COMMENTS) break;

    if (typeof entry === 'string') {
      const body = clampString(entry.trim(), MAX_COMMENT_CHARS);
      if (!body || body === '[deleted]' || body === '[removed]') continue;
      comments.push({
        author: 'u/anonymous',
        body,
        ups: 0,
      });
      continue;
    }

    if (entry && typeof entry === 'object') {
      const obj = entry as { author?: unknown; autor?: unknown; body?: unknown; texto?: unknown; ups?: unknown; upvotes?: unknown };
      const rawBody = typeof obj.body === 'string' ? obj.body : typeof obj.texto === 'string' ? obj.texto : '';
      const body = clampString(rawBody.trim(), MAX_COMMENT_CHARS);
      if (!body || body === '[deleted]' || body === '[removed]') continue;

      const rawAuthor =
        typeof obj.author === 'string' ? obj.author : typeof obj.autor === 'string' ? obj.autor : undefined;
      comments.push({
        author: clampString(normalizeAuthor(rawAuthor), MAX_COMMENT_AUTHOR_CHARS),
        body,
        ups: toSafeNonNegativeInt(obj.ups ?? obj.upvotes),
      });
    }
  }

  return comments.length > 0 ? comments : undefined;
}

function deserializeTopComments(raw: string | null): RedditTopComment[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return sanitizeTopComments(parsed);
  } catch {
    return undefined;
  }
}

function toSavedItem(row: RedditPost): SavedRedditPostItem {
  const source: RedditPostSource = row.source === 'single_link' ? 'single_link' : 'batch';
  const topComments = deserializeTopComments(row.topCommentsJson);

  return {
    id: row.id,
    dbId: row.id,
    redditId: row.redditId,
    subreddit: normalizeSubreddit(row.subreddit),
    title: row.title,
    author: normalizeAuthor(row.author),
    ups: row.ups,
    num_comments: row.numComments,
    permalink: row.permalink,
    selftext: row.selftext,
    ...(topComments ? { top_comments: topComments } : {}),
    source,
    sourceFile: row.sourceFile ?? null,
    extractedAt: row.extractedAt.toISOString(),
    usedCount: row.usedCount,
  };
}

function safeResolveBatchPath(filename: string): string | null {
  if (!filename || filename.includes('\0')) return null;
  if (filename !== path.basename(filename)) return null;
  if (!filename.toLowerCase().endsWith('.json')) return null;
  const rootResolved = path.resolve(REDDIT_BATCHES_DIR);
  const targetResolved = path.resolve(REDDIT_BATCHES_DIR, filename);
  if (!targetResolved.startsWith(rootResolved + path.sep)) return null;
  return targetResolved;
}

function extractStringField(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export class RedditLibraryService {
  private fileMtimes = new Map<string, number>();
  private syncInFlight: Promise<SyncRedditPostsResponse> | null = null;

  async syncOutputBatches(force = false): Promise<SyncRedditPostsResponse> {
    if (this.syncInFlight) {
      const pendingResult = await this.syncInFlight;
      if (!force) {
        return pendingResult;
      }
    }

    const run = this.performSync(force).finally(() => {
      if (this.syncInFlight === run) {
        this.syncInFlight = null;
      }
    });
    this.syncInFlight = run;
    return run;
  }

  private async performSync(force: boolean): Promise<SyncRedditPostsResponse> {
    if (!fs.existsSync(REDDIT_BATCHES_DIR)) {
      this.fileMtimes.clear();
      const totalPosts = await prisma.redditPost.count();
      return { syncedFiles: 0, upsertedPosts: 0, totalPosts };
    }

    const entries = await fsp.readdir(REDDIT_BATCHES_DIR, { withFileTypes: true });
    const presentFiles = new Set<string>();
    let syncedFiles = 0;
    let upsertedPosts = 0;

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
      const fullPath = safeResolveBatchPath(entry.name);
      if (!fullPath) continue;

      presentFiles.add(entry.name);

      let stat: fs.Stats;
      try {
        stat = await fsp.stat(fullPath);
      } catch {
        continue;
      }

      const cachedMtime = this.fileMtimes.get(entry.name);
      if (!force && cachedMtime !== undefined && cachedMtime === stat.mtimeMs) {
        continue;
      }

      try {
        const raw = await fsp.readFile(fullPath, 'utf-8');
        const parsed = JSON.parse(raw) as RawBatchFile;
        const fallbackSubreddit =
          typeof parsed.subreddit === 'string' && parsed.subreddit.trim()
            ? parsed.subreddit.trim()
            : entry.name.replace(/^reddit_extracao_|\.json$/gi, '');
        const batchExtractedAt = toValidDate(
          typeof parsed.data_extracao === 'string' ? parsed.data_extracao : stat.mtime,
        );
        const rawPosts = Array.isArray(parsed.posts_relevantes) ? parsed.posts_relevantes : [];

        for (const candidate of rawPosts) {
          if (!candidate || typeof candidate !== 'object') continue;
          const post = candidate as RawBatchPost;
          const title = extractStringField(post.titulo ?? post.title).trim();
          if (!title) continue;

          await this.upsertPost(
            {
              redditId: extractStringField(post.reddit_id ?? post.id) || null,
              subreddit: extractStringField(post.subreddit) || fallbackSubreddit,
              title,
              author: extractStringField(post.autor ?? post.author) || 'anonymous',
              ups: toSafeNonNegativeInt(post.upvotes ?? post.ups),
              numComments: toSafeNonNegativeInt(post.comentarios ?? post.num_comments),
              permalink: extractStringField(post.link ?? post.permalink ?? post.url_externa),
              selftext: extractStringField(post.texto_apoio ?? post.selftext),
              topComments: post.top_comments,
              extractedAt: batchExtractedAt,
            },
            'batch',
            entry.name,
          );
          upsertedPosts += 1;
        }

        this.fileMtimes.set(entry.name, stat.mtimeMs);
        syncedFiles += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[RedditLibrary] Falha ao sincronizar lote "${entry.name}": ${message}`);
        this.fileMtimes.set(entry.name, stat.mtimeMs);
      }
    }

    // Remove entradas de cache de arquivos que não existem mais
    for (const cachedFile of Array.from(this.fileMtimes.keys())) {
      if (!presentFiles.has(cachedFile)) {
        this.fileMtimes.delete(cachedFile);
      }
    }

    const totalPosts = await prisma.redditPost.count();
    return { syncedFiles, upsertedPosts, totalPosts };
  }

  async upsertPost(
    input: UpsertRedditPostInput,
    source: RedditPostSource,
    sourceFile: string | null = null,
  ): Promise<SavedRedditPostItem> {
    const subreddit = normalizeSubreddit(input.subreddit ?? undefined);
    const title = clampString((input.title ?? '').trim() || 'Sem título', MAX_TITLE_CHARS);
    const author = normalizeAuthor(input.author ?? undefined);
    const ups = toSafeNonNegativeInt(input.ups);
    const numComments = toSafeNonNegativeInt(input.numComments);
    const permalink = normalizePermalink(input.permalink);
    const selftext = clampString((input.selftext ?? '').trim(), MAX_SELFTEXT_CHARS);
    const sanitizedComments = sanitizeTopComments(input.topComments);
    const topCommentsJson = sanitizedComments ? JSON.stringify(sanitizedComments) : null;
    const redditId = buildDeterministicRedditId(input.redditId, subreddit, title);
    const extractedAt = source === 'single_link' ? new Date() : toValidDate(input.extractedAt);

    const existing = await prisma.redditPost.findUnique({
      where: { redditId },
    });

    if (existing) {
      const keepSingleLink = existing.source === 'single_link' && source === 'batch';
      const nextSource: RedditPostSource = keepSingleLink ? 'single_link' : source;
      const nextSourceFile = keepSingleLink ? existing.sourceFile : sourceFile ?? existing.sourceFile;
      const nextExtractedAt =
        source === 'single_link' ? new Date() : keepSingleLink ? existing.extractedAt : extractedAt;
      const nextTopCommentsJson = topCommentsJson ?? existing.topCommentsJson;

      const updated = await prisma.redditPost.update({
        where: { redditId },
        data: {
          subreddit,
          title,
          author:
            author === 'u/anonymous' && existing.author && existing.author !== 'u/anonymous'
              ? existing.author
              : author,
          ups,
          numComments,
          permalink: permalink || existing.permalink,
          selftext: selftext || existing.selftext,
          topCommentsJson: nextTopCommentsJson,
          source: nextSource,
          sourceFile: nextSourceFile,
          extractedAt: nextExtractedAt,
          // Preserva explicitamente usedCount
        },
      });
      return toSavedItem(updated);
    }

    const created = await prisma.redditPost.create({
      data: {
        redditId,
        subreddit,
        title,
        author,
        ups,
        numComments,
        permalink,
        selftext,
        topCommentsJson,
        source,
        sourceFile,
        extractedAt,
        usedCount: 0,
      },
    });

    return toSavedItem(created);
  }

  async listPosts(query: RedditPostsQuery = {}): Promise<RedditPostsLibraryResponse> {
    await this.syncOutputBatches(false);

    const allSubRows = await prisma.redditPost.findMany({
      select: { subreddit: true },
      distinct: ['subreddit'],
    });
    const subreddits = Array.from(
      new Set(allSubRows.map((row) => normalizeSubreddit(row.subreddit))),
    ).sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));

    const where: { subreddit?: string; source?: string } = {};
    const requestedSub = query.subreddit?.trim();
    if (requestedSub && requestedSub.toLowerCase() !== 'all') {
      where.subreddit = normalizeSubreddit(requestedSub);
    }
    if (query.source === 'batch' || query.source === 'single_link') {
      where.source = query.source;
    }

    const rows = await prisma.redditPost.findMany({ where });
    let items = rows.map(toSavedItem);

    const search = query.search?.trim().toLocaleLowerCase('pt-BR');
    if (search) {
      items = items.filter((item) => {
        const haystack = [item.title, item.selftext, item.author, item.subreddit]
          .join('\n')
          .toLocaleLowerCase('pt-BR');
        return haystack.includes(search);
      });
    }

    const sort: RedditPostsSort = query.sort ?? 'recent';
    items.sort((a, b) => {
      switch (sort) {
        case 'upvotes':
          return b.ups - a.ups || b.extractedAt.localeCompare(a.extractedAt);
        case 'shortest':
          return a.selftext.length - b.selftext.length || b.ups - a.ups;
        case 'longest':
          return b.selftext.length - a.selftext.length || b.ups - a.ups;
        case 'recent':
        default:
          return b.extractedAt.localeCompare(a.extractedAt) || b.ups - a.ups;
      }
    });

    return {
      count: items.length,
      subreddits,
      items,
    };
  }

  async deletePost(id: string): Promise<void> {
    const trimmed = id.trim();
    const existing = await prisma.redditPost.findUnique({
      where: { id: trimmed },
      select: { id: true },
    });

    if (!existing) {
      const err = new Error('Post do Reddit não encontrado na biblioteca.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 404;
      throw err;
    }

    await prisma.redditPost.delete({ where: { id: trimmed } });
  }
}

export const redditLibraryService = new RedditLibraryService();
