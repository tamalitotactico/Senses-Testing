import { sql } from "./db"

/**
 * Borrado de datos de prueba sin dejar huérfanos.
 *
 * `purgar("Patient", ids)` busca en el catálogo de PostgreSQL TODAS las tablas que referencian a
 * "Patient" por clave foránea, borra primero sus filas (recursivamente) y al final las filas pedidas.
 * Solo toca filas que dependen de los ids indicados: nunca borra datos sembrados por su cuenta.
 */
type Ref = { child: string; column: string; childHasId: boolean }
const refsCache = new Map<string, Ref[]>()

async function referencias(table: string): Promise<Ref[]> {
  const cached = refsCache.get(table)
  if (cached) return cached
  const rows = await sql<{ child: string; column: string; has_id: boolean }>(
    `SELECT c.conrelid::regclass::text AS child, a.attname AS column,
            EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = trim(both '"' from c.conrelid::regclass::text) AND column_name = 'id') AS has_id
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.confrelid = $1::regclass`,
    [`"${table}"`]
  )
  const refs = rows.map((r) => ({ child: r.child.replace(/^"|"$/g, ""), column: r.column, childHasId: r.has_id }))
  refsCache.set(table, refs)
  return refs
}

export async function purgar(table: string, ids: string[], depth = 0): Promise<void> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return
  if (depth > 12) throw new Error(`purgar: demasiada profundidad en ${table}`)
  for (const ref of await referencias(table)) {
    if (ref.child === table) continue
    if (ref.childHasId) {
      const rows = await sql<{ id: string }>(`SELECT id FROM "${ref.child}" WHERE "${ref.column}" = ANY($1::text[])`, [unique])
      await purgar(ref.child, rows.map((r) => r.id), depth + 1)
    } else {
      await sql(`DELETE FROM "${ref.child}" WHERE "${ref.column}" = ANY($1::text[])`, [unique])
    }
  }
  // Autorreferencias (p. ej. cambios que apuntan a otro registro de la misma tabla).
  for (const ref of await referencias(table)) {
    if (ref.child === table) await sql(`UPDATE "${table}" SET "${ref.column}" = NULL WHERE "${ref.column}" = ANY($1::text[])`, [unique]).catch(() => undefined)
  }
  await sql(`DELETE FROM "${table}" WHERE id = ANY($1::text[])`, [unique])
}

/** Pacientes: además de sus dependientes, borra su historia clínica (el paciente la referencia a ella). */
export async function purgarPacientes(ids: string[]) {
  if (!ids.length) return
  const histories = await sql<{ id: string }>(`SELECT "clinicalHistoryId" AS id FROM "Patient" WHERE id = ANY($1::text[])`, [ids])
  await purgar("Patient", ids)
  await purgar("ClinicalHistory", histories.map((h) => h.id))
}
