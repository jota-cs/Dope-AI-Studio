import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const BACKEND_DIR = path.join(ROOT_DIR, 'backend');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const MEDIA_SFX_STARTER = path.join(ROOT_DIR, 'media', 'sfx', 'starter');
const MEDIA_SFX_OPENVERSE = path.join(ROOT_DIR, 'media', 'sfx', 'openverse');
const MEDIA_SFX_CUSTOM = path.join(ROOT_DIR, 'media', 'sfx', 'custom');
const MEDIA_BACKGROUNDS = path.join(ROOT_DIR, 'media', 'backgrounds');
const RENDERS_STUDIO = path.join(ROOT_DIR, 'renders', 'studio');

const BACKEND_ENV = path.join(BACKEND_DIR, '.env');
const BACKEND_ENV_EXAMPLE = path.join(BACKEND_DIR, '.env.example');
const SQLITE_DB = path.join(BACKEND_DIR, 'prisma', 'dope.db');
const PRISMA_CLIENT_DIR = path.join(BACKEND_DIR, 'node_modules', '.prisma', 'client');
const FFMPEG_STATIC_DIR = path.join(BACKEND_DIR, 'node_modules', 'ffmpeg-static');
const FFPROBE_STATIC_DIR = path.join(BACKEND_DIR, 'node_modules', 'ffprobe-static');

const STARTER_THEMES = ['cinematic', 'studio', 'scifi', 'minimal', 'arcade', 'organic'];
const CHECK_ONLY = process.argv.includes('--check-only');

function countFilesByExt(dir, ext) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += countFilesByExt(full, ext);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) {
      total += 1;
    }
  }
  return total;
}

function hasGeminiApiKey(envPath) {
  if (!fs.existsSync(envPath)) return false;
  const content = fs.readFileSync(envPath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^GEMINI_API_KEY\s*=\s*(.*)$/);
    if (match) {
      const value = match[1].trim().replace(/^["']|["']$/g, '').trim();
      return value.length > 0;
    }
  }
  return false;
}

function hasCommand(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { shell: true, stdio: 'ignore' });
  return res.status === 0;
}

