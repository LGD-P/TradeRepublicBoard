/**
 * Minimal RFC-4180 CSV parser (dependency-free).
 *
 * Handles quoted fields with embedded commas/quotes/newlines, `""` escapes,
 * CRLF or LF line endings, and a leading UTF-8 BOM. Returns one object per data
 * row, keyed by the header. Mirrors Python's csv.DictReader for our inputs.
 */
export type Row = Record<string, string>;

function parseRecords(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip BOM
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  let sawField = false; // did the current row have any content?

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
      sawField = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
      sawField = true;
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      sawField = false;
    } else if (c === "\r") {
      // ignore; CRLF handled by the \n branch
    } else {
      field += c;
      sawField = true;
    }
  }
  if (sawField || field.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Columns the tool relies on; same list as `REQUIRED_COLUMNS` in tr_board.py. */
const REQUIRED_COLUMNS = ["date", "category", "type", "asset_class", "name", "symbol",
  "shares", "price", "amount", "fee"];

/** Which required columns an untrusted file lacks (all of them if it is not a CSV). */
export function missingColumns(text: string): string[] {
  const header = parseRecords(text.split("\n", 1)[0])[0] ?? [];
  return REQUIRED_COLUMNS.filter((c) => !header.includes(c));
}

export function parseCsv(text: string): Row[] {
  const rows = parseRecords(text);
  if (rows.length === 0) return [];
  const header = rows[0];
  return rows.slice(1).map((r) => {
    const o: Row = {};
    header.forEach((h, j) => {
      o[h] = r[j] ?? "";
    });
    return o;
  });
}
