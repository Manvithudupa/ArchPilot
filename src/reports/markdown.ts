export function inlineCode(value: string): string {
  return `\`${value.replace(/`/g, "'")}\``;
}

export function bullet(value: string): string {
  return `- ${value}`;
}

export function listOrNone(values: string[], emptyText = "None detected."): string[] {
  return values.length > 0 ? values.map((value) => bullet(value)) : [bullet(emptyText)];
}

export function section(title: string, lines: string[]): string[] {
  return [`## ${title}`, "", ...lines, ""];
}

export function table(headers: string[], rows: string[][]): string[] {
  const escape = (value: string): string => value.replace(/\|/g, "\\|");
  return [
    `| ${headers.map(escape).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(escape).join(" | ")} |`),
  ];
}

export function formatDate(iso: string): string {
  return iso.slice(0, 10);
}
