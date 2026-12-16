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
const mold = column("Mold", 12);
const count = (n: number) => n.toLocaleString("en-US");
export function quoteLayout(d: Quote) {
  const sections: Section[] = [];
  const notes: string[] = [];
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
      l.description,
      l.spec,
    ];
  };
  const flag = (i: number) => (d.lines[i].moldRequired ? "Required" : "—");
  d.lines.forEach((l, i) => {
    if (l.moldUSD) fees.push(l.style_no + " USD " + l.moldUSD.toFixed(2));
    else if (l.moldRequired) separate.push(l.style_no);
    if (l.remarks) notes.push(l.style_no + " · " + l.remarks);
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
      const sub = t.pack_contents || "";
      let ordinal = 1;
      const key = () => JSON.stringify([title, sub, ordinal]);
      while (prices.has(key())) ordinal++;
      const label = [sub, ordinal > 1 ? "Option " + ordinal : ""]
        .filter(Boolean)
        .join(" · ");
      g.options.set(key(), column(title, pack ? 11 : 14, true, label));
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
    const options = Array.from(g.options);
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
  const remarks = [
    "Payment terms: " +
      (d.payment_terms || "To be confirmed") +
      "     ·     Lead time: " +
      (d.lead_time || "To be confirmed"),
    fees.length ? "One-time mold charge: " + fees.join("; ") : "",
    separate.length
      ? "One-time mold charge (USD) quoted separately for " +
        (separate.length === d.lines.length
          ? "all styles"
          : separate.join(", ")) +
        "."
      : "",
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
