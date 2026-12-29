# Dope AI Video Studio (100% Localhost)

Estúdio local completo para transformar histórias do Reddit em vídeos de alta retenção (`9:16` Shorts/TikTok/Reels e `16:9` YouTube) usando **Google Gemini** (`@google/genai`), **HyperFrames** (`@hyperframes/producer` + `@hyperframes/player`), **FFmpeg**, pipeline de efeitos sonoros (**Openverse** + starter pack CC0 `uisfx` + *auto-ducking* + **Earshot** opcional) e coletor **RedditUltimateContentExtractor** (Python + SeleniumBase) integrado ao **SQLite local**.

- **Frontend Studio (Vite):** `http://localhost:5173` *(abre direto no Studio, sem tela de login)*
- **Servidor Unificado (API + Render + FFmpeg + SFX + SQLite):** `http://localhost:3000`
- **Repositório:** `https://github.com/jota-cs/Dope-AI-Studio`
- **Banco de Dados:** SQLite local (`backend/prisma/dope.db` — sem Docker nem serviços de nuvem)

---

## 1. Arquitetura do Monorepo

| Diretório | Stack Principal | Responsabilidade |
| :--- | :--- | :--- |
| `frontend/` | React 19, TypeScript, Vite 8, Tailwind CSS v4, `@hyperframes/player`, `fflate` | Interface responsiva (PC e Mobile) em **fluxo linear de 7 etapas + Troféu** (`Origem` → `Roteiro` → `Narração` → `SFX` → `Visual` → `Thumb` → `Render` → `Pronto`), aba `Reddit` e modo visual alternativo **Steam Clássica (VGUI2)**. |
| `backend/` | Node.js, Express, TypeScript, Prisma (**SQLite `dope.db`**), Zod, `@google/genai`, `@hyperframes/producer`, `ffmpeg-static`, `ffprobe-static`, `multer` | Servidor local unificado (porta `3000`): API REST com usuário local automático (`local@dope.studio`), geração Gemini, biblioteca SQLite `reddit_posts` sincronizada com `output_lotes/`, execução de scripts Python via `spawn(..., { shell: false })`, busca/cache Openverse, Earshot opcional e renderização determinística HyperFrames + mixagem FFmpeg. |
| `RedditUltimateContentExtractor/` | Python `3.10+`, SeleniumBase (`uc=True`) | Extração em lote por subreddit (`main.py` → `output_lotes/*.json`) e CLI sob demanda de post único (`extract_url.py` → JSON temporário importado pelo backend no SQLite). |
| `scripts/` | Node.js ESM (`setup.mjs`, `dev.mjs`) | Bootstrap portátil (`npm run setup` / `npm run doctor`) e inicializador paralelo (`npm run dev`). |
| `media/` | Pastas locais *(conteúdo ignorado no Git)* | `media/sfx/starter/` (`468` SFX CC0/MIT baixados pelo setup), `media/sfx/openverse/` (cache), `media/sfx/custom/` (uploads/Earshot), `media/backgrounds/` (vídeos de fundo reutilizáveis). |
| `renders/studio/` | Saída local *(ignorado no Git)* | MP4s finais renderizados e faixas `.sfx.wav` separadas. |
| `.agents/` | Markdown | Regras, skills e subagentes do workspace para assistentes de IA. |

---

## 2. 🤖 Playbook de Instalação Automatizada (Para Outro Agente de IA)

> [!IMPORTANT]
> Se você é um agente de IA configurando este repositório em uma nova máquina, siga esta sequência exata e **nunca invente ou commite chaves/senhas reais**. Peça ao usuário os valores secretos indicados abaixo quando necessário.

