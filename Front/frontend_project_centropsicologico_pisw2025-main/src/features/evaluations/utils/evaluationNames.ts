export const normalizeEvaluationName = (name: string) =>
  name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es");

export function duplicateTestIndex(tests: { name: string }[]): number {
  const names = new Set<string>();
  return tests.findIndex(({ name }) => {
    const normalized = normalizeEvaluationName(name);
    if (names.has(normalized)) return true;
    names.add(normalized);
    return false;
  });
}
