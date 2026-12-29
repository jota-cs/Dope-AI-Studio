---
trigger: glob
globs: "**/backend/**"
description: "Arquitetura em camadas Express/Prisma (SQLite local)/Zod, motor HyperFrames+FFmpeg unificado e SDK @google/genai."
---

# Regras do Módulo Backend (`backend/`)

## 1. Arquitetura em Camadas
1. **`src/routes/*.routes.ts`**: definição de rotas Express e registro em `src/app.ts` (`studio.routes.ts`, `media.routes.ts`, `reddit.routes.ts`, `chat.routes.ts`, `user.routes.ts`).
2. **`src/controllers/*.controller.ts`**: validação de `req.body`, `req.params` e `req.query` com **Zod**, chamada ao `Service` correspondente e formatação do status HTTP. Nunca importe `@prisma/client` diretamente em Controllers.
3. **`src/services/*.service.ts`**: regras de negócio, `@google/genai`, Openverse, Earshot opcional, biblioteca local de mídia (`media/sfx/`, `media/backgrounds/`) e renderização unificada HyperFrames + FFmpeg (`renders/studio/`).
4. **`src/repositories/*.repository.ts`**: isolamento de todas as queries Prisma (`@prisma/client`).

## 2. Banco de Dados Local (SQLite) e Usuário Local Automático
- `prisma/schema.prisma` usa `provider = "sqlite"` com `DATABASE_URL="file:./dope.db"`.
- Campos JSON (como `VideoProject.scriptData`) são persistidos como `String` serializada no SQLite e hidratados no repository.
- Após alterar o schema, execute `npx prisma db push` e `npx prisma generate`.
- `ensureAuthenticated` funciona em modo local automático: usa o token JWT se válido e o usuário existir, ou cai automaticamente para o usuário padrão `local@dope.studio` criado por `local-user.service.ts`.

## 3. Mídia Local, Segurança e Render Unificado
- Caminhos centralizados em `src/config/local-paths.ts` (`MEDIA_ROOT`, `SFX_*_DIR`, `BACKGROUNDS_DIR`, `STUDIO_RENDERS_DIR`).
- Valide sempre que qualquer arquivo servido/gravado/auditado permanece dentro da pasta raiz permitida (`resolved.startsWith(root + path.sep)`).
- `@hyperframes/producer` é ESM-only dentro de um projeto CommonJS: carregue-o via dynamic `import()` real (`new Function`) em `hyperframes-render.service.ts`.

## 4. Integração com IA (`@google/genai`)
- Utilize exclusivamente `@google/genai` lendo `process.env.GEMINI_API_KEY`.
- Para roteiros (`studio-script.service.ts`), inclua `sfxCues` opcionais no schema JSON para nunca quebrar rascunhos antigos salvos sem SFX.