### Pré-requisitos obrigatórios
- **Git**
- **Node.js `20.19+` ou `22 LTS`** *(para compatibilidade com CLI do HyperFrames, prefira `22.19+` se disponível; veja a seção 8)*
- **Google Chrome** ou **Chromium** instalado na máquina *(usado pelo HyperFrames para renderizar vídeo HTML/CSS/GSAP e pelo SeleniumBase)*
- **Chave `GEMINI_API_KEY`** *(criada em [Google AI Studio](https://aistudio.google.com/app/apikey))*

### Pré-requisitos opcionais
- **Python `3.10+`** com `pip` *(necessário apenas para o extrator Reddit `RedditUltimateContentExtractor/` e para o `Earshot`)*

### Passo a passo executável

#### A) Clonar e rodar o setup portátil (Windows PowerShell / macOS / Linux)
```bash
git clone https://github.com/jota-cs/Dope-AI-Studio.git
cd Dope-AI-Studio
npm run setup
```
O script `scripts/setup.mjs` é multiplataforma e executa automaticamente:
1. Cria `media/sfx/{starter,openverse,custom}`, `media/backgrounds/` e `renders/studio/`.
2. Copia `backend/.env.example` → `backend/.env` *(somente se ainda não existir; nunca sobrescreve chaves reais)*.
3. Executa `npm install` em `backend/` (`--engine-strict=false`) e em `frontend/`.
4. Executa `npx prisma db push --skip-generate` e `npx prisma generate` em `backend/`, criando `backend/prisma/dope.db`.
5. Baixa `uisfx@0.4.0` e extrai **468 efeitos sonoros CC0/MIT** para `media/sfx/starter/`.

#### B) Solicitar e preencher as credenciais (NÃO commitar!)
1. Peça ao usuário a chave **`GEMINI_API_KEY`** e preencha em `backend/.env`:
   ```env
   GEMINI_API_KEY="COLE_A_CHAVE_AQUI"
   ```
2. *(Opcional, se o usuário for usar a extração em lote ou posts com login/NSFW do Reddit)*:
   Copie `RedditUltimateContentExtractor/.env.example` → `RedditUltimateContentExtractor/.env` e peça ao usuário `REDDIT_USER` e `REDDIT_PASS`:
   ```env
   REDDIT_USER="seu_usuario_reddit"
   REDDIT_PASS="sua_senha_reddit"
   ```
3. *(Opcional)* Se o projeto estiver dentro do **OneDrive/Dropbox**, sugira configurar `MEDIA_DIR` e `RENDERS_DIR` em `backend/.env` para uma pasta fora da nuvem (ex.: `C:/DopeMedia` e `C:/DopeRenders`).

#### C) Instalar o módulo Python opcional (`RedditUltimateContentExtractor/`)
**Windows (PowerShell):**
```powershell
Set-Location RedditUltimateContentExtractor
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Set-Location ..
```
*(Sem PowerShell ativado, também funciona direto via `.\.venv\Scripts\python.exe -m pip install -r requirements.txt` — o backend detecta `.venv/` automaticamente!)*

**macOS / Linux:**
```bash
cd RedditUltimateContentExtractor
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cd ..
```

#### D) Checklist objetivo de verificação (rodar antes de concluir)
**Windows PowerShell 5.1 *(nunca use `&&` ou `||`; use `;`)*:**
```powershell
npm run doctor
Set-Location backend; npm run build; Set-Location ..
Set-Location frontend; npm run build; Set-Location ..
python -m py_compile "RedditUltimateContentExtractor/extract_url.py" "RedditUltimateContentExtractor/Reddit/SinglePostExtractor.py" "RedditUltimateContentExtractor/main.py"
```
**macOS / Linux:**
```bash
npm run doctor && npm run build
python3 -m py_compile RedditUltimateContentExtractor/extract_url.py RedditUltimateContentExtractor/Reddit/SinglePostExtractor.py RedditUltimateContentExtractor/main.py
```

#### E) Subir a aplicação e validar endpoints
```bash
npm run dev
```
Confirme:
- `GET http://localhost:3000/health` retorna JSON com `"status": "ok"` e `"ffmpegReady": true`.
- `GET http://localhost:3000/reddit/posts` retorna JSON `{ "count": ..., "subreddits": [...], "items": [...] }` *(sem precisar de token/login)*.
- `http://localhost:5173/` abre direto na **Etapa 1 — Origem da História** (sem tela de login).

---

## 3. Inventário Completo de Tokens, Credenciais e Variáveis de Ambiente

> [!CAUTION]
> **Nenhum arquivo `.env`, banco `.db` ou credencial real está no Git.** Todos os arquivos `.env` são ignorados por `.gitignore`. Use os arquivos `.env.example` como referência.

### A) `backend/.env` *(template: [`backend/.env.example`](backend/.env.example))*

| Variável | Obrigatória? | Padrão | Origem / Para que serve |
| :--- | :---: | :--- | :--- |
| **`GEMINI_API_KEY`** | **Sim** | *(vazia)* | Chave única do **Google AI Studio** ([aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey)). Alimenta geração de roteiro, narração TTS, conceitos de thumbnail e geração de arte de fundo. |
| `DATABASE_URL` | **Sim** | `"file:./dope.db"` | Caminho do banco SQLite local gerenciado pelo Prisma (`backend/prisma/dope.db`). |
| `PORT` | Não | `3000` | Porta HTTP do servidor unificado Express. |
| `HOST` | Não | `0.0.0.0` | Interface de bind (`0.0.0.0` permite acesso na rede local LAN). |
| `NODE_ENV` | Não | `development` | Ambiente de execução Node.js. |
| `JWT_SECRET` | Não | `local-dev-secret` | Segredo JWT interno (mantido por compatibilidade; o modo localhost autentica automaticamente em `local@dope.studio`). |
| `FRONTEND_URL` | Não | `http://localhost:5173` | Origem do Vite em desenvolvimento. |
| `MEDIA_DIR` | Não | `./media` (raiz) | Redireciona biblioteca de SFX e backgrounds (recomendado fora do OneDrive/Dropbox). |
| `RENDERS_DIR` | Não | `./renders` (raiz) | Redireciona saída dos MP4s e faixas `.sfx.wav`. |
| `PYTHON_BIN` | Não | auto-detecta `.venv/` | Caminho explícito para o executável Python usado pelo extrator Reddit. |
| `EARSHOT_BIN` | Não | `earshot` no `PATH` | Caminho explícito para o binário opcional **Earshot** (SFX via CPU e auditoria de áudio). |
| `HYPERFRAMES_FFMPEG_PATH` | Não | `ffmpeg-static` | Sobrescreve o binário FFmpeg usado pelo `@hyperframes/producer`. |
| `HYPERFRAMES_FFPROBE_PATH` | Não | `ffprobe-static` | Sobrescreve o binário FFprobe usado pelo `@hyperframes/producer`. |

### B) `frontend/.env` *(template: [`frontend/.env.example`](frontend/.env.example))*

| Variável | Obrigatória? | Padrão | Para que serve |
| :--- | :---: | :--- | :--- |
| `VITE_API_URL` | Não | `http://localhost:3000` | URL da API unificada. Em dev (`:5173`), já aponta automaticamente para `:3000` no mesmo host (inclusive em acesso LAN). |

### C) `RedditUltimateContentExtractor/.env` *(template: [`RedditUltimateContentExtractor/.env.example`](RedditUltimateContentExtractor/.env.example))*

| Variável | Obrigatória? | Padrão | Para que serve |
| :--- | :---: | :--- | :--- |
| **`REDDIT_USER`** | Condicional | *(vazia)* | Usuário da conta Reddit. Obrigatório para o coletor em lote (`main.py`) e para fallback de login em posts restritos/NSFW no `extract_url.py`. |
| **`REDDIT_PASS`** | Condicional | *(vazia)* | Senha da conta Reddit (usada apenas localmente pelo SeleniumBase; nunca sai do host nem vai para o Git). |
| `REDDIT_EXTRACTOR_SUBREDDITS` | Não (runtime) | todos (`12` subs) | Variável injetada pelo backend ao rodar `main.py` com filtro de subreddits selecionado pela UI. |

### D) Serviços e dados que **NÃO** exigem token ou chave
- **Openverse SFX API:** busca pública de efeitos sonoros CC0/comerciais sem chave de API.
- **Starter Pack `uisfx@0.4.0` (468 MP3 CC0/MIT):** baixado do registro npm automaticamente por `npm run setup`.
- **Autenticação do Studio:** usuário local automático (`local@dope.studio`) criado no SQLite — não há tela de login nem conta externa (Supabase/Docker não são mais usados).
- **Lotes JSON do Reddit (`RedditUltimateContentExtractor/output_lotes/`):** ignorados no Git (para não versionar conteúdo extraído localmente). Ao rodar o extrator em lote na nova máquina, o backend sincroniza automaticamente os arquivos `.json` para a tabela `reddit_posts` no SQLite.

---

## 4. Modelos Gemini Utilizados (via SDK oficial `@google/genai`)

Todos os recursos de IA utilizam exclusivamente a mesma variável **`GEMINI_API_KEY`**:

| Recurso no Studio | Modelo configurado | Arquivo |
| :--- | :--- | :--- |
| Roteiro viral estruturado (JSON) | `gemini-helium` | `backend/src/services/studio-script.service.ts` |
| 3 conceitos de título de Thumbnail (JSON) | `gemini-helium` | `backend/src/services/studio-thumbnail.service.ts` |
| Narração dramática (TTS) | `gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts` | `backend/src/services/studio-tts.service.ts` |
| Arte de fundo da Thumbnail | `gemini-nano-banana-2.1` / `gemini-3.1-flash-lite-image` | `backend/src/services/studio-thumbnail.service.ts` |

---

## 5. Como Usar o Studio (Fluxo Linear)

A aplicação abre diretamente no fluxo linear de **7 etapas + Troféu** (responsivo em PC e Mobile):

1. **Origem** — Duas modalidades:
   - **Extrair por Link (Python):** cola a URL de um post do Reddit, aciona `extract_url.py` (SeleniumBase), exibe logs ao vivo e salva automaticamente no SQLite (`reddit_posts`).
   - **Posts Prontos:** cards selecionáveis da biblioteca SQLite (sincronizada automaticamente com `output_lotes/` + links extraídos), com busca, chips por subreddit, filtro de origem, ordenação, modal *Espiar texto completo* e *sticky bottom bar*.
   - *(Também preserva atalhos para Produção Rápida, Rascunhos Salvos e História de Exemplo.)*
2. **Roteiro** — Banner compacto da origem (`Trocar história`), configurações (`9:16` / `16:9`, idioma, duração alvo, nível de tensão) e abas internas (`Roteiro em Segmentos` / `Texto Original (Reddit)`).
3. **Narração** — Gemini TTS, gravação pelo microfone com teleprompter ou importação de áudio local (`.wav`/`.mp3`).
4. **SFX** — Cues sincronizados na timeline, biblioteca local `media/sfx/`, busca/importação Openverse, auto-ducking FFmpeg e Earshot opcional.
5. **Visual** — Modo de leitura, animação GSAP, tema do card, cor de destaque, `media/backgrounds/`, upload local, velocidade (`0.25×–4×`), *in-point* e preview ao vivo embutido.
6. **Thumb** — Thumbnail minimalista Reddit (título, selo da parte, blur do frame/contexto IA/imagem local, sugestões A/B/C e download PNG/JPG).
7. **Render → Pronto 🏆** — Renderização MP4 HD via HyperFrames local, download `.zip`, exportação rápida pelo navegador, salvamento no SQLite e tela final de conclusão com caminhos locais em `renders/studio/`.

- **Aba `Reddit`:** disparo em lote do `RedditUltimateContentExtractor/main.py` direto pela interface, com logs ao vivo e gestão de `output_lotes/`.
- **Tema alternativo `VGUI2`:** botão no canto superior direito alterna o modo visual opcional **Steam Clássica (VGUI2, 2003–2009)**, 100% isolado em `frontend/src/styles/steam-vgui2.css` e persistido em `localStorage`.

---

## 6. Comandos Principais

| Comando | O que faz |
| :--- | :--- |
| `npm run setup` | Cria pastas, copia `backend/.env.example`, instala dependências, cria SQLite/Prisma e baixa 468 SFX iniciais |
| `npm run doctor` | Diagnostica Node, pastas, `.env`, `GEMINI_API_KEY`, DB, Prisma, FFmpeg, SFX, Python e Earshot |
| `npm run dev` | Sobe Backend (`:3000`) e Frontend (`:5173`) em modo dev com URLs LAN |
| `npm run start:lan` | Compila tudo e sobe em **1 porta única (`0.0.0.0:3000`)** para outros PCs/celulares na rede |
| `npm run dev:backend` | Sobe apenas o servidor unificado (`:3000`) |
| `npm run dev:frontend` | Sobe apenas o Vite (`:5173`) |
| `npm run build` | Compila `backend/` (`tsc`) e `frontend/` (`tsc -b && vite build`) |

---

## 7. Módulos Opcionais

### Earshot Local (SFX por texto na CPU e auditoria de áudio)
Se você instalar o [Earshot](https://github.com/Leonxlnx/earshot) localmente e deixá-lo no `PATH` (ou definir `EARSHOT_BIN` em `backend/.env`), o backend detecta automaticamente via `/health` e habilita a aba **SFX → Earshot**.

### Execução manual da CLI Python de post único
```bash
cd RedditUltimateContentExtractor
python -u extract_url.py --url "https://www.reddit.com/r/confession/comments/EXEMPLO/" --output "saida.json"
```
*(Em produção local, o próprio backend chama esse script via `POST /reddit/extractor/extract-url` e importa o JSON no SQLite — o Python nunca grava diretamente no banco.)*

---

## 8. Armadilhas Conhecidas & Troubleshooting

| Problema | Causa / Solução |
| :--- | :--- |
| **HyperFrames / Chrome não encontrado** | Confirme que Google Chrome ou Chromium está instalado. O CLI oficial `hyperframes` exige Node `>= 22.19` para `browser ensure`; se estiver em Node `22.14`–`22.18`, atualize para Node 22 LTS mais recente ou instale `chrome-headless-shell` no cache `~/.cache/hyperframes/chrome`. |
| **`ffmpeg_unavailable` no HyperFrames** | O `@hyperframes/parsers` ignora `node_modules` no `PATH` e lê apenas `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH`. O backend já configura ambas automaticamente em `backend/src/services/hyperframes-render.service.ts`. |
| **`EPERM` ao rodar `npx prisma generate` no Windows** | Algum processo `node.exe` (`backend/dist/server.js`) está segurando `query_engine-windows.dll.node`. Encerre o servidor antes de rodar `npx prisma generate`. |
| **`database is locked` no SQLite** | Projeto dentro do OneDrive/Dropbox causando lock de arquivo. Mova o repositório ou redirecione `DATABASE_URL` / `MEDIA_DIR` / `RENDERS_DIR` para fora da nuvem. |
| **Reddit retorna HTTP 403 no `POST /reddit/fetch`** | Firewall anti-bot do Reddit bloqueia chamadas diretas `.json`. Use a modalidade **`Extrair por Link (Python)`** na Etapa 1 (usa SeleniumBase `uc=True` no navegador real). |
| **Microfone bloqueado em outro PC/celular na LAN** | Navegadores exigem `https://` fora de `localhost`. Use [Tailscale](https://tailscale.com/) (`tailscale serve`) se gravar voz em dispositivos remotos. |
| **PowerShell 5.1 no Windows** | Não use `&&` ou `||`; encadeie comandos com `;`. |
