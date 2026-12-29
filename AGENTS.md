# Dope AI Video Studio — Maestro Global (Arquitetura 100% Localhost)

Este workspace reúne o ecossistema completo do **Dope AI Video Studio**: uma plataforma **100% localhost** para criação, gravação, sound design e renderização automatizada de vídeos de alta retenção utilizando templates HTML/CSS/GSAP (`@hyperframes/producer`), FFmpeg local, curadoria de histórias do Reddit e geração via IA (Google Gemini).

---

## 1. Mapa Arquitetural do Workspace

| Módulo | Stack Principal | Papel no Sistema |
| :--- | :--- | :--- |
| `frontend/` | React 19, TypeScript, Vite 8, **Tailwind CSS v4** (`@tailwindcss/vite`), `@hyperframes/player` | Interface do Studio (porta `5173`): abre direto no Studio sem tela de login, com abas de Roteiro, Narração (`TTS`/Microfone), Sound Design (`SFX`), Visual (`media/backgrounds/`), Thumbnail, Rascunhos, Curadoria Reddit e Assistente IA. Cliente HTTP centralizado em `frontend/src/services/api.ts`. |
| `backend/` | Node.js, Express, TypeScript, Prisma (**SQLite local `dope.db`**), Zod, `@google/genai`, `@hyperframes/producer`, `ffmpeg-static`, `ffprobe-static`, `multer` | Servidor local unificado (porta `3000`): API REST com usuário local automático (sem gate de login), geração de roteiros/SFX cues/TTS/thumbnails com Gemini, busca/cache **Openverse**, integração opcional **Earshot** (CPU), biblioteca local de mídia e renderização determinística HyperFrames + mixagem FFmpeg com *auto-ducking*. |
| `media/` | Pastas locais | `media/sfx/starter/` (starter pack CC0/MIT `uisfx`), `media/sfx/openverse/` (cache baixado do Openverse), `media/sfx/custom/` (uploads/Earshot), `media/backgrounds/` (vídeos de fundo reutilizáveis). |
| `renders/studio/` | Saída local | MP4s finais renderizados e faixas `.sfx.wav` separadas salvas automaticamente pelo backend. |
| `RedditUltimateContentExtractor/` | Python, SeleniumBase | Motor local de coleta anti-rate-limit que extrai lotes JSON curados por nicho narrativo para alimentar o pipeline de roteiros. |

---

## 2. Como Iniciar Localmente (1 Comando)

Na raiz do workspace:

```powershell
npm run dev
```

Isso sobe simultaneamente:
- **Backend + Render Engine + FFmpeg:** `http://localhost:3000`
- **Frontend Studio (Vite):** `http://localhost:5173`

*(Scripts individuais: `npm run dev:backend`, `npm run dev:frontend`, `npm run build`.)*

---

## 3. Protocolo de Orquestração e Critério de Pronto

1. **Contrato Primeiro (`Contract-First`)**: defina schemas Zod/rotas em `backend/` antes de sincronizar tipos e chamadas em `frontend/src/services/api.ts` e `frontend/src/types/studio.types.ts`.
2. **Consulte as Skills** em `.agents/skills/` (`fullstack-api-feature`, `video-template-system`, `reddit-to-video-pipeline`, `hyperframes-video-composition`).
3. **Subagentes Especializados**: `backend-video-api` (`backend/`), `frontend-studio` (`frontend/`), `reddit-script-engine` (`RedditUltimateContentExtractor/`), `qa-verifier` (auditoria e `npm run build`), `browser` (testes visuais).
4. **Definition of Done**:
   - `Set-Location backend; npx prisma generate; npm run build` sem erros.
   - `Set-Location frontend; npm run build` sem erros.
   - Contratos REST/Zod sincronizados com `frontend/src/services/api.ts`.

---

## 4. Invariantes Globais

- **Sincronia Front <-> Back**: nunca crie ou altere rotas Express sem atualizar `frontend/src/services/api.ts` e `frontend/src/types/studio.types.ts`.
- **Estilização com Tailwind CSS v4**: novos componentes no `frontend/` usam apenas classes utilitárias Tailwind (`style` inline apenas para coordenadas/dimensões dinâmicas em runtime).
- **Segurança Local e Segredos**: nunca commite chaves de API em código-fonte — use `backend/.env` (`GEMINI_API_KEY`, `DATABASE_URL="file:./dope.db"`). Ao servir arquivos de `media/` ou `renders/`, valide estritamente o caminho resolvido dentro do diretório permitido contra path traversal.
- **SDK Oficial Gemini**: use exclusivamente `@google/genai` (nunca `@google/generative-ai`).
- **ESM em Backend CommonJS**: `@hyperframes/producer` é ESM-only; carregue-o via dynamic `import()` preservado por `new Function('specifier', 'return import(specifier)')` dentro de `backend/src/services/hyperframes-render.service.ts`.
