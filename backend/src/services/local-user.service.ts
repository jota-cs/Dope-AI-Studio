import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export interface LocalDefaultUser {
  id: string;
  email: string;
  name: string;
}

const LOCAL_USER_EMAIL = 'local@dope.studio';
const LOCAL_USER_NAME = 'Criador Local';

let cachedLocalUser: LocalDefaultUser | null = null;

export async function ensureLocalDefaultUser(): Promise<LocalDefaultUser> {
  if (cachedLocalUser) {
    const stillExists = await prisma.user.findUnique({
      where: { id: cachedLocalUser.id },
      select: { id: true, email: true, name: true },
    });
    if (stillExists) {
      cachedLocalUser = stillExists;
      return stillExists;
    }
    cachedLocalUser = null;
  }

  const user = await prisma.user.upsert({
    where: { email: LOCAL_USER_EMAIL },
    update: {},
    create: {
      email: LOCAL_USER_EMAIL,
      name: LOCAL_USER_NAME,
      password: 'local-mode',
    },
    select: {
      id: true,
      email: true,
      name: true,
    },
  });

  cachedLocalUser = user;
  return user;
}

export async function findUserByIdSafe(id: string): Promise<LocalDefaultUser | null> {
  try {
    return await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, name: true },
    });
  } catch {
    return null;
  }
}
