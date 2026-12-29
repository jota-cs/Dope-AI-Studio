---
trigger: glob
globs: "**/frontend/**"
description: "Padrões de React 19, TypeScript, Tailwind CSS v4, recursos de gravação/mídia e consumo de API no frontend do Studio."
---

# Regras do Módulo Frontend (`frontend/`)

## 1. Stack e Organização Visual (Tailwind CSS v4)
- **Tailwind CSS Obrigatório**: O projeto utiliza Vite 8 + `@tailwindcss/vite` (`@import "tailwindcss";` em `src/index.css`). Construa todos os novos layouts, cards, modais, timelines e controles de vídeo exclusivamente com classes utilitárias do Tailwind CSS.
- **Proibição de Estilos Inline de Layout**: Não adicione `style={{ ... }}` para cores, tipografia, bordas ou posicionamento estático. A única exceção permitida é para propriedades matemáticas dinâmicas em tempo real (ex.: `transform`, `width: ${progress}%` de barra de progresso de áudio/vídeo ou aspect-ratio arbitrário de canvas).
- **Migração Gradual**: Ao modificar arquivos legados que ainda possuam estilos inline (`src/App.tsx`, `src/pages/Auth.tsx`, `src/pages/RedditManager.tsx`, `src/components/Chatbot.tsx`), converta os trechos editados para classes Tailwind limpas e consistentes.

## 2. Arquitetura de Componentes do Video Studio
- **Separação de Responsabilidades**:
  - `src/pages/`: Vistas completas de rota/aba (ex.: Studio de Criação, Galeria de Templates, Módulo Reddit, Autenticação).
  - `src/components/`: Componentes reutilizáveis e focados (ex.: gravador de mídia, player de preview 9:16 e 16:9, editor de blocos de roteiro, seletor de template).
  - `src/hooks/` *(criar quando necessário)*: Encapsule lógica complexa de hardware/navegador, como `useMediaRecorder`, `useAudioDevices` ou `useVideoPreview`, fora do JSX visual.
  - `src/types/` *(criar quando necessário)*: Interfaces compartilhadas de `VideoTemplate`, `VideoScene`, `RedditPost`, `ScriptPayload`.
- **Tipagem Estrita**: Proibido usar `any` em props, estados ou respostas de API. Use `type` imports (`import { type FormEvent } from 'react'`) compatíveis com `tsconfig.app.json`.

## 3. Cliente HTTP e Autenticação
- **Centralização em `src/services/api.ts`**: Nunca espalhe chamadas `fetch()` diretas dentro de páginas ou componentes. Todas as chamadas ao backend devem passar pelo objeto `api` em `src/services/api.ts`.
- **Extensão do Cliente**: Quando um recurso exigir `PUT`, `DELETE`, `PATCH` ou upload `multipart/form-data` (ex.: envio de `Blob` de vídeo/áudio gravado sem forçar `'Content-Type': 'application/json'`), adicione o método tipado diretamente em `src/services/api.ts`.
- **Chaves de Sessão**: Preserve o padrão existente no `localStorage`:
  - `@GeraEntretenimento:token`
  - `@GeraEntretenimento:userId`
  - `@GeraEntretenimento:userName`

## 4. Engenharia de Mídia, Gravação e Memória no Navegador
- **Limpeza de Hardware (`MediaStream`)**: Todo componente ou hook que solicitar câmera, microfone ou tela (`navigator.mediaDevices.getUserMedia` / `getDisplayMedia`) **deve** encerrar todas as tracks (`stream.getTracks().forEach(t => t.stop())`) no cleanup do `useEffect` e ao parar a gravação, evitando deixar a câmera do usuário presa.
- **Limpeza de Object URLs**: Sempre que gerar preview local com `URL.createObjectURL(blob)`, revogue a URL anterior com `URL.revokeObjectURL(url)` ao trocar de gravação ou desmontar o componente para evitar vazamento de RAM no navegador.
- **Processamento Leve no Cliente**: Prefira realizar filtros rápidos, ordenações de listas e pré-visualizações de texto/legendas no cliente (como já feito em `RedditManager.tsx`) para poupar CPU/RAM do backend.
