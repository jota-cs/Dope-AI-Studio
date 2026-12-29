---
trigger: glob
globs: "**/RedditUltimateContentExtractor/**"
description: "Regras de extração SeleniumBase, contrato JSON de lotes Reddit, anti-rate-limit e segurança."
---

# Regras do Extrator Reddit (`RedditUltimateContentExtractor/`)

## 1. Contrato de Dados do Lote JSON
Mantenha total compatibilidade com o formato padronizado de saída consumido pelo ecossistema Dope AI Studio:
```json
{
  "subreddit": "string",
  "filtro_aplicado": "string",
  "data_extracao": "ISO-8601 UTC string",
  "total_extraido": 0,
  "posts_relevantes": [
    {
      "reddit_id": "string",
      "titulo": "string",
      "upvotes": 0,
      "comentarios": 0,
      "texto_apoio": "string",
      "link": "https://www.reddit.com/...",
      "url_externa": "string"
    }
  ]
}
```
Se novos campos forem adicionados no futuro (ex.: `top_comentarios` para enriquecer roteiros de comunidades como `r/UnethicalLifeProTips` ou `r/AmITheDevil`), adicione-os de forma retrocompatível (opcional/com valor default `[]`) e sincronize o schema Zod no `backend/`.

## 2. Resiliência Anti-Bot, Cooldown e Memória Local
- **Isolamento por Subreddit**: Todo loop sobre `SUBREDDITS_ALVO` deve manter `try/except` interno por comunidade para que um bloqueio ou mudança de DOM em um subreddit não aborte o lote inteiro.
- **Rate-Limit**: Respeite pausas de cooldown (`time.sleep(5)` ou superior com jitter) entre comunidades consecutivas.
- **Encerramento Limpo**: Sempre feche o navegador (`driver.quit()`) em bloco `finally` para não deixar processos Chromium órfãos consumindo RAM.

## 3. Segurança de Credenciais
- **Proibido Hardcodar Senhas/Tokens**: Nunca escreva usuários, senhas do Reddit ou chaves de API da Render em texto puro em novos arquivos ou edições Python. Carregue sempre via `os.getenv(...)` / `.env` (ex.: `REDDIT_USER`, `REDDIT_PASS`, `DOPE_API_URL`, `DOPE_API_KEY`) garantindo que `.env` esteja no `.gitignore`.

## 4. Alinhamento com Curadoria Narrativa
- Toda adição ou ajuste de filtros (`sort`, `time_filter`, `min_upvotes`, `metodo`) em `SUBREDDITS_ALVO` deve respeitar a matriz estratégica documentada em `mapeamento_de_subreddits_para_roteiros.md` (`top` para narrativas épicas fechadas como `BORU`/`ProRevenge`, `controversial` para dilemas morais como `ULPT`/`AmITheDevil`, `hot`/`rising` para tendências rápidas).
