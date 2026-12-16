"use client";
import React from "react";
import type { QuoteLine } from "@/lib/generalQuoteRules";
import {
  braidOptions,
  pasteLabels,
  type ExtraColumn,
  newTiers,
  optionsOf,
  pasteLines,
  validateOptions,
  type PackOption,
} from "@/lib/quotePacks";

type Preset = {
  name: string;
  unit?: string;
  options: PackOption[];
  currency: string;
};
const builtIn: Preset = {
  name: "Braid Charm · 2–5PC × 2종 · 1K",
  options: braidOptions,
  unit: "pkg",
  currency: "CNY",
};
const button = "rounded border bg-white px-3 py-2 text-sm hover:bg-slate-50";
export default function PackTools({
  line,
  storageKey,
  apply,
  insert,
  remaining,
  currency,
}: {
  line: QuoteLine;
  storageKey: string;
  apply: (options: ReturnType<typeof newTiers>, unit: string) => void;
  insert: (lines: QuoteLine[]) => void;
  remaining: number;
  currency: string;
}) {
  const [name, setName] = React.useState("");
  const [text, setText] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [presets, setPresets] = React.useState([builtIn]);
  const [selected, setSelected] = React.useState("");
  const [extras, setExtras] = React.useState<ExtraColumn[]>([]);
  const local = line.cost?.currency || "CNY";
  function read() {
    const saved: Preset[] = JSON.parse(
      localStorage.getItem(storageKey) || "[]",
    );
    return [builtIn, ...saved];
  }
  function run(fn: () => void) {
    setStatus("");
    try {
      fn();
    } catch (e: any) {
      setStatus(e.message || "저장 공간을 확인해 주세요.");
    }
  }
  function save() {
    const label = name.trim(),
      options = optionsOf(line);
    if (!label || !storageKey)
      throw Error("프리셋 이름과 로그인 상태를 확인해 주세요.");
    validateOptions(options);
    const all = read();
    if (all.some((p) => p.name === label))
      throw Error("이미 있는 이름입니다. 새 이름을 입력해 주세요.");
    const next = [
      ...all,
      {
        name: label,
        options,
        currency: local,
        unit:
          line.unit.trim() ||
          (options.some((t) => t.pcs_per_pkg) ? "pkg" : "pc"),
      },
    ];
    localStorage.setItem(storageKey, JSON.stringify(next.slice(1)));
    setPresets(next);
    setSelected(label);
    setName("");
    setStatus("이 브라우저에 프리셋을 저장했습니다.");
  }
  function load() {
    const p = presets.find((p) => p.name === selected);
    if (!p) throw Error("불러올 프리셋을 선택해 주세요.");
    validateOptions(p.options);
    if (
      p.currency !== local &&
      p.options.some((t) => t.accessory_cost || t.packaging_cost)
    )
      throw Error(
        "프리셋 원가 통화가 다릅니다. " + p.currency + " 원가에서 사용하세요.",
      );
    const key = (t: PackOption) =>
      JSON.stringify([
        t.qty,
        t.pcs_per_pkg,
        t.pack_contents?.trim().toLowerCase() || "",
        t.ship_from.trim(),
      ]);
    const byKey = new Map(p.options.map((t) => [key(t), t]));
    const same =
      line.tiers.length === p.options.length &&
      new Set(line.tiers.map(key)).size === byKey.size &&
      line.tiers.every((t) => byKey.has(key(t)));
    if (
      line.tiers.length &&
      !window.confirm(
        same
          ? "옵션이 일치합니다. 기존 오퍼가와 보정 원가를 유지하고 포장비·추가 부자재 원가·단위를 적용할까요?"
          : "옵션이 다릅니다. 현재 행의 모든 옵션과 가격을 지우고 프리셋을 적용할까요?",
      )
    )
      return;
    const tiers = same
      ? line.tiers.map((t) => {
          const option = byKey.get(key(t))!;
          return {
            ...t,
            packaging_cost: option.packaging_cost,
            accessory_cost: option.accessory_cost,
          };
        })
      : newTiers(p.options);
    apply(
      tiers,
      p.unit || (p.options.some((t) => t.pcs_per_pkg) ? "pkg" : line.unit),
    );
    setText("");
    setStatus(p.options.length + "개 옵션을 적용했습니다.");
  }
  return (
    <details
      className="rounded-lg border bg-slate-50 p-3 text-sm"
      onToggle={(e) => {
        if (e.currentTarget.open && storageKey) run(() => setPresets(read()));
      }}
    >
      <summary className="cursor-pointer font-medium text-blue-800">
        팩 프리셋 · 엑셀 붙여넣기
      </summary>
      <div className="my-3 flex flex-wrap gap-2">
        <select
          className={button}
          value={selected}
          aria-label="팩 프리셋"
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="">프리셋 선택</option>
          {presets.map((p) => (
            <option key={p.name}>{p.name}</option>
          ))}
        </select>
        <button type="button" className={button} onClick={() => run(load)}>
          불러오기
        </button>
        <input
          className={button}
          placeholder="새 프리셋 이름"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="button" className={button} onClick={() => run(save)}>
          현재 옵션 저장
        </button>
      </div>
      <p>
        Excel에서 아래 순서로 복사하세요. 원가는 포장비와 추가 부자재를 제외한
        개당 원가입니다.
      </p>
      <p className="mt-2">
        머리글을 포함하면 선택 열을 자동으로 찾습니다. 가격은 아래 옵션 순서대로
        입력하세요.
      </p>
      <div className="flex flex-wrap gap-3 py-2">
        머리글이 없을 때 추가할 열
        {(Object.keys(pasteLabels) as ExtraColumn[]).map((key) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={extras.includes(key)}
              onChange={() =>
                setExtras((prev) =>
                  (Object.keys(pasteLabels) as ExtraColumn[]).filter((k) =>
                    k === key ? !prev.includes(k) : prev.includes(k),
                  ),
                )
              }
            />{" "}
            {pasteLabels[key]}
          </label>
        ))}
      </div>
      <div className="my-2 flex overflow-x-auto whitespace-nowrap">
        {[
          "Style No",
          "원가 " + local,
          ...extras.map((k) => pasteLabels[k]),
          ...line.tiers.map((t) =>
            [
              t.pcs_per_pkg && t.pcs_per_pkg + "PC",
              t.pack_contents,
              t.ship_from,
              "MOQ " + t.qty,
              currency,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ].map((label, i) => (
          <span className="border bg-white p-2 text-xs" key={i}>
            {label}
          </span>
        ))}
      </div>
      <textarea
        className="w-full rounded border p-2 font-mono"
        value={text}
        aria-label="엑셀 표"
        placeholder="스타일, 원가, 옵션별 가격을 탭으로 구분해 붙여넣으세요."
        onChange={(e) => setText(e.target.value)}
      />
      <button
        className={button}
        type="button"
        onClick={() =>
          run(() => {
            const rows = pasteLines(text, line, extras);
            if (rows.length > remaining)
              throw Error("견적당 최대 100행까지 가능합니다.");
            insert(rows);
            setText("");
            setStatus(rows.length + "개 스타일을 입력했습니다.");
          })
        }
      >
        표 적용
      </button>
      <span role="status" className="ml-3">
        {status}
      </span>
    </details>
  );
}
