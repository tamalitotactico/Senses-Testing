import { OAuth2Client, TokenPayload } from "google-auth-library";
import { Prisma } from "@prisma/client";
import { env } from "../../common/config";
import { AppError } from "../../common/utils";
import prisma from "../../lib/prisma";
import { createLoginSession } from "./loginSession";

const client = new OAuth2Client();
const include = { roles: { select: { role: { select: { id: true, name: true } } } } } as const;

export const requireGoogleConfiguration = () => {
  if (!env.GOOGLE_AUTH_CLIENT_ID) {
    throw new AppError("El inicio de sesión con Google no está configurado", 503);
  }
  return env.GOOGLE_AUTH_CLIENT_ID;
};

export const googleLoginService = async (credential: string, expectedNonce: string) => {
  const audience = requireGoogleConfiguration();
  let payload: (TokenPayload & { nonce?: string }) | undefined;
  try {
    const ticket = await client.verifyIdToken({ idToken: credential, audience });
    payload = ticket.getPayload();
  } catch {
    throw new AppError("Credencial de Google inválida o vencida", 401);
  }

  if (!payload?.sub || !expectedNonce || payload.nonce !== expectedNonce ||
      payload.email_verified !== true || !payload.email ||
      !/^[^@\s]+@[^@\s]+$/.test(payload.email)) {
    throw new AppError("Se requiere una cuenta Google verificada y un inicio de sesión válido", 401);
  }

  const emailDomain = payload.email.split("@")[1].toLowerCase();
  const hostedDomain = typeof payload.hd === "string" ? payload.hd.toLowerCase() : undefined;
  // A matching email suffix alone is insufficient for automatic linking.
  // Google must attest the institutional domain in signed hd; the wildcard
  // only covers valid domains ending in .edu.pe, never arbitrary domains.
  const institutionalDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+edu\.pe$/.test(emailDomain);
  const allowedDomains = env.GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS;
  const allowedWorkspace = institutionalDomain && hostedDomain === emailDomain &&
    (allowedDomains.includes("*.edu.pe") || allowedDomains.includes(emailDomain));
  if (emailDomain !== "gmail.com" && !allowedWorkspace) {
    throw new AppError("Se requiere Gmail o una cuenta institucional de Google con dominio .edu.pe autorizado", 401);
  }

  // Once linked, the immutable Google subject is the identity. Email is only
  // used for the first link; do not collapse Gmail dots or plus aliases.
  let user = await prisma.user.findUnique({ where: { googleSub: payload.sub }, include });
  if (!user) {
    const matches = await prisma.user.findMany({
      where: { email: { equals: payload.email, mode: "insensitive" } }, include, take: 2,
    });
    if (matches.length !== 1) {
      throw new AppError("Esta cuenta Google no tiene un usuario habilitado en Senses", 403);
    }
    user = matches[0];
    if (user.googleSub && user.googleSub !== payload.sub) {
      throw new AppError("El usuario ya está vinculado a otra cuenta de Google", 409);
    }
  }

  if (!user.isActive || !user.isEmailVerified) {
    throw new AppError("La cuenta no está activa o verificada", 403);
  }

  if (!user.googleSub) {
    try {
      // Compare-and-set prevents concurrent requests from replacing a link.
      const linked = await prisma.user.updateMany({
        where: { id: user.id, googleSub: null, isActive: true, isEmailVerified: true, email: user.email },
        data: { googleSub: payload.sub },
      });
      if (!linked.count) {
        const current = await prisma.user.findUnique({ where: { id: user.id } });
        if (!current?.isActive || !current.isEmailVerified || current.googleSub !== payload.sub) {
          throw new AppError("No se pudo vincular la cuenta de Google", 409);
        }
      }
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError("La cuenta de Google ya está vinculada a otro usuario", 409);
      }
      throw error;
    }
  }

  // The existing role selection flow starts with tokens without a selected role.
  return createLoginSession(user);
};
