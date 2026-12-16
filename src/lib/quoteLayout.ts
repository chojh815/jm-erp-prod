import type { commercialQuote } from "@/lib/generalQuoteRules";
type Quote = ReturnType<typeof commercialQuote>;
type Column = { title: string; sub?: string; money?: boolean; width: number };
type Section = {
  caption: string;
  columns: Column[];
  rows: { index: number; cells: (string | number)[] }[];
};
const column = (
  title: string,
  width: number,
  money = false,
  sub = "",
): Column => ({ title, width, money, sub });
const first = [
  column("No.", 6),
  column("Style No.", 15),
  column("Image", 14),
  column("Description", 25),
  column("Material", 18),
];
const mold = column("Mold", 12, true);
const count = (n: number) => n.toLocaleString("en-US");
export function headerSpan(columns: Column[], index: number) {
  const current = columns[index];
  if (!current.sub) return 1;
  const same = (c?: Column) => c?.sub && c.title === current.title;
  if (same(columns[index - 1])) return 0;
  let span = 1;
  while (same(columns[index + span])) span++;
  return span;
}
function packGroup(label: string, pcs: number) {
  // An option may already contain its PCS label. Keep quantities such as "4 basic".
  const clean = label
    .replace(/\b(\d+)\s*(?:pcs?|pieces?)(?:\s*\/\s*pkg)?\b/gi, (match, n) =>
      Number(n) === pcs ? "" : match,
    )
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/^[\s:·|–—/-]+|[\s:·|–—/-]+$/g, "")
    .trim();
  return clean.replace(/^initial only$/i, "Initial only") || "Pack";
}
function moldNeeded(note: string) {
  return /(?:^|[\n;,.·:])\s*(?:mou?ld\s*(?::|-)?\s*(?:required|needed|tbd)|requires?\s+(?:a\s+)?mou?ld|금형\s*필요)(?=$|[\s;,.·:!])/i.test(
    note,
  );
}
function lineNotes(lines: Quote["lines"]) {
  const notes = lines.map((l) =>
    Array.from(
      new Set(
        (l.remarks || "")
          .split(/\r?\n/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ),
  );
  const shared =
    notes.length > 1
      ? notes[0].filter((t) => notes.every((row) => row.includes(t)))
      : [];
  return [
    ...shared.map((t) => "All styles: " + t),
    ...notes.flatMap((row, i) =>
      row
        .filter((t) => !shared.includes(t))
        .map((t) => lines[i].style_no + ": " + t),
    ),
  ];
}
export function quoteLayout(d: Quote) {
  const sections: Section[] = [];
  const notes = lineNotes(d.lines);
  const fees: string[] = [];
  const separate: string[] = [];
  const groups = new Map<
    string,
    {
      caption: string;
      options: Map<string, Column>;
      prices: Map<number, Map<string, number>>;
    }
  >();
  const list: Section = {
    caption: d.currency,
    columns: [
      ...first,
      column("Qty", 12),
      column("Unit", 10),
      column("Offer / Unit", 15, true),
      column("Amount", 16, true),
      mold,
    ],
    rows: [],
  };
  const base = (i: number) => {
    const l = d.lines[i];
    return [
      i + 1,
      [l.style_no, l.buyer_item_no].filter(Boolean).join("\n"),
      "",
      [l.description, l.spec].filter(Boolean).join(" – "),
      l.material,
    ];
  };
  const flag = (i: number) => {
    const l = d.lines[i];
    return (
      l.moldUSD ||
      (l.moldRequired ||
      moldNeeded(l.remarks || "") ||
      moldNeeded(d.remarks || "")
        ? "TBD"
        : "—")
    );
  };
  d.lines.forEach((l, i) => {
    if (l.moldUSD) fees.push(l.style_no + " USD " + l.moldUSD.toFixed(2));
    else if (flag(i) === "TBD") separate.push(l.style_no);
    if (!l.tiers.length)
      list.rows.push({
        index: i,
        cells: [...base(i), l.qty, l.unit, l.offer_price!, l.amount, flag(i)],
      });
    for (const t of l.tiers) {
      const pack = !!t.pcs_per_pkg;
      const unit = pack ? "PKG" : l.unit.toUpperCase();
      const caption = [
        d.incoterm,
        d.currency,
        "/",
        unit,
        pack ? "· MOQ " + count(t.qty) + " " + unit : "",
      ]
        .filter(Boolean)
        .join(" ");
      if (!groups.has(caption))
        groups.set(caption, { caption, options: new Map(), prices: new Map() });
      const g = groups.get(caption)!;
      if (!g.prices.has(i)) g.prices.set(i, new Map());
      const prices = g.prices.get(i)!;
      const title = pack ? t.pcs_per_pkg + "PC" : "MOQ " + count(t.qty);
      const sub = pack ? packGroup(t.pack_contents || "", t.pcs_per_pkg!) : "";
      let ordinal = 1;
      const key = () => JSON.stringify([title, sub.toLowerCase(), ordinal]);
      while (prices.has(key())) ordinal++;
      const label = [sub, ordinal > 1 ? "Option " + ordinal : ""]
        .filter(Boolean)
        .join(" · ");
      if (!g.options.has(key()))
        g.options.set(
          key(),
          pack
            ? column(label, 11, true, title)
            : column([title, label].filter(Boolean).join(" · "), 14, true),
        );
      prices.set(key(), t.offer_price!);
      if (t.remarks)
        notes.push(
          [l.style_no, caption, title, label, t.remarks]
            .filter(Boolean)
            .join(" · "),
        );
    }
  });
  if (list.rows.length) sections.push(list);
  for (const g of groups.values()) {
    const byGroup = new Map<string, [string, Column][]>();
    for (const entry of g.options) {
      const name = entry[1].title.toLowerCase();
      if (!byGroup.has(name)) byGroup.set(name, []);
      const group = byGroup.get(name)!;
      if (group.length) entry[1].title = group[0][1].title;
      group.push(entry);
    }
    const options = Array.from(byGroup.values()).flatMap((group) =>
      group.sort(
        (a, b) => parseInt(a[1].sub || "0") - parseInt(b[1].sub || "0"),
      ),
    );
    for (let start = 0; start < options.length; start += 8) {
      const part = options.slice(start, start + 8);
      const rows = Array.from(g.prices, ([index, prices]) => ({
        index,
        cells: [
          ...base(index),
          ...part.map(([key]) => prices.get(key) ?? "—"),
          flag(index),
        ],
      }));
      sections.push({
        caption: g.caption,
        columns: [...first, ...part.map(([, col]) => col), mold],
        rows,
      });
    }
  }
  const allSeparate = separate.length > 0 && separate.length === d.lines.length;
  const commonMold = notes.findIndex((note) =>
    /^All styles:\s*mou?ld\s+required\.?$/i.test(note),
  );
  let moldNote = "";
  if (allSeparate && commonMold >= 0) {
    notes.splice(commonMold, 1);
    moldNote = "Mold required for all styles; one-time mold charge (USD) quoted separately.";
  } else if (separate.length) {
    moldNote = "One-time mold charge (USD) quoted separately for " +
      (allSeparate ? "all styles" : separate.join(", ")) + ".";
  }
  const remarks = [
    "Payment terms: " +
      (d.payment_terms || "To be confirmed") +
      "     ·     Lead time: " +
      (d.lead_time || "To be confirmed"),
    fees.length ? "One-time mold charge: " + fees.join("; ") : "",
    moldNote,
    d.remarks,
    ...notes,
  ].filter(Boolean);
  const meta = [
    ["Quotation No.", d.quotation_no, "Rev.", String(d.version_no)],
    [
      "Buyer",
      [d.buyer_name, d.brand].filter(Boolean).join(" · "),
      "Date",
      d.quotation_date,
    ],
    ["Subject", d.subject, "Valid until", d.valid_until],
    ["Terms", d.incoterm, "Currency", d.currency],
  ];
  return {
    meta,
    sections,
    remarks,
    total: groups.size ? null : d.lines.reduce((sum, l) => sum + l.amount, 0),
  };
}
