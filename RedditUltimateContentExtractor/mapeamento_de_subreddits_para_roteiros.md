# 🎬 Mapeamento de Subreddits: Curadoria de Histórias e Roteiros

Este documento reúne uma curadoria estratégica de comunidades do Reddit voltadas para a criação de vídeos de narração e *storytelling* (YouTube, TikTok, Reels). O foco está em nichos *underground*, dilemas morais, quebra de expectativa e conflitos humanos de alta retenção, servindo como base de configuração para o **RedditUltimateContentExtractor** e fomento de contexto para o **Dope AI Studio**.

---

## 1. Ética Duvidosa, Manipulação e Vingança Fria
*Gênero focado no sentimento de justiça poética, engenharia social e choque ao ver pessoas agindo sem remorso.*

* **`r/UnethicalLifeProTips` (ULPT)**
  * **O que tem lá:** Dicas práticas e pedidos de ajuda para resolver problemas cotidianos usando métodos moralmente questionáveis, manipulação e brechas em regras (sem cruzar a linha do crime grave).
  * **Visão de Roteiro (O que chama atenção):** Os comentários valem mais que o post. Crie roteiros no formato *"O problema impossível de um usuário e as 3 soluções mais frias que a internet deu para ele"*. O público fica preso querendo saber se o plano realmente funciona.

* **`r/NuclearRevenge` e `r/ProRevenge`**
  * **O que tem lá:** Relatos longos e detalhados de pessoas que dedicaram meses ou anos para destruir a vida profissional, financeira ou social de alguém que as prejudicou.
  * **Visão de Roteiro (O que chama atenção):** A construção da paciência. Destaque o momento exato em que o protagonista percebe a traição e o passo a passo meticuloso da armadilha. Quanto mais desproporcional a vingança, maior o engajamento nos comentários debatendo se o autor passou dos limites.

* **`r/MaliciousCompliance`**
  * **O que tem lá:** Histórias onde o protagonista obedece rigorosamente a uma ordem estúpida de um chefe, cliente ou parente, sabendo que isso vai causar um prejuízo enorme.
  * **Visão de Roteiro (O que chama atenção):** O prazer de ver a arrogância sendo punida pela própria regra. O gancho inicial deve apresentar a frase exata da ordem abusiva logo nos primeiros 5 segundos.

---

## 2. Confissões Sombrias, Culpa e Vilões Inconscientes
*Gênero ancorado no fascínio mórbido por segredos que destruiriam a vida real de alguém se fossem descobertos.*

* **`r/AmITheDevil`**
  * **O que tem lá:** Uma comunidade de curadoria que reúne posts de todo o Reddit onde o autor original (OP) é claramente uma pessoa horrível, egoísta ou abusiva, mas escreve a história achando que tem razão.
  * **Visão de Roteiro (O que chama atenção):** A dissonância cognitiva. Narre em primeira pessoa mantendo o tom de superioridade do autor original; a audiência fica revoltada tentando entender como alguém pode ser tão sem noção, o que explode a taxa de comentários.

* **`r/confession` e `r/TrueOffMyChest`**
  * **O que tem lá:** Desabafos anônimos sem filtro sobre crimes não resolvidos, mentiras sustentadas por décadas na família, inveja extrema ou atos de crueldade no passado.
  * **Visão de Roteiro (O que chama atenção):** O peso do segredo. Filtre pelos posts mais votados da semana/mês (`top`) que envolvem vida dupla ou segredos familiares. O gancho ideal é revelar a consequência atual antes de voltar no tempo para explicar o que aconteceu.

---

## 3. Relações Tóxicas, Traições e Tabus
*Histórias de relacionamento geram empatia instantânea e dividem opiniões, ideais para vídeos com múltiplos cortes ou continuações ("Parte 2").*

* **`r/Adultery`**
  * **O que tem lá:** Diferente dos subs de desabafo, aqui pessoas que traem seus parceiros trocam dicas de como esconder rastros, gerenciam amantes e discutem a adrenalina de enganar o cônjuge sem culpa.
  * **Visão de Roteiro (O que chama atenção):** A frieza estratégica. Mostrar a perspectiva de quem está enganando (e as táticas que usam para não serem pegos) gera um choque absurdo e prende a audiência pelo fator "alerta" e indignação moral.

* **`r/BestofRedditorUpdates` (BORU)**
  * **O que tem lá:** Compilados cronológicos de histórias que começaram pequenas (uma suspeita boba, um bilhete estranho) e escalaram para divórcios caóticos, prisões ou reviravoltas familiares.
  * **Visão de Roteiro (O que chama atenção):** Estrutura narrativa pronta (Início, Meio, Atualização e Desfecho). É o melhor lugar para extrair roteiros longos (8 a 15 minutos no YouTube) porque a história já vem fechada e com os comentários mais relevantes selecionados.

---

## 4. Submundo Real, Encontros Perturbadores e Paranormal Urbano
*Fugindo de clichês, o foco aqui é o medo real causado por outros seres humanos ou situações inexplicáveis.*

* **`r/LetsNotMeet`**
  * **O que tem lá:** Relatos reais (não-ficção) de pessoas que escaparam por pouco de sequestradores, *stalkers*, invasores de domicílio ou situações bizarras na estrada/trabalho.
  * **Visão de Roteiro (O que chama atenção):** O detalhe sutil que salvou a vida do narrador. A tensão cresce quando você descreve um comportamento aparentemente normal que, aos poucos, se revela predatório.

* **`r/Scams` (e subs de engenharia social/bastidores)**
  * **O que tem lá:** Relatos de bastidores de golpes, ex-funcionários revelando falhas de segurança e vítimas detalhando golpes psicológicos complexos.
  * **Visão de Roteiro (O que chama atenção):** A quebra da quarta parede do crime. O público adora entender a psicologia por trás de como alguém é enganado ou como sistemas aparentemente seguros são burlados por dentro.

* **`r/Glitch_in_the_Matrix`**
  * **O que tem lá:** Histórias de pessoas que juram ter vivido falhas na realidade (objetos duplicados, pessoas que desapareceram na frente delas, memórias compartilhadas de eventos que nunca ocorreram).
  * **Visão de Roteiro (O que chama atenção):** O desconforto psicológico. São ótimos para vídeos curtos de suspense, terminando com uma pergunta aberta que obriga o espectador a rever o vídeo para tentar achar uma explicação lógica.

---

## ⚙️ Parâmetros Recomendados para o Extrator (`RedditUltimateContentExtractor`)

Ao configurar a lista `SUBREDDITS_ALVO` no seu script Python, utilize as seguintes estratégias de filtragem na URL `.json`:

| Objetivo do Roteiro | Filtro de Ordenação (`sort`) | Janela de Tempo (`t`) | Por que usar? |
| :--- | :--- | :--- | :--- |
| **Histórias Fechadas e Épicas** | `top` | `month` ou `year` | Garante narrativas longas, bem escritas e altamente validadas pela comunidade (ex: `BORU`, `ProRevenge`). |
| **Debate Moral e Polêmica** | `controversial` | `week` ou `month` | Isola histórias onde metade dos comentários apoia o autor e a outra metade o condena — gera alto engajamento nos comentários do vídeo. |
| **Tendências Rápidas / Shorts** | `hot` ou `rising` | — | Captura desabafos recentes que estão ganhando tração no momento (ex: `TrueOffMyChest`, `ULPT`). |