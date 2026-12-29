---
name: video-template-system
description: >-
  Use esta skill ao projetar ou implementar recursos de Templates de Vídeo, gravação de câmera/microfone/tela
  no navegador (MediaRecorder/WebRTC), preview de cenas (9:16 ou 16:9) ou geração/edição de mídia com IA no Studio.
---

# Skill: Sistema de Templates e Gravação de Vídeo (`video-template-system`)

Esta skill padroniza como o **Dope AI Video Studio** estrutura templates reutilizáveis, captura gravações do criador no navegador e combina roteiros/IA em projetos de vídeo.

## 1. Modelo Conceitual de um Template de Vídeo

Todo template de vídeo deve ser representado por uma estrutura JSON declarativa e extensível (fácil de salvar em coluna `Json` do Prisma no PostgreSQL e renderizar no preview React):

```typescript
export type AspectRatio = '9:16' | '16:9' | '1:1';

export type BackgroundSourceType =
  | 'user_recording'   // Câmera, tela ou vídeo gravado pelo criador no Studio
  | 'broll_preset'     // Vídeo de fundo (ex.: gameplay, paisagem urbana, suspense)
  | 'ai_generated';    // Clipe/imagem gerado via Gemini API

export interface TemplateSceneSlot {
  id: string;
  role: 'hook' | 'setup' | 'escalation' | 'climax' | 'cta';
  label: string;
  targetDurationSec: number;
  scriptPlaceholder: string;
  backgroundType: BackgroundSourceType;
  overlayStyle: 'reddit_card' | 'bold_captions' | 'split_screen_cam' | 'minimal';
}

export interface VideoTemplateConfig {
  aspectRatio: AspectRatio;
  category: 'reddit_story' | 'commentary_cam' | 'listicle_ulpt' | 'mystery_short';
  voiceConfig: {
    mode: 'user_mic' | 'gemini_tts';
    presetVoice?: string;
    speed?: number;
  };
  captionStyle: {
    enabled: boolean;
    position: 'center' | 'bottom' | 'top';
    highlightActiveWord: boolean;
  };
  scenes: TemplateSceneSlot[];
}
```

## 2. Padrão de Gravação de Vídeo/Áudio no Frontend (`MediaRecorder`)

Ao construir recursos de gravação no `frontend/` (câmera, apenas voz para narração ou captura de tela + webcam):

1. **Hook Dedicado (`useMediaRecorder`)**:
   - Separe os estados: `'idle' | 'requesting_permission' | 'ready' | 'recording' | 'paused' | 'stopped' | 'error'`.
   - Liste dispositivos disponíveis (`navigator.mediaDevices.enumerateDevices()`) para permitir escolha de microfone e webcam.
   - Escolha `mimeType` suportado com fallback seguro:
     `MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm'`.
2. **Gerenciamento Estrito de Recursos**:
   - Acumule chunks em `ondataavailable` apenas durante a gravação ativa e gere o `Blob` final em `onstop`.
   - **Obrigatório**: Ao desmontar o componente ou fechar o modal de gravação, execute:
     - `stream.getTracks().forEach(track => track.stop())`
     - `URL.revokeObjectURL(previewUrl)`
3. **UI Tailwind de Estúdio**:
   - Respeite a proporção real do template no container de preview usando classes Tailwind (`aspect-[9/16] max-h-[70vh]` para Shorts/TikTok/Reels ou `aspect-video` para YouTube `16:9`).
   - Exiba indicador visual claro de gravação ativa (cronômetro, badge `REC` pulsante e medidor simples de nível de áudio quando aplicável).

## 3. Integração com Geração de Mídia Gemini e Limite de RAM

- **No Backend (512MB RAM)**:
  - Não faça transcodificação `ffmpeg` pesada em memória dentro da instância principal de 512MB se puder estourar a RAM; prefira orquestrar metadados/roteiros/TTS enxutos, streaming direto para Object Storage (ex.: Supabase Storage) ou delegar geração generativa à API Gemini.
- **Skills Complementares Instaladas**:
  - Para TTS, roteirização estruturada e multimodalidade com `@google/genai`, consulte a skill `gemini-api-dev`.
  - Para geração e edição generativa de clipes de vídeo, consulte a skill `gemini-omni-flash-api`.
