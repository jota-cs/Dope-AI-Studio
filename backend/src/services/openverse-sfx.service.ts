import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import axios from 'axios';
import { SFX_OPENVERSE_DIR, ensureLocalDirectories } from '../config/local-paths';
import {
  LocalMediaService,
  encodeAssetId,
  findOpenverseIndexById,
  inferSfxCategory,
  slugifyName,
  upsertIndexMetadata,
  type LocalSfxAsset,
  type SfxCategory,
} from './local-media.service';

export interface OpenverseAudioResult {
  id: string;
  title: string;
  creator: string;
  license: string;
  licenseVersion: string;
  attribution: string;
  durationMs: number;
  audioUrl: string;
  filetype: string;
  source: string;
  cachedAsset?: LocalSfxAsset;
}

export interface OpenverseSearchResponse {
  count: number;
  page: number;
  pageCount: number;
  results: OpenverseAudioResult[];
}

interface RawOpenverseItem {
  id?: unknown;
  title?: unknown;
  creator?: unknown;
  license?: unknown;
  license_version?: unknown;
  attribution?: unknown;
  duration?: unknown;
  url?: unknown;
  filetype?: unknown;
  source?: unknown;
}

interface RawOpenversePayload {
  result_count?: unknown;
  page?: unknown;
  page_count?: unknown;
  results?: unknown;
}

const ALLOWED_EXT_SET = new Set(['mp3', 'wav', 'ogg', 'm4a', 'webm']);
const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024;

function resolveExtension(audioUrl: string, contentType?: string, filetype?: string): string {
  const ft = (filetype || '').toLowerCase().replace('.', '').trim();
  if (ALLOWED_EXT_SET.has(ft)) return `.${ft}`;

  const ct = (contentType || '').toLowerCase();
  if (ct.includes('mpeg') || ct.includes('mp3')) return '.mp3';
  if (ct.includes('wav')) return '.wav';
  if (ct.includes('ogg')) return '.ogg';
  if (ct.includes('mp4') || ct.includes('m4a')) return '.m4a';
  if (ct.includes('webm')) return '.webm';

  try {
    const ext = path.extname(new URL(audioUrl).pathname).toLowerCase().replace('.', '');
    if (ALLOWED_EXT_SET.has(ext)) return `.${ext}`;
  } catch {
    // Fallback abaixo.
  }

  return '.mp3';
}

export class OpenverseSfxService {
  private localMedia = new LocalMediaService();

  async search(params: {
    q: string;
    licenseFilter: 'cc0' | 'commercial';
    page?: number;
    pageSize?: number;
  }): Promise<OpenverseSearchResponse> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.max(1, Math.min(20, params.pageSize ?? 12));

    const queryParams: Record<string, string | number> = {
      q: params.q.trim(),
      page,
      page_size: pageSize,
    };

    if (params.licenseFilter === 'cc0') {
      queryParams.license = 'cc0';
    } else {
      queryParams.license_type = 'commercial';
    }

    const response = await axios.get<RawOpenversePayload>('https://api.openverse.org/v1/audio/', {
      params: queryParams,
      timeout: 12000,
      headers: {
        'User-Agent': 'DopeAIVideoStudioLocal/2.0',
        Accept: 'application/json',
      },
    });

    const data = response.data || {};
    const rawResults = Array.isArray(data.results) ? (data.results as RawOpenverseItem[]) : [];

    const results: OpenverseAudioResult[] = [];
    for (const item of rawResults) {
      const id = typeof item.id === 'string' ? item.id : '';
      const audioUrl = typeof item.url === 'string' ? item.url : '';
      if (!id || !audioUrl) continue;

      const existingMeta = findOpenverseIndexById(id);
      let cachedAsset: LocalSfxAsset | undefined;
      if (existingMeta) {
        const filePath = path.join(SFX_OPENVERSE_DIR, existingMeta.filename);
        if (fs.existsSync(filePath)) {
          const assetId = encodeAssetId(`openverse/${existingMeta.filename}`);
          cachedAsset = this.localMedia.getSfxAssetById(assetId) ?? undefined;
        }
      }

      results.push({
        id,
        title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'Efeito Sonoro',
        creator: typeof item.creator === 'string' && item.creator.trim() ? item.creator.trim() : 'Desconhecido',
        license: typeof item.license === 'string' ? item.license.toUpperCase() : 'CC',
        licenseVersion: typeof item.license_version === 'string' ? item.license_version : '',
        attribution: typeof item.attribution === 'string' ? item.attribution : '',
        durationMs: typeof item.duration === 'number' && Number.isFinite(item.duration) ? item.duration : 0,
        audioUrl,
        filetype: typeof item.filetype === 'string' ? item.filetype : 'mp3',
        source: typeof item.source === 'string' ? item.source : 'openverse',
        cachedAsset,
      });
    }

    return {
      count: typeof data.result_count === 'number' ? data.result_count : results.length,
      page: typeof data.page === 'number' ? data.page : page,
      pageCount: typeof data.page_count === 'number' ? data.page_count : 1,
      results,
    };
  }

  async importToLocal(input: {
    openverseId: string;
    title: string;
    audioUrl: string;
    creator?: string;
    license?: string;
    attribution?: string;
    category?: SfxCategory;
    filetype?: string;
  }): Promise<LocalSfxAsset> {
    ensureLocalDirectories();

    const parsedUrl = new URL(input.audioUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error('URL de áudio Openverse inválida.');
    }

    const existing = findOpenverseIndexById(input.openverseId);
    if (existing) {
      const existingPath = path.join(SFX_OPENVERSE_DIR, existing.filename);
      if (fs.existsSync(existingPath)) {
        const assetId = encodeAssetId(`openverse/${existing.filename}`);
        const asset = this.localMedia.getSfxAssetById(assetId);
        if (asset) return asset;
      }
    }

    const downloadRes = await axios.get<ArrayBuffer>(input.audioUrl, {
      responseType: 'arraybuffer',
      timeout: 15000,
      maxContentLength: MAX_DOWNLOAD_BYTES,
      maxBodyLength: MAX_DOWNLOAD_BYTES,
      headers: {
        'User-Agent': 'DopeAIVideoStudioLocal/2.0',
      },
    });

    const contentType = String(downloadRes.headers['content-type'] || '');
    const ext = resolveExtension(input.audioUrl, contentType, input.filetype);
    const shortId = input.openverseId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || Date.now().toString(36);
    const slug = slugifyName(input.title, 'openverse-sfx');
    const filename = `${slug}-${shortId}${ext}`;
    const destPath = path.join(SFX_OPENVERSE_DIR, filename);

    await fsp.writeFile(destPath, Buffer.from(downloadRes.data));

    const category = input.category || inferSfxCategory(input.title);
    await upsertIndexMetadata(SFX_OPENVERSE_DIR, {
      filename,
      name: input.title.trim(),
      category,
      license: (input.license || 'CC0').toUpperCase(),
      attribution: input.attribution || undefined,
      openverseId: input.openverseId,
      creator: input.creator || undefined,
      source: 'openverse',
    });

    const assetId = encodeAssetId(`openverse/${filename}`);
    const asset = this.localMedia.getSfxAssetById(assetId);
    if (!asset) {
      throw new Error('Falha ao indexar o áudio baixado do Openverse.');
    }
    return asset;
  }
}
