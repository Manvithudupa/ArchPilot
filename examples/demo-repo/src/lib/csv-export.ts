export function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0] ?? {});
  const lines = rows.map((row) => headers.map((header) => String(row[header] ?? "")).join(","));
  return [headers.join(","), ...lines].join("\n");
}