function runCmd(cmd, args, cwd) {
  const res = spawnSync(cmd, args, {
    cwd,
    shell: true,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error(`Comando falhou (${cmd} ${args.join(' ')}) em ${cwd}`);
  }
}

function ensureDirectories() {
  const dirs = [
    MEDIA_SFX_STARTER,
    MEDIA_SFX_OPENVERSE,
    MEDIA_SFX_CUSTOM,
    MEDIA_BACKGROUNDS,
    RENDERS_STUDIO,
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function installStarterSfxPack() {
  const existingCount = countFilesByExt(MEDIA_SFX_STARTER, '.mp3');
  if (existingCount > 0) {
    console.log(`[SFX] Starter pack já presente (${existingCount} arquivos .mp3). Pulando download.`);
    return;
  }

  console.log('[SFX] Baixando starter pack CC0/MIT (uisfx@0.4.0)...');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dope-uisfx-'));
  try {
    runCmd('npm', ['pack', 'uisfx@0.4.0'], tmpDir);
    runCmd('tar', ['-xzf', 'uisfx-0.4.0.tgz'], tmpDir);

    const pkgDir = path.join(tmpDir, 'package');
    for (const licenseFile of ['LICENSE', 'LICENSE-AUDIO']) {
      const src = path.join(pkgDir, licenseFile);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(MEDIA_SFX_STARTER, licenseFile));
      }
    }

    for (const theme of STARTER_THEMES) {
      const srcDir = path.join(pkgDir, 'sounds', theme);
      const dstDir = path.join(MEDIA_SFX_STARTER, theme);
      if (!fs.existsSync(srcDir)) continue;
      fs.mkdirSync(dstDir, { recursive: true });
      for (const file of fs.readdirSync(srcDir)) {
        if (file.toLowerCase().endsWith('.mp3')) {
          fs.copyFileSync(path.join(srcDir, file), path.join(dstDir, file));
        }
      }
    }

    const total = countFilesByExt(MEDIA_SFX_STARTER, '.mp3');
    console.log(`[SFX] Starter pack pronto com ${total} efeitos sonoros em media/sfx/starter/.`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runDoctor() {
  console.log('\n=== Diagnóstico do Ambiente (Dope AI Video Studio Local) ===\n');

  let hasRequiredFailure = false;
  const ok = (label, detail) => console.log(`  [OK]       ${label}${detail ? ` — ${detail}` : ''}`);
  const warn = (label, detail) => console.log(`  [AVISO]    ${label}${detail ? ` — ${detail}` : ''}`);
  const fail = (label, detail) => {
    hasRequiredFailure = true;
    console.log(`  [FALTA]    ${label}${detail ? ` — ${detail}` : ''}`);
  };
  const optional = (label, detail) => console.log(`  [OPCIONAL] ${label}${detail ? ` — ${detail}` : ''}`);

  const nodeVersion = process.versions.node;
  const nodeMajor = Number(nodeVersion.split('.')[0]);
  if (nodeMajor >= 20) {
    ok('Node.js', `v${nodeVersion}`);
  } else {
    fail('Node.js', `v${nodeVersion} (requer v20.19+ ou v22 LTS)`);
  }

  const dirsOk = [
    MEDIA_SFX_STARTER,
    MEDIA_SFX_OPENVERSE,
    MEDIA_SFX_CUSTOM,
    MEDIA_BACKGROUNDS,
    RENDERS_STUDIO,
  ].every((d) => fs.existsSync(d));
  if (dirsOk) ok('Pastas locais', 'media/ e renders/studio/ criadas');
  else fail('Pastas locais', 'execute npm run setup');

  if (fs.existsSync(BACKEND_ENV)) {
    ok('backend/.env', 'encontrado');
    if (hasGeminiApiKey(BACKEND_ENV)) {
      ok('GEMINI_API_KEY', 'configurada');
    } else {
      warn('GEMINI_API_KEY', 'pendente — preencha sua chave em backend/.env');
    }
  } else {
    fail('backend/.env', 'não encontrado — execute npm run setup');
  }

  if (fs.existsSync(path.join(BACKEND_DIR, 'node_modules'))) {
    ok('backend/node_modules', 'instalado');
  } else {
    fail('backend/node_modules', 'execute npm run setup');
  }

  if (fs.existsSync(path.join(FRONTEND_DIR, 'node_modules'))) {
    ok('frontend/node_modules', 'instalado');
  } else {
    fail('frontend/node_modules', 'execute npm run setup');
  }

  if (fs.existsSync(SQLITE_DB)) {
    ok('Banco SQLite', 'backend/prisma/dope.db pronto');
  } else {
    fail('Banco SQLite', 'dope.db não encontrado — execute npm run setup');
  }

  if (fs.existsSync(PRISMA_CLIENT_DIR)) {
    ok('Prisma Client', 'gerado');
  } else {
    fail('Prisma Client', 'execute npx prisma generate em backend/');
  }

  if (fs.existsSync(FFMPEG_STATIC_DIR) && fs.existsSync(FFPROBE_STATIC_DIR)) {
    ok('FFmpeg / FFprobe', 'ffmpeg-static e ffprobe-static prontos');
  } else {
    fail('FFmpeg / FFprobe', 'execute npm run setup');
  }

  const sfxCount = countFilesByExt(MEDIA_SFX_STARTER, '.mp3');
  if (sfxCount > 0) {
    ok('Starter Pack SFX', `${sfxCount} arquivos .mp3 em media/sfx/starter/`);
  } else {
    fail('Starter Pack SFX', 'pasta vazia — execute npm run setup');
  }

  const hasPython = hasCommand('python', ['--version']) || hasCommand('python3', ['--version']);
  optional(
    'Python 3 (Reddit Extractor)',
    hasPython ? 'detectado no PATH' : 'não encontrado (opcional)',
  );

  const hasEarshot = hasCommand('earshot', ['--help']);
  optional(
    'Earshot CLI (SFX CPU)',
    hasEarshot ? 'detectado no PATH' : 'não instalado (opcional)',
  );

  console.log('');
  if (hasRequiredFailure) {
    console.log('Há pendências obrigatórias. Rode "npm run setup" para corrigir.\n');
    process.exitCode = 1;
  } else {
    console.log('Ambiente pronto! Execute "npm run dev" para abrir o Studio.\n');
  }
}

function runSetup() {
  console.log('=== Dope AI Video Studio — Setup Portátil ===\n');

  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 20) {
    throw new Error(`Node.js v${process.versions.node} detectado. Instale Node.js 20.19+ ou 22 LTS.`);
  }

  console.log('[1/5] Garantindo estrutura de pastas locais...');
  ensureDirectories();

  console.log('[2/5] Verificando backend/.env...');
  if (!fs.existsSync(BACKEND_ENV) && fs.existsSync(BACKEND_ENV_EXAMPLE)) {
    fs.copyFileSync(BACKEND_ENV_EXAMPLE, BACKEND_ENV);
    console.log('      backend/.env criado a partir de backend/.env.example.');
  } else if (fs.existsSync(BACKEND_ENV)) {
    console.log('      backend/.env já existe — preservando suas configurações.');
  }

  console.log('[3/5] Instalando dependências (backend e frontend)...');
  runCmd('npm', ['install', '--engine-strict=false'], BACKEND_DIR);
  runCmd('npm', ['install'], FRONTEND_DIR);

  console.log('[4/5] Sincronizando banco SQLite e gerando Prisma Client...');
  runCmd('npx', ['prisma', 'db', 'push', '--skip-generate'], BACKEND_DIR);
  runCmd('npx', ['prisma', 'generate'], BACKEND_DIR);

  console.log('[5/5] Verificando starter pack de efeitos sonoros (CC0/MIT)...');
  installStarterSfxPack();

  runDoctor();
}

try {
  if (CHECK_ONLY) {
    runDoctor();
  } else {
    runSetup();
  }
} catch (error) {
  console.error('\n[ERRO NO SETUP]', error instanceof Error ? error.message : error);
  process.exit(1);
}
