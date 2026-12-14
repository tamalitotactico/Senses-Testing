export function reminderConfig(source: NodeJS.ProcessEnv = process.env) {
  const number = (name: string, fallback: number, max: number) => {
    const value = Number(source[name] ?? fallback);
    if (!Number.isInteger(value) || value < 1 || value > max) throw new Error(`Invalid ${name}`);
    return value;
  };
  // Los recordatorios por SMS se retiraron. Los valores antiguos se aceptan para no
  // tumbar despliegues con variables viejas: "smsgate_meta" pasa a WhatsApp y
  // "smsgate" (solo SMS) deja los recordatorios apagados.
  const rawProvider = source.APPOINTMENT_REMINDERS_PROVIDER ?? "simulation";
  if (!["simulation", "meta", "smsgate", "smsgate_meta"].includes(rawProvider)) throw new Error("Invalid APPOINTMENT_REMINDERS_PROVIDER");
  const legacySmsOnly = rawProvider === "smsgate";
  const provider = rawProvider === "smsgate_meta" ? "meta" : rawProvider;
  if (rawProvider.startsWith("smsgate")) {
    console.warn(`[Appointment reminders] APPOINTMENT_REMINDERS_PROVIDER=${rawProvider} está obsoleto: el SMS fue retirado.`);
  }
  if (source.APPOINTMENT_REMINDERS_ENABLED && !["true", "false"].includes(source.APPOINTMENT_REMINDERS_ENABLED)) {
    throw new Error("Invalid APPOINTMENT_REMINDERS_ENABLED");
  }
  return {
    enabled: source.APPOINTMENT_REMINDERS_ENABLED === "true" && !legacySmsOnly, provider,
    batchSize: number("APPOINTMENT_REMINDERS_BATCH_SIZE", 25, 100),
    maxAttempts: number("APPOINTMENT_REMINDERS_MAX_ATTEMPTS", 3, 10),
    toleranceMs: number("APPOINTMENT_REMINDERS_TOLERANCE_MINUTES", 15, 30) * 60_000,
    leaseMs: 120_000,
    consentCode: "WHATSAPP_APPOINTMENT_REMINDERS",
  };
}
export type ReminderConfig = ReturnType<typeof reminderConfig>;
