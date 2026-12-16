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
    material: l.material ?? "",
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
    packaging_cost: 0.97,
    accessory_cost: pack_contents === "w/ 4 basic" ? 0.4 : 0,
    pcs_per_pkg,
    pack_contents,
    remarks: "",
    ship_from: "",
  })),
);

export const pasteLabels = {
  description: "Description",
  material: "Material (재질)",
  spec: "Spec (스펙)",
  mold_rmb: "금형비 (RMB)",
};
export type ExtraColumn = keyof typeof pasteLabels;
type Column = ExtraColumn | "style" | "cost";
function column(value: string): Column | undefined {
  const v = value.toLowerCase().replace(/[\s._()/\-]/g, "");
  if (/^(jm)?(style(no|number|#)?|스타일(번호)?)$/.test(v)) return "style";
  if (/^(unitcost|cost|개당원가|원가|단위원가)(rmb|cny|usd)?$/.test(v))
    return "cost";
  if (/^(description|desc|품명|제품명|제품설명|설명)$/.test(v))
    return "description";
  if (/^(materials?(스펙|spec|재질)?|소재|재질)$/.test(v)) return "material";
  if (/^(specs?(스펙)?|스펙|스펙옵션)$/.test(v))
    return "spec";
  if (/^(mou?ld(cost|fee)?|금형비)(rmb|cny)?$/.test(v)) return "mold_rmb";
}
export function pasteLines(
  text: string,
  template: QuoteLine,
  extras: ExtraColumn[] = [],
): QuoteLine[] {
  const options = optionsOf(template);
  validateOptions(options);
  const rows = text
    .replace(/\r/g, "")
    .split("\n")
    .filter((r) => r.trim())
    .map((r) => r.split("\t").map((x) => x.trim()));
  const headings = rows[0]?.map(column) ?? [];
  const header = headings.includes("style") && headings.includes("cost");
  let columns: (Column | undefined)[] = [
    "style",
    "cost",
    ...extras,
    ...options.map(() => undefined),
  ];
  if (header) {
    columns = headings;
    rows.shift();
    const recognized = columns.filter(Boolean);
    if (new Set(recognized).size !== recognized.length)
      throw Error("중복된 열 이름을 확인해 주세요.");
  } else if (!extras.length && rows[0]?.length === options.length + 5) {
    columns.splice(2, 0, "description", "material", "mold_rmb");
  }
  const prices = columns.flatMap((c, i) => (c ? [] : [i]));
  if (prices.length !== options.length)
    throw Error(
      "머리글을 확인해 주세요. 옵션 가격 열은 " +
        options.length +
        "개여야 합니다.",
    );
  if (!rows.length || rows.length > 100)
    throw Error("1~100행까지 붙여넣을 수 있습니다.");
  return rows.map((row, i) => {
    const pos = i + (header ? 2 : 1) + "행 ";
    const cell = (key: Column) => row[columns.indexOf(key)];
    const style = cell("style");
    if (!style || style.length > 200 || row.length !== columns.length)
      throw Error(
        pos +
          "· 스타일과 열 개수를 확인해 주세요. 필요한 열은 " +
          columns.length +
          "개입니다.",
      );
    function number(index: number, price = false) {
      const value = row[index].replace(/^[$¥￥]\s*/, "");
      const n = Number(value.replace(/,/g, ""));
      if (
        !/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(value) ||
        n > 1e10 ||
        (price && n <= 0)
      )
        throw Error(pos + (index + 1) + "열의 숫자를 확인해 주세요.");
      return n;
    }
    const line = copyLine(template);
    line.style_no = style;
    line.description = cell("description") ?? line.description;
    line.material = cell("material") ?? line.material;
    line.spec = cell("spec") ?? line.spec;
    line.mold_rmb = cell("mold_rmb")
      ? number(columns.indexOf("mold_rmb"))
      : null;
    line.cost = {
      source: "direct",
      unit: number(columns.indexOf("cost")),
      currency: template.cost?.currency || "CNY",
      packaging: "excluded",
    };
    line.tiers.forEach((t, k) => (t.offer_price = number(prices[k], true)));
    return line;
  });
}
