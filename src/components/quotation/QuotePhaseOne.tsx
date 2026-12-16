"use client";
import {quoteResponse} from "@/lib/quoteSession";
import React from "react";
import { createSupabaseBrowserClient } from "@/lib/supabaseClient";
import { type QuoteDocument } from "@/lib/generalQuoteRules";
import { quotePrice } from "@/lib/quotePricing";

export async function quoteRequest(url: string, body?: unknown, method = "POST") {
  const response = await fetch(url, body === undefined ? { cache: "no-store" } : {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await quoteResponse(response);
  if (!response.ok || data.ok === false) throw new Error(data.error || "요청을 처리하지 못했습니다.");
  return data;
}

export function PriceIndicator({ result }: { result: ReturnType<typeof quotePrice> | null }) {
  if (!result || result.target == null) return <span className="text-muted-foreground">원가 입력 후 목표가 표시</span>;
  return <span className={result.warning === "red" ? "rounded bg-red-100 px-2 py-1 font-medium text-red-900" :
    result.warning === "yellow" ? "rounded bg-amber-100 px-2 py-1 font-medium text-amber-900" : undefined}>
    목표 ${result.target.toFixed(2)}{result.markup != null ? " · x" + result.markup.toFixed(2) : ""}
    {result.warning === "red" ? " · 기준 이하" : result.warning === "yellow" ? " · 목표 미달" : ""}
  </span>;
}

type CostFile = { file_no: number; file_name: string; received_date: string; sender: string; memo: string; hidden_at: string | null };
type PendingFile = { file: File; received: string; sender: string; memo: string; path?: string };
export function CostEvidence({ id, today, selected, editable, canUpload, onSelect }: {
  id: string; today: string; selected: number[]; editable: boolean; canUpload: boolean; onSelect: (numbers: number[]) => void;
}) {
  const endpoint = "/api/quotations/" + id + "/cost-evidence";
  const [rows, setRows] = React.useState<CostFile[]>([]);
  const [files, setFiles] = React.useState<PendingFile[]>([]);
  const [received, setReceived] = React.useState(today);
  const [sender, setSender] = React.useState("");
  const [memo, setMemo] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [showHidden, setShowHidden] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const fileInput = React.useRef<HTMLInputElement>(null);
  const reload = React.useCallback(async () => {
    const data = await quoteRequest(endpoint);
    setRows(data.rows);
  }, [endpoint]);
  React.useEffect(() => { void reload().catch((error) => setMessage(error.message)); }, [reload]);
  async function upload() {
    const pending = [...files];
    setBusy(true);
    setMessage("");
    try {
      for (const pendingFile of pending.slice()) {
        const { file } = pendingFile;
        const details = { name: file.name, size: file.size };
        if (!pendingFile.path) {
          const signed = await quoteRequest(endpoint, { action: "sign", file: details });
          const uploaded = await createSupabaseBrowserClient().storage.from(signed.bucket)
            .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type || "application/octet-stream", upsert: false });
          if (uploaded.error) throw uploaded.error;
          pending[0] = { ...pendingFile, path: signed.path };
        }
        await quoteRequest(endpoint, {
          action: "finalize", file: { ...details, path: pending[0].path },
          received_date: pendingFile.received, sender: pendingFile.sender, memo: pendingFile.memo,
        });
        pending.shift();
      }
      if (fileInput.current) fileInput.current.value = "";
      setMessage("원가표 원본을 보관했습니다.");
    } catch (error: any) {
      setMessage(error.message);
    } finally {
      setFiles(pending);
      await reload().catch((error) => setMessage(error.message));
      setBusy(false);
    }
  }
  async function hide(number: number) {
    if (!window.confirm("이 원가표를 목록에서 숨길까요? 발송본의 근거 기록은 보존됩니다.")) return;
    setBusy(true);
    try {
      await quoteRequest(endpoint, { action: "hide", file_no: number });
      if (editable && selected.includes(number)) onSelect(selected.filter((n) => n !== number));
      await reload();
    } catch (error: any) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-3 rounded border p-4">
    <h2 className="font-medium">개발실 원가표 · 사내 전용</h2>
    <p className="text-sm">이 Rev의 근거 {selected.length ? selected.map((n) => "#" + n).join(", ") : "—"}</p>
    {canUpload && <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      <label className="text-sm">받은 날짜 기본값<input disabled={busy} type="date" className="block w-full rounded border p-2" value={received} onChange={(e) => setReceived(e.target.value)} /></label>
      <label className="text-sm">보낸 사람 기본값<input disabled={busy} className="block w-full rounded border p-2" value={sender} maxLength={200} onChange={(e) => setSender(e.target.value)} /></label>
      <label className="text-sm">메모 기본값<input disabled={busy} className="block w-full rounded border p-2" value={memo} maxLength={2000} onChange={(e) => setMemo(e.target.value)} /></label>
      <label className="text-sm">Excel 원본<input disabled={busy} ref={fileInput} type="file" multiple accept=".xlsx,.xls,.xlsm,.xlsb" className="block w-full text-sm" onChange={(e) => setFiles(Array.from(e.target.files || [], (file) => ({ file, received, sender, memo })))} /></label>
      <button type="button" className="self-end rounded border p-2 text-sm" disabled={busy || !files.length || files.some((file) => !file.received || !file.sender.trim())} onClick={() => void upload()}>
        {files.length ? files.length + "개 원본 보관" : "원본 보관"}
      </button>
    </div>}
    {canUpload && files.map((entry, index) => <fieldset key={index} disabled={busy} className="grid gap-2 rounded border p-2 text-sm sm:grid-cols-4">
      <legend className="px-1">{entry.file.name}</legend>
      {([["received", "받은 날짜", "date", 10], ["sender", "보낸 사람", "text", 200], ["memo", "메모", "text", 2000]] as const).map(([key, label, type, length]) => (
        <label key={key}>{label}
          <input type={type} maxLength={length} className="block w-full rounded border p-2" value={entry[key]}
            onChange={(e) => setFiles((current) => current.map((item, i) => i === index ? { ...item, [key]: e.target.value } : item))} />
        </label>
      ))}
      <button type="button" className="self-end rounded border p-2" onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}>업로드 목록에서 제외</button>
    </fieldset>)}
    {message && <p role="status" className="text-sm">{message}</p>}
    <label className="text-sm"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> 숨긴 파일 보기</label>
    <ul className="space-y-2">
      {rows.filter((row) => showHidden || !row.hidden_at || selected.includes(row.file_no)).map((row) => (
        <li key={row.file_no} className="flex flex-wrap items-center justify-between gap-3 border-t pt-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" aria-label={"원가표 " + row.file_no + " 근거 선택"}
              disabled={!editable || (!!row.hidden_at && !selected.includes(row.file_no)) || busy} checked={selected.includes(row.file_no)}
              onChange={(e) => onSelect(e.target.checked ? [...selected, row.file_no].sort((a, b) => a - b) : selected.filter((n) => n !== row.file_no))} />
            <span>#{row.file_no} · {row.file_name}{row.hidden_at ? " (숨김)" : ""} · {row.received_date} · {row.sender}{row.memo && " · " + row.memo}</span>
          </label>
          <div className="flex gap-3">
            <a className="underline" href={endpoint + "?download=" + row.file_no}>원본 다운로드</a>
            {canUpload && !row.hidden_at && <button type="button" className="underline" disabled={busy} onClick={() => void hide(row.file_no)}>숨김</button>}
          </div>
        </li>
      ))}
    </ul>
  </section>;
}

