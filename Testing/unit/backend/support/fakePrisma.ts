/**
 * Doble EN MEMORIA de un modelo de Prisma que interpreta las consultas en vez de
 * solo registrar llamadas. Permite probar COMPORTAMIENTO ("buscar HC-3 devuelve la
 * historia 3") sin acoplar la prueba a cómo se escribió el `where`.
 *
 * Soporta: where (campos, relaciones anidadas, AND/OR/NOT, equals, contains, startsWith,
 * endsWith, in, notIn, lt/lte/gt/gte, not, mode "insensitive"), orderBy (objeto o arreglo,
 * incluso por relación), skip, take y count. Valida skip/take como lo hace Prisma.
 *
 * Sin `orderBy` devuelve el ORDEN FÍSICO (`physicalOrder`), no el de inserción: PostgreSQL
 * no garantiza orden sin ORDER BY y, por MVCC, una fila actualizada pasa al final del heap.
 */
type Row = Record<string, unknown>
type Where = Record<string, unknown>

const OPERATORS = new Set(["equals", "contains", "startsWith", "endsWith", "in", "notIn", "lt", "lte", "gt", "gte", "not", "mode"])

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)

const compareScalar = (value: unknown, cond: Record<string, unknown>): boolean => {
  const insensitive = cond.mode === "insensitive"
  const norm = (v: unknown) => (insensitive && typeof v === "string" ? v.toLowerCase() : v)
  const v = norm(value)
  for (const [op, raw] of Object.entries(cond)) {
    if (op === "mode") continue
    const arg = norm(raw)
    switch (op) {
      case "equals":
        if (v !== arg) return false
        break
      case "contains":
        if (typeof v !== "string" || !v.includes(String(arg))) return false
        break
      case "startsWith":
        if (typeof v !== "string" || !v.startsWith(String(arg))) return false
        break
      case "endsWith":
        if (typeof v !== "string" || !v.endsWith(String(arg))) return false
        break
      case "in":
        if (!(raw as unknown[]).map(norm).includes(v)) return false
        break
      case "notIn":
        if ((raw as unknown[]).map(norm).includes(v)) return false
        break
      case "lt":
        if (!((v as number) < (arg as number))) return false
        break
      case "lte":
        if (!((v as number) <= (arg as number))) return false
        break
      case "gt":
        if (!((v as number) > (arg as number))) return false
        break
      case "gte":
        if (!((v as number) >= (arg as number))) return false
        break
      case "not":
        if (isPlainObject(raw) ? compareScalar(value, raw) : v === arg) return false
        break
    }
  }
  return true
}

export const matches = (row: Row | null | undefined, where?: Where): boolean => {
  if (!where) return true
  if (!row) return false
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true
    if (key === "AND") return (Array.isArray(cond) ? cond : [cond]).every((w) => matches(row, w as Where))
    if (key === "OR") return (cond as Where[]).some((w) => matches(row, w))
    if (key === "NOT") return !(Array.isArray(cond) ? cond : [cond]).some((w) => matches(row, w as Where))
    const value = row[key]
    if (isPlainObject(cond)) {
      const keys = Object.keys(cond)
      if (keys.length > 0 && keys.every((k) => OPERATORS.has(k))) return compareScalar(value, cond)
      if ("is" in cond) return cond.is === null ? value == null : matches(value as Row, cond.is as Where)
      if ("isNot" in cond) return cond.isNot === null ? value != null : !matches(value as Row, cond.isNot as Where)
      return matches(value as Row, cond) // relación 1-1 / N-1
    }
    return value === cond
  })
}

const getPath = (row: Row, orderBy: Record<string, unknown>): [unknown, "asc" | "desc"] => {
  const [key, dir] = Object.entries(orderBy)[0]
  if (isPlainObject(dir)) return getPath((row[key] as Row) ?? {}, dir)
  return [row[key], dir as "asc" | "desc"]
}

const sortRows = (rows: Row[], orderBy: unknown) => {
  const clauses = (Array.isArray(orderBy) ? orderBy : [orderBy]).filter(isPlainObject)
  return [...rows].sort((a, b) => {
    for (const clause of clauses) {
      const [va, dir] = getPath(a, clause)
      const [vb] = getPath(b, clause)
      if (va === vb) continue
      const cmp = (va as number | string | Date) < (vb as number | string | Date) ? -1 : 1
      return dir === "desc" ? -cmp : cmp
    }
    return 0
  })
}

const validatePaging = (args: { skip?: unknown; take?: unknown }) => {
  for (const key of ["skip", "take"] as const) {
    const value = args[key]
    if (value === undefined) continue
    if (typeof value !== "number" || !Number.isInteger(value) || (key === "skip" && value < 0)) {
      const error = new Error(`Invalid \`prisma.findMany()\` invocation: argument \`${key}\` must be an integer, received ${String(value)}`)
      error.name = "PrismaClientValidationError"
      throw error
    }
  }
}

export interface FakeModel<T extends Row> {
  rows: T[]
  /** Orden en que PostgreSQL devolvería las filas sin ORDER BY. */
  physicalOrder: T[]
  findMany: (args?: { where?: Where; orderBy?: unknown; skip?: number; take?: number }) => Promise<T[]>
  count: (args?: { where?: Where }) => Promise<number>
  findUnique: (args: { where: Where }) => Promise<T | null>
}

export function fakeModel<T extends Row>(rows: T[], physicalOrder: T[] = rows): FakeModel<T> {
  return {
    rows,
    physicalOrder,
    async findMany(args = {}) {
      validatePaging(args)
      const source = args.orderBy ? sortRows(rows, args.orderBy) : physicalOrder
      const filtered = source.filter((row) => matches(row, args.where))
      const start = args.skip ?? 0
      return (args.take === undefined ? filtered.slice(start) : filtered.slice(start, start + args.take)) as T[]
    },
    async count(args = {}) {
      return rows.filter((row) => matches(row, args.where)).length
    },
    async findUnique(args) {
      return (rows.find((row) => matches(row, args.where)) as T) ?? null
    },
  }
}

/** Historias clínicas HC-1..HC-n con pacientes; sin ORDER BY la HC-1 "fue actualizada" y sale al final. */
export function clinicalHistoryRows(n: number, overrides: Record<number, Partial<Row>> = {}) {
  const rows = Array.from({ length: n }, (_, i) => {
    const displayInt = i + 1
    const dni = String(10000000 + displayInt * 1111).slice(0, 8)
    return {
      id: `hc-${displayInt}`,
      displayInt,
      createdAt: new Date(Date.UTC(2026, 0, displayInt)),
      patient: {
        id: `p-${displayInt}`,
        dni,
        firstName: `Nombre${displayInt}`,
        lastName: `Apellido${displayInt}`,
        psychologist: displayInt % 2 ? { firstName: "Ana", lastName: "Psico" } : null,
      },
      ...overrides[displayInt],
    } as Row
  })
  const physicalOrder = [...rows.slice(1), rows[0]]
  return { rows, physicalOrder }
}
