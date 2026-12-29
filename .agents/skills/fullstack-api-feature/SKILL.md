---
name: fullstack-api-feature
description: >-
  Use esta skill sempre que criar ou alterar uma funcionalidade full-stack no Dope AI Video Studio local
  que envolva banco de dados Prisma (SQLite), endpoint Express validado com Zod e consumo no frontend React/Tailwind.
---

# Skill: Criação de Feature Full-Stack Sincronizada (`fullstack-api-feature`)

## Passo 1: Contrato de Dados
1. Modelo em `backend/prisma/schema.prisma` (`provider = "sqlite"`, campos JSON como `String`).
2. Rota REST em `backend/src/routes/`, schema Zod de entrada e interface TypeScript de saída.

## Passo 2: Backend (`backend/`)
1. Se alterar o schema Prisma: `Set-Location backend; npx prisma db push; npx prisma generate`.
2. Repository -> Service -> Controller (Zod, `400` para `z.ZodError`) -> Route registrada em `backend/src/app.ts`.
3. `ensureAuthenticated` resolve automaticamente para o usuário local padrão (`local@dope.studio`) quando sem JWT.

## Passo 3: Frontend (`frontend/`)
1. Sincronize tipos em `frontend/src/types/studio.types.ts` e métodos em `frontend/src/services/api.ts` (`get`, `post`, `postForm`, `delete`, `postBlob`).
2. Construa UI com Tailwind CSS v4 (sem `style={{ ... }}` estático).

## Passo 4: Verificação
1. `Set-Location backend; npm run build`
2. `Set-Location frontend; npm run build`