export function compareQuotes(before: QuoteDocument, after: QuoteDocument) {
  const differences: string[] = [];
  const labels: Record<string, string> = {
    buyer_name: "바이어", brand: "브랜드", incoterm: "거래조건", currency: "통화", valid_until: "유효 기한",
    subject: "제목", remarks: "비고", fx: "환율", target: "목표 배수", floor: "빨간색 기준",
    style_no: "JM 스타일", buyer_item_no: "바이어 품번", description: "제품 설명", spec: "스펙", material: "재질",
    qty: "수량", unit: "단위", offer_price: "오퍼가", target_price: "바이어 타깃가",
    discount_reason: "할인 요청", pcs_per_pkg: "팩당 개수", pack_contents: "팩 구성",
    contact: "연락처", lead_time: "리드타임", payment_terms: "결제 조건", mold_usd: "바이어 금형비 USD",
    mold_rmb: "금형비 RMB", accessory_cost: "팩 추가 부자재", packaging_cost: "팩 포장비", cost_override: "팩 보정 원가", ship_from: "선적지",
  };
  const adding = (label: string, left: unknown, right: unknown) => {
    if (JSON.stringify(left) !== JSON.stringify(right)) differences.push(label + " · " + (left ?? "—") + " → " + (right ?? "—"));
  };
  for (const key of ["contact", "lead_time", "payment_terms", "buyer_name", "brand", "incoterm", "currency", "valid_until", "subject", "remarks"] as const)
    adding(labels[key], before.header[key], after.header[key]);
  for (const key of ["fx", "target", "floor"] as const) adding(labels[key], before.pricing?.[key], after.pricing?.[key]);

  for (const id of new Set([...before.lines, ...after.lines].map((l) => l.id))) {
    const old = before.lines.find((l) => l.id === id), line = after.lines.find((l) => l.id === id);
    if (!old || !line) {
      differences.push((line ?? old)!.style_no + (line ? " · 품목 추가" : " · 품목 제거"));
      continue;
    }
    const prefix = line.style_no + " · ";
    for (const key of ["style_no", "buyer_item_no", "description", "spec", "material", "qty", "unit", "offer_price", "target_price", "mold_rmb", "mold_usd", "remarks", "discount_reason"] as const)
      adding(prefix + labels[key], old[key], line[key]);
    adding(prefix + "원가", old.cost && old.cost.unit + " " + old.cost.currency, line.cost && line.cost.unit + " " + line.cost.currency);
    const breakdown = (cost: typeof line.cost) => {
      const map = new Map<string, string>();
      for (const item of cost?.items ?? []) {
        const label = [item.kind, item.name, item.spec].filter(Boolean).join(" ");
        let key = label, n = 1;
        while (map.has(key)) key = label + " #" + (++n);
        map.set(key, item.qty + " × " + (cost?.adjustments?.[item.id] ?? item.unit));
      }
      return map;
    };
    const from = breakdown(old.cost), to = breakdown(line.cost);
    for (const key of new Set([...from.keys(), ...to.keys()]))
      adding(prefix + key + " (수량 × 단가)", from.get(key), to.get(key));
    for (const tierId of new Set([...old.tiers, ...line.tiers].map((t) => t.id))) {
      const prior = old.tiers.find((t) => t.id === tierId), next = line.tiers.find((t) => t.id === tierId);
      const t = (next || prior)!;
      const label = prefix + (t.pcs_per_pkg ? t.pcs_per_pkg + " PCS/PKG · " : "") + "MOQ " + t.qty;
      if (!prior || !next) differences.push(label + (next ? " · 추가" : " · 제거"));
      else for (const key of ["qty", "pcs_per_pkg", "pack_contents", "offer_price", "packaging_cost", "accessory_cost", "cost_override", "ship_from", "remarks"] as const)
        adding(label + " · " + labels[key], prior[key], next[key]);
    }
  }
  return differences;
}
