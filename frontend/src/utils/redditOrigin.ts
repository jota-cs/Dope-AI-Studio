import { api } from '../services/api';
import type {
  DeleteProjectResponse,
  ExtractSingleRedditUrlResponse,
  ExtractorBatchPost,
  ExtractorJsonBatch,
  RedditPostSource,
  RedditPostsLibraryResponse,
  RedditStoryItem,
  RedditTopComment,
  SavedRedditPostItem,
  SyncRedditPostsResponse,
} from '../types/studio.types';

export interface LocalRedditStoryItem extends RedditStoryItem {
  dbId?: string;
  redditId?: string;
  source: RedditPostSource;
  sourceFile?: string | null;
  usedCount?: number;
  batchFilename: string;
  extractedAt: string | null;
  wordCount: number;
  estimatedReadingSec: number;
}

export interface ReadingTimeEstimate {
  wordCount: number;
  seconds: number;
  label: string;
}

export function normalizeSubreddit(raw?: string): string {
  const cleaned = (raw ?? 'r/stories').trim();
  if (!cleaned) return 'r/stories';
  if (cleaned.startsWith('r/')) return cleaned;
  return `r/${cleaned.replace(/^\/+/, '')}`;
}

export function isValidRedditUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return (
      hostname === 'reddit.com' ||
      hostname.endsWith('.reddit.com') ||
      hostname === 'redd.it'
    );
  } catch {
    return false;
  }
}

export function estimateReadingTime(title: string, selftext: string): ReadingTimeEstimate {
  const combined = `${title} ${selftext}`.trim();
  const wordCount = combined ? combined.split(/\s+/).filter(Boolean).length : 0;
  // ~150 wpm = 2.5 words per second, minimum 15s
  const seconds = Math.max(15, Math.round(wordCount / 2.5));

  let label: string;
  if (seconds < 60) {
    label = `~${seconds}s`;
  } else {
    const mins = Math.floor(seconds / 60);
    const remSec = seconds % 60;
    label = remSec === 0 ? `~${mins} min` : `~${mins}m ${remSec}s`;
  }

  return { wordCount, seconds, label };
}

function sanitizeTopComments(raw: unknown): RedditTopComment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((comment) => {
      const author =
        typeof comment.author === 'string' && comment.author.trim()
          ? comment.author.trim().slice(0, 120)
          : 'u/anonimo';
      const body = typeof comment.body === 'string' ? comment.body.trim().slice(0, 800) : '';
      const ups =
        typeof comment.ups === 'number' && Number.isFinite(comment.ups) && comment.ups >= 0
          ? Math.floor(comment.ups)
          : 0;
      return { author, body, ups };
    })
    .filter((comment) => comment.body.length > 0)
    .slice(0, 5);

  return cleaned.length > 0 ? cleaned : undefined;
}

