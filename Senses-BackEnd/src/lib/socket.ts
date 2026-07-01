import { Server, Socket } from "socket.io";
import { Server as HttpServer } from "http";
import { verifyToken } from "../auth/utils/jwt";

let io: Server;

export const initSocket = (httpServer: HttpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: ["http://localhost:5173", "https://app.sensespsicologos.com", "https://senses-frontend-five.vercel.app"],
      methods: ["GET", "POST", "PUT", "DELETE"],
      credentials: true,
    },
  });

  // Middleware de Autenticación
  io.use((socket: Socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(" ")[1];
      
      if (!token) {
        return next(new Error("Authentication error: No token provided"));
      }

      const decoded = verifyToken(token, "access") as any;
      const userId = decoded.userId || decoded.id;
      
      if (!userId) {
        return next(new Error("Authentication error: Invalid token payload"));
      }

      // Guardamos el userId en el socket
      (socket as any).userId = userId;
      next();
    } catch (err) {
      next(new Error("Authentication error"));
    }
  });

  io.on("connection", (socket: Socket) => {
    const userId = (socket as any).userId;
    const userRoom = `user_room_${userId}`;
    
    // Unir al usuario a su sala privada
    socket.join(userRoom);
    console.log(`[Socket] Usuario ${userId} conectado y unido a ${userRoom}`);

    socket.on("disconnect", () => {
      console.log(`[Socket] Usuario ${userId} desconectado`);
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
