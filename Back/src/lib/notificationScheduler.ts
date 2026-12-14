import prisma from "../lib/prisma";

/**
 * Inicia un scheduler que cada cierto intervalo busca y elimina las notificaciones 
 * que tienen una antigüedad mayor a 2 meses.
 * Por defecto el intervalo es de 24 horas (24 * 60 * 60 * 1000 ms)
 */
export function startNotificationCleanupScheduler(intervalMs = 24 * 60 * 60 * 1000) {
  // Ejecutar una limpieza inicial al iniciar el servidor
  cleanupOldNotifications();

  // Configurar el intervalo para ejecuciones futuras
  setInterval(cleanupOldNotifications, intervalMs);
}

async function cleanupOldNotifications() {
  try {
    const twoMonthsAgo = new Date();
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);

    const deleted = await prisma.notification.deleteMany({
      where: {
        createdAt: {
          lt: twoMonthsAgo,
        },
      },
    });

    if (deleted.count > 0) {
      console.log(`[Notifications Scheduler] Se eliminaron ${deleted.count} notificaciones con más de 2 meses de antigüedad.`);
    }
  } catch (err) {
    console.error("[Notifications Scheduler] Error eliminando notificaciones antiguas:", err);
  }
}
