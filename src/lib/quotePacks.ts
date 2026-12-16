import type { QuoteLine, QuoteTier } from "./generalQuoteRules";

export type PackOption = Omit<
  QuoteTier,
  "id" | "offer_price" | "metrics" | "cost_override"
>;
export function optionsOf(line: QuoteLine): PackOption[] {
  return line.tiers.map(
    ({
      qty,
      pcs_per_pkg,
      pack_contents,
      packaging_cost,
      accessory_cost,
      remarks,
      ship_from,
    }) => ({
      qty,
      pcs_per_pkg,
      pack_contents,
      packaging_cost,
      accessory_cost,
      remarks,
      ship_from,
    }),
  );
}
export function validateOptions(options: PackOption[]) {
  if (!options.length || options.length > 50)
    throw Error("옵션을 1~50개로 설정해 주세요.");
  const keys = new Set<string>();
  for (const t of options) {
    if (
      !Number.isSafeInteger(t.qty) ||
      t.qty < 1 ||
      t.qty > 1e8 ||
      (t.pcs_per_pkg != null &&
        (!Number.isSafeInteger(t.pcs_per_pkg) ||
          t.pcs_per_pkg < 1 ||
          t.pcs_per_pkg > 100000)) ||
      [t.packaging_cost, t.accessory_cost].some(
        (v) => v != null && (!Number.isFinite(v) || v < 0 || v > 1e10),
      )
    )
      throw Error("팩 수량, MOQ와 비용을 확인해 주세요.");
    const key = JSON.stringify([
      t.qty,
      t.pcs_per_pkg,
      t.ship_from.trim(),
      t.pack_contents?.trim().toLowerCase() || "",
    ]);
    if (keys.has(key)) throw Error("팩 구성과 MOQ가 중복됩니다.");
    keys.add(key);
  }
}
export function newTiers(options: PackOption[]): QuoteTier[] {
  return options.map((t) => ({
    ...t,
    id: crypto.randomUUID(),
    offer_price: null,
  }));
}
export function copyLine(l: QuoteLine): QuoteLine {
  return {
    id: crypto.randomUUID(),
    style_no: "",
    description: l.description,
    spec: l.spec,
    qty: l.qty,
    unit: l.unit,
    remarks: l.remarks,
    offer_price: null,
    target_price: null,
    costing_id: null,
    internal: {},
    tiers: newTiers(optionsOf(l)),
  };
}
export const braidOptions: PackOption[] = [
  "initial only",
  "w/ 4 basic",
].flatMap((pack_contents) =>
  [2, 3, 4, 5].map((pcs_per_pkg) => ({
    qty: 1000,
    pcs_per_pkg,
    pack_contents,
    remarks: "",
    ship_from: "",
  })),
);

export function pasteLines(text: string, template: QuoteLine): QuoteLine[] {
  const options = optionsOf(template);
  validateOptions(options);
  const rows = text
    .replace(/\r/g, "")
    .split("\n")
    .filter((row) => row.trim())
    .map((row) => row.split("\t").map((x) => x.trim()));
  if (
    /^(style(\s*no\.?)?|스타일( 번호)?)$/i.test(rows[0]?.[0]) &&
    /cost|원가/i.test(rows[0][1])
  )
    rows.shift();
  if (!rows.length || rows.length > 100)
    throw Error(
      "최대 100행까지 붙여넣을 수 있습니다. 입력한 표를 확인해 주세요.",
    );
  return rows.map((row, i) => {
    if (!row[0] || row[0].length > 200 || row.length !== options.length + 2)
      throw Error(
        i +
          1 +
          "행 · 스타일과 원가, 옵션 가격 " +
          options.length +
          "개를 확인해 주세요.",
      );
    const numbers = row.slice(1).map((raw, j) => {
      const v = raw.replace(/^[$¥￥]\s*/, "");
      const n = Number(v.replace(/,/g, ""));
      if (
        !/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(v) ||
        n > 1e10 ||
        (j > 0 && n <= 0)
      )
        throw Error(i + 1 + "행 " + (j + 2) + "열의 숫자를 확인해 주세요.");
      return n;
    });
    const line = copyLine(template);
    line.style_no = row[0];
    line.cost = {
      source: "direct",
      unit: numbers[0],
      currency: template.cost?.currency || "CNY",
      packaging: "excluded",
    };
    line.tiers.forEach((t, k) => (t.offer_price = numbers[k + 1]));
    return line;
  });
}
