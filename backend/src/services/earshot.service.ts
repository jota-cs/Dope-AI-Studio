import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { SFX_CUSTOM_DIR, STUDIO_RENDERS_DIR, ensureLocalDirectories } from '../config/local-paths';
import {
  LocalMediaService,
  encodeAssetId,
  inferSfxCategory,
  slugifyName,
  upsertIndexMetadata,
  type LocalSfxAsset,
  type SfxCategory,
} from './local-media.service';

const execFileAsync = promisify(execFile);

export interface EarshotStatus {
  available: boolean;
  binary: string;
  installHint: string;
}

const EARSHOT_INSTALL_HINT =
  'git clone https://github.com/Leonxlnx/earshot && pip install -e .';

let cachedStatus: { value: EarshotStatus; checkedAt: number } | null = null;
const STATUS_CACHE_MS = 15_000;

function getEarshotBinary(): string {
  const configured = process.env.EARSHOT_BIN?.trim();
  return configured && configured.length > 0 ? configured : 'earshot';
}

export async function getEarshotStatus(forceRefresh = false): Promise<EarshotStatus> {
  const now = Date.now();
  if (!forceRefresh && cachedStatus && now - cachedStatus.checkedAt < STATUS_CACHE_MS) {
    return cachedStatus.value;
  }

  const binary = getEarshotBinary();
  let available = false;
  try {
    await execFileAsync(binary, ['--help'], { timeout: 2500, windowsHide: true });
    available = true;
  } catch {
    available = false;
  }

  const value: EarshotStatus = {
    available,
    binary,
    installHint: EARSHOT_INSTALL_HINT,
  };
  cachedStatus = { value, checkedAt: now };
  return value;
}

export class EarshotService {
  private localMedia = new LocalMediaService();

  async generateSfx(input: {
    prompt: string;
    name?: string;
    category?: SfxCategory;
  }): Promise<LocalSfxAsset> {
    const status = await getEarshotStatus();
    if (!status.available) {
      const err = new Error(
        `Earshot não está instalado nesta máquina. Instale via: ${status.installHint}`,
      ) as Error & { statusCode?: number };
      err.statusCode = 503;
      throw err;
    }

    ensureLocalDirectories();
    const slug = slugifyName(input.name || input.prompt, 'earshot-sfx');
    const filename = `${slug}-${Date.now().toString(36)}.wav`;
    const destPath = path.join(SFX_CUSTOM_DIR, filename);

    await execFileAsync(status.binary, ['make', input.prompt.trim(), '-o', destPath], {
      timeout: 120_000,
      windowsHide: true,
    });

    if (!fs.existsSync(destPath)) {
      throw new Error('O Earshot não gerou o arquivo de áudio esperado.');
    }

    const category = input.category || inferSfxCategory(input.prompt);
    await upsertIndexMetadata(SFX_CUSTOM_DIR, {
      filename,
      name: input.name?.trim() || input.prompt.trim().slice(0, 60),
      category,
      license: 'Local (Earshot CPU)',
      source: 'earshot',
      prompt: input.prompt.trim(),
    });

    const assetId = encodeAssetId(`custom/${filename}`);
    const asset = this.localMedia.getSfxAssetById(assetId);
    if (!asset) {
      throw new Error('Falha ao indexar o SFX gerado pelo Earshot.');
    }
    return asset;
  }

  async critiqueRender(requestedFilePath?: string): Promise<{ filePath: string; output: string }> {
    const status = await getEarshotStatus();
    if (!status.available) {
      const err = new Error(
        `Earshot não está instalado nesta máquina. Instale via: ${status.installHint}`,
      ) as Error & { statusCode?: number };
      err.statusCode = 503;
      throw err;
    }

    ensureLocalDirectories();
    let targetPath: string | null = null;

    if (requestedFilePath && requestedFilePath.trim().length > 0) {
      const rootResolved = path.resolve(STUDIO_RENDERS_DIR);
      const candidate = path.resolve(requestedFilePath);
      if (candidate.startsWith(rootResolved + path.sep) && fs.existsSync(candidate)) {
        targetPath = candidate;
      } else {
        throw new Error('Arquivo de render inválido ou fora de renders/studio.');
      }
    } else {
      const files = (await fsp.readdir(STUDIO_RENDERS_DIR))
        .filter((f) => f.toLowerCase().endsWith('.mp4') || f.toLowerCase().endsWith('.webm'))
        .map((f) => {
          const full = path.join(STUDIO_RENDERS_DIR, f);
          return { full, mtimeMs: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      targetPath = files[0]?.full ?? null;
    }

    if (!targetPath) {
      throw new Error('Nenhum vídeo renderizado encontrado em renders/studio/.');
    }

    const { stdout, stderr } = await execFileAsync(status.binary, ['describe', targetPath], {
      timeout: 120_000,
      windowsHide: true,
    });

    const combined = `${stdout || ''}\n${stderr || ''}`.trim();
    return {
      filePath: targetPath,
      output: combined || 'Análise concluída sem saída textual.',
    };
  }
}
