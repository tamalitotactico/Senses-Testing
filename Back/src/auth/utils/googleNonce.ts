import { randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import { AppError } from "../../common/utils";

const secret = () => {
  if (!process.env.JWT_SECRET_KEY) throw new AppError("Autenticación no configurada", 503);
  return process.env.JWT_SECRET_KEY;
};

export const createGoogleNonce = () => {
  const nonce = randomBytes(32).toString("hex");
  const cookie = jwt.sign({ purpose: "google-login", nonce }, secret(), { algorithm: "HS256", expiresIn: "10m" });
  return { nonce, cookie };
};

export const readGoogleNonce = (cookie: unknown): string => {
  const key = secret();
  try {
    if (typeof cookie !== "string") throw new Error();
    const payload = jwt.verify(cookie, key, { algorithms: ["HS256"] });
    if (typeof payload === "string" || payload.purpose !== "google-login" || typeof payload.nonce !== "string") throw new Error();
    return payload.nonce;
  } catch {
    throw new AppError("Reinicia el inicio de sesión con Google", 401);
  }
};
