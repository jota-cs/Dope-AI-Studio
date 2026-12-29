import { Request, Response, NextFunction } from 'express';
import { verify } from 'jsonwebtoken';
import { ensureLocalDefaultUser, findUserByIdSafe } from '../services/local-user.service';

interface ITokenPayload {
  sub: string;
}

function attachUserId(req: Request, userId: string): void {
  if (!req.body || typeof req.body !== 'object') {
    req.body = {};
  }
  req.body.userId = userId;
  (req as Request & { userId?: string }).userId = userId;
}

export async function ensureAuthenticated(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (authHeader) {
    const [, token] = authHeader.split(' ');
    if (token) {
      try {
        const secret = process.env.JWT_SECRET || 'local-dev-secret';
        const decoded = verify(token, secret) as ITokenPayload;
        if (decoded?.sub) {
          const existing = await findUserByIdSafe(decoded.sub);
          if (existing) {
            attachUserId(req, existing.id);
            next();
            return;
          }
        }
      } catch {
        // Modo 100% localhost: fallback para usuário local padrão.
      }
    }
  }

  try {
    const localUser = await ensureLocalDefaultUser();
    attachUserId(req, localUser.id);
    next();
  } catch (error) {
    next(error);
  }
}
