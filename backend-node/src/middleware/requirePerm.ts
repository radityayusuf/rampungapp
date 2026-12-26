import { NextFunction, Response } from 'express';
import { AuthRequest } from '../types';
import { hasPermission } from '../services/authz';

/** Middleware izin: menolak 403 bila pengguna tidak memiliki kode izin yang diminta. */
export function requirePerm(code: string) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ message: 'Sesi tidak valid.' });
      return;
    }
    if (!hasPermission(req.user, code)) {
      res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin untuk tindakan ini.' });
      return;
    }
    next();
  };
}

export function requireAnyPerm(codes: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ message: 'Sesi tidak valid.' });
      return;
    }
    if (!codes.some((c) => hasPermission(req.user, c))) {
      res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin untuk tindakan ini.' });
      return;
    }
    next();
  };
}
