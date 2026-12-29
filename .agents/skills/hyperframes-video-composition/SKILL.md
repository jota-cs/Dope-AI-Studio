---
name: hyperframes-video-composition
description: >-
  Use esta skill sempre que criar, editar, validar, pré-visualizar ou renderizar composições de vídeo
  HTML/CSS/GSAP utilizando o HyperFrames (heygen-com/hyperframes) no Dope AI Video Studio local.
---

# Skill: Composições de Vídeo com HyperFrames (`hyperframes-video-composition`)

O **Dope AI Video Studio** usa o **HyperFrames** (`v0.10.70`) integrado diretamente ao servidor local unificado (`backend/` na porta `3000`) para gerar vídeos determinísticos (`9:16` e `16:9`) com HTML + CSS + GSAP + FFmpeg (incluindo SFX e auto-ducking).

## 1. Arquitetura Unificada (100% Localhost)

| Camada | Pacote | Onde Roda |
| :--- | :--- | :--- |
| **Preview Web & `.zip`** | `@hyperframes/player` + `fflate` | `frontend/` (`localhost:5173`) |
| **Render MP4 + Mix SFX/Ducking** | `@hyperframes/producer` + `ffmpeg-static` + `ffprobe-static` | `backend/` (`localhost:3000`) |
| **Roteiro, SFX Cues, TTS & Thumb** | `@google/genai` | `backend/` (`localhost:3000`) |

## 2. Contrato da Composição HTML (`index.html`)

1. Runtimes no `<head>`: `gsap@3.12.5` e `@hyperframes/core@0.10.70/dist/hyperframe.runtime.iife.js`.
2. Container `#root` com `data-composition-id`, `data-start="0"`, `data-duration`, `data-width` e `data-height`.
3. Mídias declarativas `<video>` (`data-track-index="0"`), `<audio>` de narração (`data-track-index="2"`) e faixas de SFX (`data-track-index="3..6"`). Nunca chamar `.play()`/`.pause()`/`.currentTime` no script da composição.
4. No render final local (`POST /render`), o FFmpeg do backend gera `sfx-stem.wav`, aplica `sidechaincompress` (*auto-ducking* opcional sob a voz) e salva o vídeo final em `renders/studio/`.

## 3. Como Executar
```powershell
npm run dev
```
*(Inicia `backend/` em `:3000` e `frontend/` em `:5173` simultaneamente.)*
