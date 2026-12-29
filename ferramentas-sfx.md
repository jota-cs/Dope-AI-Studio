# Ferramentas de Efeitos Sonoros (SFX) e Sound Design

Anotações rápidas de ferramentas de auxílio para busca, criação, sincronização e análise de efeitos sonoros em vídeos.

> **Status (Dope Localhost v2.0):** integradas na arquitetura **100% local** (`localhost:3000` + `localhost:5173`):
> - **Openverse:** busca e download com cache local em `media/sfx/openverse/` via aba **3. SFX → Openverse**.
> - **Real SFX (método + starter pack):** starter pack `uisfx` (468 MP3 CC0/MIT em 6 temas) salvo em `media/sfx/starter/` + cues automáticos do Gemini + mixagem e *auto-ducking* via FFmpeg (`sidechaincompress`) em `backend/src/services/hyperframes-render.service.ts`.
> - **Earshot:** conectado como módulo local **opcional** (`backend/src/services/earshot.service.ts`) — habilita automaticamente na aba **3. SFX → Earshot** se você instalar o CLI na máquina (`GET /health` reporta `earshotReady`).

---

## Resumo Comparativo

| Ferramenta | Papel no Fluxo | Execução / Requisitos | Licença / Custo |
| :--- | :--- | :--- | :--- |
| **Openverse** | **Encontra** SFX reais com licença aberta (CC0/CC) | Web ou API pública REST (sem API key) | Open-source / Gratuito |
| **Real SFX** | **Aplica e sincroniza** SFX reais no vídeo com *ducking* | Skill p/ Claude Code · Python 3.9+, FFmpeg/ffprobe | Open-source (78 sons UI CC0 inclusos) |
| **Earshot** | **Analisa/valida** áudio e sync + **gera** SFX simples | CLI / Python / MCP local (CPU) · Python 3.10+, FFmpeg/ffprobe | Open-source / Gratuito (~1,1 GB de modelos locais) |

---

## 1. Openverse

- **Repositório:** https://github.com/WordPress/openverse
- **Categoria:** Catálogo / API de mídias e SFX livres
- **Para que serve:** Buscador e API pública open-source (mantida pelo WordPress) que indexa áudios com licença aberta (Creative Commons) vindos de fontes como Freesound, Wikimedia Commons e Jamendo. Ótimo para encontrar efeitos sonoros, ambientes e músicas com permissão de uso comercial/CC0.
- **Como usar:**
  - Não exige conta nem chave de API.
  - Consulta direta na API (retorna JSON com metadados, URL direta e texto de atribuição — não retorna o binário do áudio):
    ```http
    GET https://api.openverse.org/v1/audio/?q=footsteps&category=sound_effect&license=cc0
    ```
  - **Filtros principais:** `q` (termo), `category` (`sound_effect` / `music`), `license` (`cc0`, `by`, `by-sa`), `license_type` (`commercial`, `modification`), `source` (`freesound`, `wikimedia`).

---

## 2. Real SFX (`real-sfx` — Clipwing)

- **Repositório:** https://github.com/Clipwing/skills
- **Categoria:** Sound design automático com áudios reais
- **Para que serve:** Skill open-source para agentes de código (focada em Claude Code) que faz o *sound design* de vídeos (motion graphics, gravações de tela, HyperFrames) usando **samples reais gravados** (whooshes, cliques, impactos, foley) em vez de som sintético gerado por IA. Já acompanha um pacote inicial de 78 sons de UI CC0 e aceita uma pasta própria de SFX.
- **Pré-requisitos:** Python 3.9+, FFmpeg/ffprobe e uma pasta com biblioteca de SFX.
- **Como usar:**
  - Instalação (quando for usar):
    ```bash
    npx -y skills add Clipwing/skills --skill real-sfx --agent claude-code
    ```
    *(Alternativa: clonar o repositório e copiar a pasta `skills/real-sfx` para `.claude/skills/`.)*
  - Uso: pedir ao agente para adicionar sound design ao vídeo MP4 apontando a pasta da biblioteca de SFX.
  - **Saídas:** MP4 final com áudio, faixa WAV separada apenas com os SFX e relatório de revisão.

---

## 3. Earshot (`Leonxlnx/earshot`)

- **Repositório:** https://github.com/Leonxlnx/earshot
- **Categoria:** Análise ("ouvidos") e geração local de SFX para agentes
- **Para que serve:** CLI, pacote Python e servidor MCP open-source que permite a agentes de IA **ouvir e avaliar áudio**, checar sincronização/qualidade de mixagem em vídeos e **gerar SFX a partir de texto** (UI pops, whooshes, knocks, chimes, etc.). Roda 100% local na **CPU**, sem GPU nem API paga.
- **Pré-requisitos:** Python 3.10+ e FFmpeg/ffprobe.
- **Como usar:**
  - Atenção: o pacote `earshot` no PyPI é outro projeto — instalar direto do GitHub (ou como skill via `npx skills add Leonxlnx/earshot`).
  - Para análise completa, os modelos locais (~1,1 GB) são baixados via `earshot doctor --fetch`.
  - Comandos principais da CLI:
    ```bash
    earshot make "a soft success sound" -o success.wav
    earshot describe recording.wav
    earshot match recording.wav "keyboard click"
    earshot find long_audio.wav "glass breaking"
    ```
  - Também pode ser conectado como **servidor MCP**, mantendo os modelos carregados na memória para evitar demora em cada chamada.

---

<!-- Novas ferramentas abaixo -->
