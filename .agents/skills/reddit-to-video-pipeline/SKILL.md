---
name: reddit-to-video-pipeline
description: >-
  Use esta skill ao construir fluxos que transformam posts ou lotes de subreddits do Reddit
  em roteiros narrativos, cenas de vídeo e preenchimento automático de Templates de Vídeo.
---

# Skill: Pipeline Reddit -> Roteiro -> Vídeo (`reddit-to-video-pipeline`)

Esta skill conecta as duas fontes de dados Reddit do projeto (`RedditService` em tempo real e `RedditUltimateContentExtractor` em lote) ao gerador de roteiros com `@google/genai` e ao sistema de Templates do Studio.

## 1. Fontes de Entrada Suportadas

O backend pode receber conteúdo do Reddit por dois caminhos que devem convergir para uma interface interna normalizada (`NormalizedRedditStory`):

1. **Busca Sob Demanda (`POST /reddit/fetch`)**:
   - Implementada em `backend/src/services/reddit.service.ts` e consumida em `frontend/src/pages/RedditManager.tsx`.
   - Ideal para o criador colar um link específico de post/subreddit na UI e clicar em *"Gerar Roteiro / Usar em Template"*.
   - *Nota*: Se a URL for de um post específico, extraia também o `selftext` (corpo da história) e os principais comentários (limitando quantidade e tamanho para manter RAM baixa).
2. **Ingestão de Lotes Curados (`RedditUltimateContentExtractor`)**:
   - Segue o JSON gerado pelo extrator Python (`subreddit`, `filtro_aplicado`, `posts_relevantes[]` com `reddit_id`, `titulo`, `upvotes`, `comentarios`, `texto_apoio`, `link`).
   - Consulte `RedditUltimateContentExtractor/mapeamento_de_subreddits_para_roteiros.md` para mapear cada `subreddit` ao seu arquétipo narrativo.

## 2. Matriz de Arquétipos Narrativos para o Prompt Gemini

Ao chamar `@google/genai` no backend para transformar um post em roteiro de vídeo, injete a diretriz correspondente à categoria da comunidade:

| Arquétipo / Subreddits | Regra do Gancho (0–5s) | Estrutura do Corpo | Fechamento / Engajamento |
| :--- | :--- | :--- | :--- |
| **Vingança & Obediência Maliciosa** (`ProRevenge`, `NuclearRevenge`, `MaliciousCompliance`) | Citar a ordem abusiva ou injustiça exata logo na primeira frase. | Mostrar a paciência e cada etapa da armadilha sem entregar o final cedo. | Revelar o prejuízo/consequência e perguntar se o autor exagerou. |
| **Ética Duvidosa** (`UnethicalLifeProTips`) | Apresentar o problema aparentemente impossível do OP. | Listar em ritmo rápido as 3 soluções mais frias e engenhosas sugeridas. | Perguntar nos comentários qual delas funcionaria na vida real. |
| **Vilão Inconsciente & Confissões** (`AmITheDevil`, `confession`, `TrueOffMyChest`) | Começar pela consequência chocante atual ou pela frase mais sem noção do autor em 1ª pessoa. | Narrar mantendo o ponto de vista original para gerar dissonância/indignação. | Pergunta polarizadora provocando debate moral nos comentários. |
| **Sagas com Atualização** (`BestofRedditorUpdates`) | Mostrar o pequeno detalhe inocente que iniciou o caos. | Dividir claramente em Atos (`Post Original` -> `Atualização 1` -> `Reviravolta`). | Síntese do desfecho definitivo (ideal para vídeos longos ou Parte 1/Parte 2). |
| **Suspense Real & Falhas na Matrix** (`LetsNotMeet`, `Scams`, `Glitch_in_the_Matrix`) | Destacar a anomalia sutil em uma situação cotidiana normal. | Escalar a sensação de desconforto/perigo gradualmente. | Terminar com pergunta aberta que incentiva o espectador a rever o vídeo. |

## 3. Formato Estruturado de Saída (`@google/genai`)

Nunca gere apenas um bloco de texto corrido difícil de encaixar na UI. Configure `responseMimeType: 'application/json'` com `responseSchema` retornando cenas prontas para popular um `VideoTemplateConfig`:

```json
{
  "suggestedTitle": "string",
  "archetype": "revenge | ulpt | confession | boru | mystery",
  "aspectRatio": "9:16",
  "estimatedTotalDurationSec": 58,
  "redditCardOverlay": {
    "subreddit": "r/MaliciousCompliance",
    "authorAlias": "u/AnonCreator",
    "hookHeadline": "string"
  },
  "scenes": [
    {
      "order": 1,
      "role": "hook",
      "durationSec": 5,
      "narrationText": "string",
      "onScreenCaption": "string",
      "visualDirection": "string"
    }
  ]
}
```

## 4. Fluxo na UI do Frontend (`frontend-studio`)
- Na lista de posts do `RedditManager` (ou banco de histórias importadas), ofereça ação direta **"Enviar para Studio / Gerar Roteiro"** escolhendo um Template (`9:16` Short ou `16:9` Completo).
- Permita que o criador **edite o texto de cada cena** no frontend antes de gravar sua própria voz/câmera (`MediaRecorder`) ou disparar TTS/geração de vídeo.
