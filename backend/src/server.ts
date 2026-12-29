import fs from 'node:fs';
import path from 'node:path';
import { app } from './app';
import { FRONTEND_DIST_DIR } from './config/local-paths';
import { getLanUrls } from './config/network';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

app.listen(PORT, HOST, () => {
  const lanUrls = getLanUrls(PORT);
  const hasFrontendBuild = fs.existsSync(path.join(FRONTEND_DIST_DIR, 'index.html'));

  console.log(`\n[Server] Dope AI Video Studio ativo (${process.env.NODE_ENV || 'development'})`);
  console.log(`  Local    : http://localhost:${PORT}`);
  for (const url of lanUrls) {
    console.log(`  Rede LAN : ${url}`);
  }
  if (hasFrontendBuild) {
    console.log('  Frontend : servido integrado (SPA em frontend/dist/)');
  }
  console.log('');
});
