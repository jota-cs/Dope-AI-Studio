import { spawn } from 'node:child_process';
import os from 'node:os';

const processes = [
  { name: 'BACKEND', color: '\x1b[33m', cmd: 'npm', args: ['--prefix', 'backend', 'run', 'dev'] },
  { name: 'FRONTEND', color: '\x1b[36m', cmd: 'npm', args: ['--prefix', 'frontend', 'run', 'dev'] },
];

const reset = '\x1b[0m';
const children = [];
let shuttingDown = false;

function getLanIps() {
  const ips = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    if (!entries) continue;
    for (const iface of entries) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return Array.from(new Set(ips));
}

function prefixStream(stream, label, color, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        target.write(`${color}[${label}]${reset} ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${color}[${label}]${reset} ${buffer}\n`);
    }
  });
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Processo já finalizado.
      }
    }
  }
  setTimeout(() => process.exit(exitCode), 300);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const lanIps = getLanIps();
console.log('Iniciando Dope AI Video Studio (Local + Rede LAN)...');
console.log('  Backend + Render Engine : http://localhost:3000');
console.log('  Frontend Studio (Vite)  : http://localhost:5173');
for (const ip of lanIps) {
  console.log(`  Rede LAN (Studio Dev)   : http://${ip}:5173  (API: http://${ip}:3000)`);
}
console.log('');

for (const proc of processes) {
  const child = spawn(proc.cmd, proc.args, {
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  children.push(child);

  if (child.stdout) prefixStream(child.stdout, proc.name, proc.color, process.stdout);
  if (child.stderr) prefixStream(child.stderr, proc.name, proc.color, process.stderr);

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`${proc.color}[${proc.name}]${reset} encerrou com código ${code ?? 1}.`);
      shutdown(code ?? 1);
    }
  });
}