export function parseExtractorBatchToStories(
  raw: unknown,
  meta?: { filename?: string; extractedAt?: string | null },
): LocalRedditStoryItem[] {
  const batchFilename = meta?.filename ?? 'lote-local.json';
  const extractedAt = meta?.extractedAt ?? null;

  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .slice(0, 100)
      .map((item, idx) => {
        const subreddit = normalizeSubreddit(
          typeof item.subreddit === 'string' ? item.subreddit : 'r/reddit',
        ).slice(0, 100);
        const title = (typeof item.title === 'string' ? item.title.trim() : 'Sem título').slice(
          0,
          400,
        );
        const selftext = (typeof item.selftext === 'string' ? item.selftext.trim() : '').slice(
          0,
          12000,
        );
        const rawId = typeof item.id === 'string' ? item.id.trim() : '';
        const id = rawId
          ? rawId.slice(0, 100)
          : `local_${batchFilename}_${idx}`;
        const estimate = estimateReadingTime(title, selftext);

        return {
          id,
          subreddit,
          title,
          author: (
            typeof item.author === 'string' && item.author.trim()
              ? item.author.trim()
              : 'u/anonimo'
          ).slice(0, 120),
          ups:
            typeof item.ups === 'number' && Number.isFinite(item.ups)
              ? Math.max(0, Math.floor(item.ups))
              : 0,
          num_comments:
            typeof item.num_comments === 'number' && Number.isFinite(item.num_comments)
              ? Math.max(0, Math.floor(item.num_comments))
              : 0,
          permalink:
            typeof item.permalink === 'string' && item.permalink.trim()
              ? item.permalink.trim()
              : `https://www.reddit.com/${subreddit}`,
          selftext,
          top_comments: sanitizeTopComments(item.top_comments),
          source: 'batch',
          sourceFile: batchFilename,
          batchFilename,
          extractedAt,
          wordCount: estimate.wordCount,
          estimatedReadingSec: estimate.seconds,
        };
      });
  }

  if (typeof raw !== 'object' || raw === null) {
    return [];
  }

  const batch = raw as ExtractorJsonBatch;
  if (!Array.isArray(batch.posts_relevantes)) {
    return [];
  }

  const subreddit = normalizeSubreddit(batch.subreddit).slice(0, 100);

  return batch.posts_relevantes
    .slice(0, 100)
    .map((post: ExtractorBatchPost, idx: number): LocalRedditStoryItem => {
      const title = (post.titulo?.trim() || 'História sem título').slice(0, 400);
      const selftext = (post.texto_apoio?.trim() || '').slice(0, 12000);
      const rawId = typeof post.reddit_id === 'string' ? post.reddit_id.trim() : '';
      const id = rawId
        ? rawId.slice(0, 100)
        : `extractor_${batchFilename}_${idx}`;
      const estimate = estimateReadingTime(title, selftext);

      return {
        id,
        subreddit,
        title,
        author: (post.autor?.trim() || 'u/anonimo').slice(0, 120),
        ups:
          typeof post.upvotes === 'number' && Number.isFinite(post.upvotes)
            ? Math.max(0, Math.floor(post.upvotes))
            : 0,
        num_comments:
          typeof post.comentarios === 'number' && Number.isFinite(post.comentarios)
            ? Math.max(0, Math.floor(post.comentarios))
            : 0,
        permalink: post.link?.trim() || `https://www.reddit.com/${subreddit}`,
        selftext,
        top_comments: sanitizeTopComments(post.top_comments),
        source: 'batch',
        sourceFile: batchFilename,
        batchFilename,
        extractedAt,
        wordCount: estimate.wordCount,
        estimatedReadingSec: estimate.seconds,
      };
    });
}

export function mapSavedPostToLocalStory(post: SavedRedditPostItem): LocalRedditStoryItem {
  const title = post.title?.trim() || 'História sem título';
  const selftext = post.selftext?.trim() || '';
  const estimate = estimateReadingTime(title, selftext);
  const sourceFile = post.sourceFile ?? null;
  const fallbackBatchLabel =
    post.source === 'single_link' ? 'link-extraido' : 'lote-sqlite';

  return {
    id: post.id || post.redditId || post.dbId,
    dbId: post.dbId,
    redditId: post.redditId,
    source: post.source,
    sourceFile,
    usedCount: post.usedCount,
    subreddit: normalizeSubreddit(post.subreddit),
    title,
    author: post.author?.trim() || 'u/anonimo',
    ups: Number.isFinite(post.ups) ? Math.max(0, Math.floor(post.ups)) : 0,
    num_comments: Number.isFinite(post.num_comments)
      ? Math.max(0, Math.floor(post.num_comments))
      : 0,
    permalink: post.permalink?.trim() || `https://www.reddit.com/${normalizeSubreddit(post.subreddit)}`,
    selftext,
    top_comments: sanitizeTopComments(post.top_comments),
    batchFilename: sourceFile ?? fallbackBatchLabel,
    extractedAt: post.extractedAt ?? null,
    wordCount: estimate.wordCount,
    estimatedReadingSec: estimate.seconds,
  };
}

export async function fetchAllLocalRedditStories(): Promise<LocalRedditStoryItem[]> {
  const res = await api.get<RedditPostsLibraryResponse>('/reddit/posts');
  const items = Array.isArray(res.items) ? res.items : [];
  return items.map(mapSavedPostToLocalStory);
}

export async function syncLocalRedditStories(): Promise<{
  sync: SyncRedditPostsResponse;
  items: LocalRedditStoryItem[];
}> {
  const sync = await api.post<SyncRedditPostsResponse>('/reddit/posts/sync', {});
  const items = await fetchAllLocalRedditStories();
  return { sync, items };
}

export async function extractRedditPostViaPython(
  url: string,
): Promise<{ post: LocalRedditStoryItem; logs: string[] }> {
  const res = await api.post<ExtractSingleRedditUrlResponse>('/reddit/extractor/extract-url', {
    url,
  });
  return {
    post: mapSavedPostToLocalStory(res.post),
    logs: Array.isArray(res.logs) ? res.logs : [],
  };
}

export async function deleteLocalRedditStory(dbId: string): Promise<void> {
  await api.delete<DeleteProjectResponse>(`/reddit/posts/${encodeURIComponent(dbId)}`);
}
