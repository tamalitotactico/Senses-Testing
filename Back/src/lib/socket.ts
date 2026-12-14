import { Server, Socket } from "socket.io";
import { Server as HttpServer } from "http";
import { verifyToken } from "../auth/utils/jwt";
import prisma from "./prisma";
import { env } from "../common/config/env";

let io: Server;

export const initSocket = (httpServer: HttpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: env.corsOrigins,
      methods: ["GET", "POST", "PUT", "DELETE"],
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  // Middleware de Autenticación
  io.use(async (socket: Socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.split(" ")[1];

      if (!token) {
        return next(new Error("Authentication error: No token provided"));
      }

      const decoded = verifyToken(token, "access") as any;
      const userId = decoded?.userId || decoded?.id;

      if (!userId) {
        return next(new Error("Authentication error: Invalid token payload"));
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          isActive: true,
          isEmailVerified: true,
          roles: { select: { roleId: true } },
        },
      });

      if (
        !user ||
        !user.isActive ||
        !user.isEmailVerified ||
        (decoded.roleId && !user.roles.some(({ roleId }) => roleId === decoded.roleId))
      ) {
        return next(new Error("Authentication error: User is not authorized"));
      }

      (socket as any).userId = userId;
      next();
    } catch (err: any) {
      next(new Error(`Authentication error: ${err?.message || "Invalid token"}`));
    }
  });

  io.on("connection", (socket: Socket) => {
    const userId = (socket as any).userId;
    const userRoom = `user_room_${userId}`;

    // Unir al usuario a su sala privada
    socket.join(userRoom);
    console.log(`[Socket] Usuario ${userId} conectado (id: ${socket.id}) a ${userRoom}`);

    socket.on("disconnect", (reason) => {
      console.log(`[Socket] Usuario ${userId} desconectado (id: ${socket.id}, motivo: ${reason})`);
    });

    socket.on("error", (err) => {
      console.warn(`[Socket] Advertencia en socket ${socket.id}:`, err?.message || err);
    });
  });

  return io;
};

export const getIo = () => {
  if (!io) {
    throw new Error("Socket.io not initialized!");
  }
  return io;
};
