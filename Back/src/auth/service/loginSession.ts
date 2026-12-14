import { generateAccessToken, generateRefreshToken } from "../utils/jwt";

export const createLoginSession = <T extends { id: string; password: string; googleSub: string | null }>(user: T) => {
  const { password, googleSub, ...publicUser } = user;
  return {
    user: publicUser,
    token: generateAccessToken(user.id),
    refreshToken: generateRefreshToken(user.id),
  };
};
