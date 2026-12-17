import type { AutoBewerbSendHistoryItem } from "./schema";

/**
 * RFC-4180 CSV cell escaping with spreadsheet formula-injection neutralization
 * (OWASP: prefix cells starting with =, +, -, @, tab, or CR with a single quote
 * so Excel/LibreOffice never execute an untrusted company/position string).
 */
export function escapeCsvCell(value: string | null | undefined): string {
  const raw = String(value ?? "").replace(/\r\n|\r|\n/g, " ").trim();
  const safe = /^[=+\-@\t]/.test(raw) ? `'${raw}` : raw;
  if (/[",;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface SendHistoryCsvLabels {
  company: string;
  position: string;
  recipient: string;
  status: string;
  sentAt: string;
  account: string;
  statusSent: string;
  statusCancelled: string;
}

/**
 * Builds a UTF-8 BOM CSV string for Step 7's Send History so Microsoft Excel
 * (Windows/macOS), Google Sheets, and Apple Numbers display Arabic, German
 * umlauts (ä/ö/ü/ß), and French accents cleanly without mojibake.
 */
export function buildSendHistoryCsv(
  rows: readonly AutoBewerbSendHistoryItem[],
  labels: SendHistoryCsvLabels,
  locale: string,
): string {
  const formatTime = (iso: string | null): string => {
    if (!iso) return "";
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "short",
      timeStyle: "short",
    }).format(parsed);
  };

  const header = [
    labels.company,
    labels.position,
    labels.recipient,
    labels.status,
    labels.sentAt,
    labels.account,
  ]
    .map(escapeCsvCell)
    .join(",");

  const body = rows.map((row) =>
    [
      row.company,
      row.position,
      row.recipient ?? "",
      row.status === "sent" ? labels.statusSent : labels.statusCancelled,
      formatTime(row.sentAt),
      row.accountEmail ?? "",
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  // UTF-8 BOM (\uFEFF) ensures Excel auto-detects UTF-8 encoding.
  return `\uFEFF${[header, ...body].join("\r\n")}\r\n`;
}
