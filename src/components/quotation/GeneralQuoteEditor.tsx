"use client";
import MenuExport from "@/components/auth/MenuExport";
import {quoteResponse,quoteExpiry} from "@/lib/quoteSession";
import React from "react";
import PackTools from "./PackTools";
import {copyLine} from "@/lib/quotePacks";
import QuotationPurgeDialog from "./QuotationPurgeDialog";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createSupabaseBrowserClient } from "@/lib/supabaseClient";
import { quotationAttachmentImageUrl, quotationLinePhoto } from "@/lib/quotationPhotos";
import { adjustCosting, costingTotal, DEFAULT_QUOTE_POLICY, packCost, quotePrice, sharedCostWarnings } from "@/lib/quotePricing";
import { CostEvidence, PriceIndicator, compareQuotes, quoteRequest } from "./QuotePhaseOne";
import {
  assertQuoteReady,
  defaultQuoteExpiry,
  quoteDetails,
  type QuoteDocument,
  type QuoteLine,
} from "@/lib/generalQuoteRules";
const cls =
  "w-full rounded border bg-background px-2 py-2 text-sm disabled:bg-muted";
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
function withDetails(doc: QuoteDocument) {
  return {...doc, lines:doc.lines.map(l=>({...l,...quoteDetails(l)}))};
}
function line(): QuoteLine {
  return {
    id: crypto.randomUUID(),
    style_no: "",
    material: "",
    description: "",
    qty: 1,
    unit: "pc",
    offer_price: null,
    target_price: null,
    remarks: "",
    costing_id: null,
    internal: {},
    tiers: [],
  };
}
function empty(): QuoteDocument {
  const date = today();
  return {
    header: {
      buyer_id: null,
      buyer_code: "",
      buyer_name: "",
      brand: "",
      subject: "",
      quotation_date: date,
      received_at: date,
      valid_until: defaultQuoteExpiry(date),
      currency: "USD",
      incoterm: "FOB",
      remarks: "",
    },
    lines: [],
    requires_review: false,
    source_note: "",
  };
}
async function json(url: string, init?: RequestInit) {
  const r = await fetch(url, { cache: "no-store", ...init }),
    j = await quoteResponse(r);
  if (!r.ok || j.ok === false || j.success === false)
    throw new Error(j.error || "처리하지 못했습니다.");
  return j;
}
export default function GeneralQuoteEditor({ id }: { id?: string }) {
  const [userId,setUserId]=React.useState("");
  const [draftNote,setDraftNote]=React.useState("");
  const [createAllowed, setCreateAllowed] = React.useState(false);
  const [admin, setAdmin] = React.useState(false);
  const [settingsBuyer, setSettingsBuyer] = React.useState("");
  const [settings, setSettings] = React.useState(DEFAULT_QUOTE_POLICY);
  const [dispatchDate, setDispatchDate] = React.useState(today);
  const [dispatchMethod, setDispatchMethod] = React.useState("");
  const [draftOutput, setDraftOutput] = React.useState<"pdf" | "excel" | null>(null);
  const dispatchFields = React.useRef<HTMLSelectElement>(null);
  const [compare, setCompare] = React.useState<{ version: number; document: QuoteDocument } | null>(null);
  const [history, setHistory] = React.useState<Record<string, any[]>>({});
  const [costTarget, setCostTarget] = React.useState("");
  const [pricingRefresh, setPricingRefresh] = React.useState(false);
  const router = useRouter(),
    [data, setData] = React.useState<any>(null),
    [doc, setDoc] = React.useState<QuoteDocument>(empty),
    [version, setVersion] = React.useState(""),
    [source, setSource] = React.useState(""),
    [dirty, setDirty] = React.useState(false),
    [busy, setBusy] = React.useState(false),
    [message, setMessage] = React.useState(""),
    [buyers, setBuyers] = React.useState<any[]>([]),
    [ack, setAck] = React.useState(false),
    [currencyConfirm, setCurrencyConfirm] = React.useState(false),
    [costSearch, setCostSearch] = React.useState(""),
    [costings, setCostings] = React.useState<any[]>([]);
  const seq = React.useRef(0),
    canEdit = id ? !!data?.canEdit : createAllowed,
    editable =
      canEdit &&
      (!id || data?.version.status === "DRAFT") &&
      !data?.quotation.archived_at;
  React.useEffect(() => {
    void json("/api/quotations/bootstrap")
      .then((j) => {
        setUserId(j.userId||"");
        setBuyers(j.buyers || []);
        setCreateAllowed(j.canCreate === true);
        setAdmin(j.canManagePricing === true);
      })
      .catch((e) => setMessage(e.message));
    if (!id) setDoc((d) => (d.lines.length ? d : { ...d, lines: [line()] }));
  }, [id]);
  React.useEffect(() => {
    if (!admin) return;
    let active = true;
    void quoteRequest("/api/quotations/pricing?buyer=" + settingsBuyer)
      .then((r) => { if (active) setSettings(r.policy); })
      .catch((e) => { if (active) setMessage(e.message); });
    return () => { active = false; };
  }, [admin, settingsBuyer]);
  React.useEffect(() => {
    if (id || doc.pricing) return;
    let active = true;
    void quoteRequest("/api/quotations/pricing?buyer=" + (doc.header.buyer_id || ""))
      .then((r) => { if (active) setDoc((d) => d.pricing ? d : ({ ...d, pricing: r.policy })); })
      .catch((e) => { if (active) setMessage(e.message); });
    return () => { active = false; };
  }, [id, doc.header.buyer_id]);
  async function load(v = version, s = source) {
    if (!id) return;
    const token = ++seq.current;
    setBusy(true);
    try {
      const j = await json(
        "/api/quotations/" +
          id +
          "?" +
          new URLSearchParams({
            ...(v ? { version_id: v } : {}),
            ...(s ? { source: s } : {}),
          }),
      );
      if (token !== seq.current) return;
      setData(j);
      setDoc(withDetails(j.document));
      setVersion(j.version.id);
      setDirty(false);
      setAck(false);
      setCompare(null);
      setDraftOutput(null);
      setHistory({});
      setCurrencyConfirm(false);
      setPricingRefresh(false);
      setMessage("");
    } catch (e: any) {
      if (token === seq.current) setMessage(e.message);
    } finally {
      if (token === seq.current) setBusy(false);
    }
  }
  const returnKey = "jm-resume:"+userId+":"+(id||"new");
  const returning = React.useRef("");
  const redirected = React.useRef(false);
  React.useEffect(() => {
    if(!userId)return;
    let resume;
    try{
      resume=JSON.parse(sessionStorage.getItem(returnKey)||"null");
      returning.current=resume?.draftKey||"";
    }catch{}
    if (id) {
      setSource(resume?.source||"");
      void load(resume?.version||"",resume?.source||"");
    }
    return () => {
      seq.current++;
    };
  }, [id,userId]);
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if(redirected.current)return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const draftKey = editable && userId && (!id || version) ?
    ["jm-quote",userId,id||"new",version,source,data?.revision||0].join(":") : "";
  const checked = React.useRef("");
  React.useEffect(()=>{
    if(busy || (id && !data) || !userId)return;
    if(!draftKey){
      if(id && data && !editable){
        try{sessionStorage.removeItem(returnKey);}catch{}
        returning.current="";
      }
      return;
    }
    if(checked.current===draftKey)return;
    checked.current=draftKey;
    setDraftNote("");
    try{
      const recover=returning.current===draftKey;
      if(returning.current && !recover){
        setDraftNote("서버 저장본이 변경되어 이전 임시본을 자동 적용하지 않았습니다.");
      }
      sessionStorage.removeItem(returnKey);
      returning.current="";
      const raw=sessionStorage.getItem(draftKey);
      if(!raw||dirty)return;
      const draft=JSON.parse(raw);
      if(recover || window.confirm("이 탭에 저장하지 않은 견적이 있습니다. "+draft.at+" 임시본을 복원할까요?")){
        if(recover)setMessage("로그인 전 임시본을 복구했습니다. 확인 후 저장해 주세요.");
        setDoc(withDetails(draft.doc));setDirty(true);setPricingRefresh(!!draft.refresh);
      }else sessionStorage.removeItem(draftKey);
    }catch{setDraftNote("임시본을 불러올 수 없습니다.");}
  },[draftKey,busy,dirty,userId,editable,returnKey,id,data]);
  React.useEffect(()=>{
    if(!userId)return;
    let written=false;
    const persist=()=>{
      if(written || !dirty || !draftKey)return;
      try{
        const at=new Date().toLocaleString("ko-KR");
        sessionStorage.setItem(draftKey,JSON.stringify({at,doc,refresh:pricingRefresh}));
        written=true;setDraftNote("이 탭에 임시 저장 · "+at);
      }catch{setDraftNote("임시 저장 실패 · 직접 저장해 주세요.");}
    };
    const expire=()=>{
      persist();
      redirected.current=!dirty||written;
      try{
        sessionStorage.setItem(returnKey,JSON.stringify({version,source,draftKey:written?draftKey:""}));
      }catch{}
    };
    window.addEventListener(quoteExpiry,expire);
    const timer=window.setTimeout(persist,600);
    window.addEventListener("pagehide",persist);
    return ()=>{clearTimeout(timer);window.removeEventListener("pagehide",persist);window.removeEventListener(quoteExpiry,expire);};
  },[dirty,draftKey,doc,pricingRefresh,userId,returnKey,version,source]);
  function discardDraft(){
    try {if(draftKey)sessionStorage.removeItem(draftKey);} catch{}
    setDraftNote("");
    setDirty(false);
  }
  function change(fn: (d: QuoteDocument) => void) {
    if (!editable || busy) return;
    setDoc((current) => {
      const next = structuredClone(current);
      fn(next);
      return next;
    });
    setDirty(true);
  }
  const send = (url: string, body: any, method = "POST") =>
    json(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const result = id
        ? await send(
            "/api/quotations/" + id,
            {
              version_id: version,
              revision: data.revision,
              document: { ...doc, apply_pricing_defaults: pricingRefresh },
              source,
              acknowledge_review: ack,
              confirm_currency_change: currencyConfirm,
            },
            "PUT",
          )
        : await send("/api/quotations/create", { document: doc });
      discardDraft();
      if (!id) {
        router.replace("/quotations/" + result.id);
        return;
      }
      if(result.document && result.version_id===version && result.revision>data.revision && !data.legacy){
        setDoc(result.document);
        setData({...data,document:result.document,revision:result.revision,
          version:{...data.version,revision:result.revision}});
        setPricingRefresh(false);setCurrencyConfirm(false);setAck(false);setCompare(null);
      }else await load(version,source);
      setMessage("견적과 모든 단가·MOQ를 함께 저장했습니다.");
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function action(action: "revise" | "sent") {
    if (!id) return;
    if (dirty) {
      setMessage("먼저 저장해 주세요.");
      return;
    }
    let note = "";
    if (action === "sent") {
      try {
        assertQuoteReady(doc);
      } catch (e: any) {
        setMessage(e.message);
        return;
      }
      if (!dispatchDate || !dispatchMethod) {
        setMessage("발송일과 발송 방법을 선택해 주세요.");
        return;
      }
      if (!window.confirm("발송일과 방법을 기록하고 이 Rev의 가격·원가표 근거를 잠글까요?"))
        return;
    } else {
      const n = window.prompt("수정 이유 / 네고 내용", "");
      if (!n?.trim()) return;
      note = n.trim();
    }
    setBusy(true);
    try {
      const r = await send("/api/quotations/" + id, {
        action,
        version_id: version,
        revision: data.revision,
        note,
        source,
        date: dispatchDate,
        method: dispatchMethod,
      });
      setSource("");
      await load(r.version_id, "");
      if (action === "revise") {
        setCompare({ version: data.version.version_no, document: doc });
      }
      setMessage(
        action === "sent"
          ? "발송본으로 기록했습니다."
          : "이전 견적과 첨부를 복사한 수정본을 만들었습니다.",
      );
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function search() {
    try {
      const j = await json(
        "/api/quotations/costings?q=" + encodeURIComponent(costSearch),
      );
      setCostings(j.rows || []);
    } catch (e: any) {
      setMessage(e.message);
    }
  }
  async function importCosting(cid: string, target = costTarget) {
    const previous = doc.lines.find((entry) => entry.id === target);
    if (previous && Object.keys(previous.cost?.adjustments || {}).length &&
        !window.confirm("이 행의 조정 단가를 새 Costing 원가로 교체할까요? 기존 오퍼가는 유지됩니다.")) return;
    setBusy(true);
    setMessage("");
    try {
      const j = await json(
        "/api/quotations/costings?id=" + encodeURIComponent(cid),
      );
      if (doc.header.currency !== "USD")
        throw new Error(
          "Costing 오퍼는 USD입니다. 견적 통화를 USD로 확인한 후 추가해 주세요.",
        );
      const copy = j.line as QuoteLine;
      setDoc((d) => ({
        ...d,
        lines: target ? d.lines.map((entry) => entry.id === target
          ? { ...entry, cost: copy.cost, internal: copy.internal, image_url: copy.image_url || entry.image_url,
              costing_id: cid, cost_request: { source: "costing" as const, id: cid } }
          : entry) : [...d.lines.filter((l) => l.style_no.trim()), { ...copy, cost_request: { source: "costing" as const, id: cid } }],
      }));
      setCostTarget("");
      setDirty(true);
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function importDevelopment(entry: QuoteLine) {
    if (!entry.style_no.trim()) { setMessage("먼저 JM Style No를 입력해 주세요."); return; }
    setBusy(true);
    try {
      const copy = await quoteRequest("/api/quotations/pricing?development=" + encodeURIComponent(entry.style_no));
      setDoc((current) => ({ ...current, lines: current.lines.map((l) => l.id === entry.id ? {
        ...l, cost: copy.cost, image_url: copy.image_url, spec: l.spec || copy.spec,
        costing_id: null, cost_request: { source: "development", id: entry.style_no.trim() },
      } : l) }));
      setDirty(true);
    } catch (e: any) { setMessage(e.message); }
    finally { setBusy(false); }
  }
  async function lastOffer(line: QuoteLine, buyerItem = false) {
    const buyer = doc.header.buyer_id;
    const style = buyerItem ? line.buyer_item_no : line.style_no;
    if (!buyer || !style?.trim()) { setMessage("바이어와 조회할 품번을 입력해 주세요."); return; }
    try {
      const response = await quoteRequest("/api/quotations/pricing?" + new URLSearchParams({
        buyer, style, ...(buyerItem ? { buyer_item: "1" } : {}),
      }));
      setHistory((current) => ({ ...current, [line.id]: response.rows }));
      if (response.truncated) setMessage("최근 발송 가격 500행에서 조회했습니다.");
    } catch (e: any) { setMessage(e.message); }
  }
  async function compareWith(compareId: string) {
    if (!compareId) { setCompare(null); return; }
    try {
      const old = await quoteRequest("/api/quotations/" + id + "?version_id=" + compareId);
      setCompare({ version: old.version.version_no, document: withDetails(old.document) });
    } catch (e: any) { setMessage(e.message); }
  }
  async function saveSettings(inherit = false) {
    try {
      const result = await quoteRequest("/api/quotations/pricing", {
        buyer: settingsBuyer, policy: settings, inherit,
      }, "PUT");
      setSettings(result.policy);
      setMessage("견적 기본값을 저장했습니다.");
    } catch (e: any) { setMessage(e.message); }
  }
  const policy = doc.pricing || DEFAULT_QUOTE_POLICY;
  const duplicateCosts = sharedCostWarnings(doc.lines);
  const comparison = compare ? compareQuotes(compare.document, doc) : [];
  function priceInfo(entry: QuoteLine, tier?: QuoteLine["tiers"][number]) {
    if (doc.dispatch) return (tier ? tier.metrics : entry.metrics) ?? null;
    if (!entry.cost || doc.header.currency !== "USD") return null;
    return quotePrice(packCost(entry.cost, tier), entry.cost.currency, tier ? tier.offer_price : entry.offer_price, policy);
  }
  function addPackPrices(entry: QuoteLine, index: number) {
    const fresh = [3, 4, 5, 6].flatMap((pcs) => [1000, 3000, 5000].flatMap((qty) => {
      if (entry.tiers.some((tier) => tier.pcs_per_pkg === pcs && tier.qty === qty && !tier.pack_contents && !tier.ship_from)) return [];
      return [{ id: crypto.randomUUID(), pcs_per_pkg: pcs, qty, offer_price: null, ship_from: "", remarks: "" }];
    }));
    if (entry.tiers.length + fresh.length > 50) { setMessage("한 라인의 수량별 가격은 최대 50개입니다."); return; }
    change((d) => { d.lines[index].tiers.push(...fresh); });
  }
  async function filesUpload(l: QuoteLine, files: FileList | null) {
    if (!id || !files?.length) return;
    if (dirty) {
      setMessage("가격 변경을 먼저 저장한 후 파일을 올려 주세요.");
      return;
    }
    setBusy(true);
    try {
      let revision = data.revision;
      for (const file of Array.from(files)) {
        const base = { version_id: version, revision, line_id: l.id };
        const sign = await send("/api/quotations/" + id + "/files", {
          ...base,
          action: "sign",
          file: { name: file.name, size: file.size },
        });
        const upload = await createSupabaseBrowserClient()
          .storage.from(sign.bucket)
          .uploadToSignedUrl(sign.path, sign.token, file, {
            contentType: file.type || "application/octet-stream",
          });
        if (upload.error) throw upload.error;
        const r = await send("/api/quotations/" + id + "/files", {
          ...base,
          action: "finalize",
          file: { name: file.name, size: file.size, path: sign.path },
        });
        revision = r.revision;
      }
      await load(version, source);
      setMessage("첨부를 버전별로 보관했습니다.");
    } catch (e: any) {
      setMessage(
        e.message + " 이미 등록된 파일은 보존됩니다. Reload 후 확인해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function removeFile(f: any) {
    if (!id || dirty) return;
    if (
      !window.confirm(
        "이 DRAFT의 첨부에서 제외하시겠습니까? 과거 버전의 파일은 유지됩니다.",
      )
    )
      return;
    setBusy(true);
    try {
      await send("/api/quotations/" + id + "/files", {
        action: "remove",
        version_id: version,
        revision: data.revision,
        line_id: f.quotation_line_id,
        file_id: f.id,
      });
      await load(version, source);
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  function output(kind: "pdf" | "excel", allowDraft = false) {
    try {
      assertQuoteReady(doc);
      if (dirty) throw new Error("저장 후 출력해 주세요.");
      if (data?.version.status === "DRAFT" && !allowDraft) {
        setDraftOutput(kind);
        return;
      }
      window.open(
        (kind === "pdf" ? "/quotations/" : "/api/quotations/") +
          id +
          "/" +
          kind +
          "?version_id=" +
          version,
        "_blank",
        "noopener,noreferrer",
      );
    } catch (e: any) {
      setMessage(e.message);
    }
  }
  return (
    <main className="mx-auto max-w-7xl space-y-4 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            {id ? data?.quotation.quotation_no || "Quotation" : "New Quotation"}
          </h1>
          {draftNote && <p className="text-sm text-slate-600">{draftNote}</p>}
          <p className="text-sm text-muted-foreground">
            {data?.quotation.archived_at
              ? "보관된 견적 · 조회 전용"
              : "바이어용 오퍼 · 버전별 가격 보존"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {id && data?.canPurge && (
            <QuotationPurgeDialog
              id={id}
              quotationNo={data.quotation.quotation_no}
              disabled={busy || dirty}
              onDeleted={() => router.push("/quotations")}
            />
          )}
          <button
            className="rounded border px-3 py-2"
            onClick={() => {
              if (
                !dirty ||
                window.confirm("저장하지 않은 변경을 버리시겠습니까?")
              )
                {discardDraft();router.push("/quotations");}
            }}
          >
            Back
          </button>
          {id && (
            <button
              className="rounded border px-3 py-2"
              disabled={busy}
              onClick={() => {
                if (
                  !dirty ||
                  window.confirm("변경을 버리고 다시 불러오시겠습니까?")
                )
                  {discardDraft();void load();}
              }}
            >
              Reload
            </button>
          )}
        </div>
      </div>
      {message && (
        <p role="status" className="rounded border bg-muted/30 p-3 text-sm">
          {message}
        </p>
      )}
      <Dialog open={draftOutput !== null} onOpenChange={(open) => { if (!open) setDraftOutput(null); }}>
        <DialogContent onCloseAutoFocus={(event) => {
          if (dispatchFields.current?.dataset.focusAfterPrompt === "true") {
            event.preventDefault();
            delete dispatchFields.current.dataset.focusAfterPrompt;
            dispatchFields.current.focus();
          }
        }}>
          <DialogHeader>
            <DialogTitle>이 Rev를 발송 처리하시겠습니까?</DialogTitle>
            <DialogDescription>
              미발송 출력물에는 DRAFT가 표시됩니다. 바이어에게 보낸 견적은 발송 처리해야 마지막 오퍼가 이력에 기록됩니다.
              {!editable && " 발송 처리는 견적 편집 권한이 있는 담당자가 할 수 있습니다."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button type="button" className="rounded border px-3 py-2 text-sm" onClick={() => {
              if (draftOutput) output(draftOutput, true);
              setDraftOutput(null);
            }}>DRAFT로 출력</button>
            {editable && (
              <button type="button" className="rounded bg-blue-600 px-3 py-2 text-sm text-white" onClick={() => {
                if (dispatchFields.current) dispatchFields.current.dataset.focusAfterPrompt = "true";
                setDraftOutput(null);
              }}>발송 처리로 이동</button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {id && data && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="rounded border bg-background p-2 text-sm"
            value={version}
            disabled={busy}
            onChange={(e) => {
              if (
                dirty &&
                !window.confirm("변경을 버리고 버전을 바꾸시겠습니까?")
              )
                return;
              discardDraft();
              setSource("");
              void load(e.target.value, "");
            }}
          >
            {data.versions.map((v: any) => (
              <option key={v.id} value={v.id}>
                v{v.version_no} ({v.status})
              </option>
            ))}
          </select>
          <button
            className="rounded border px-3 py-2 text-sm"
            disabled={
              busy || dirty || !data.canCreate || !!data.quotation.archived_at || data.versions[0]?.id !== version
            }
            onClick={() => void action("revise")}
          >
            수정본 만들기
          </button>
          <MenuExport><button
            className="rounded border px-3 py-2 text-sm"
            disabled={busy || dirty}
            onClick={() => output("pdf")}
          >
            PDF / Print
          </button></MenuExport>
          <MenuExport><button
            className="rounded border px-3 py-2 text-sm"
            disabled={busy || dirty}
            onClick={() => output("excel")}
          >
            Excel (XLSX)
          </button></MenuExport>
        </div>
      )}
      {data?.versions?.length > 1 && <section className="space-y-2 rounded border p-4">
        <label className="text-sm">Compare / Diff{" "}
          <select className="rounded border p-2" defaultValue="" onChange={(e) => void compareWith(e.target.value)}>
            <option value="">비교할 Rev 선택</option>
            {data.versions.filter((v: any) => v.id !== version).map((v: any) => <option key={v.id} value={v.id}>Rev {v.version_no}</option>)}
          </select>
        </label>
        {compare && <div className="text-sm">
          <p>Rev {compare.version} → Rev {data.version.version_no}</p>
          <p>원가표 근거 {(compare.document.evidence || []).map((n) => "#" + n).join(", ") || "—"} → {(doc.evidence || []).map((n) => "#" + n).join(", ") || "—"}</p>
          {comparison.length ? <ul className="list-disc pl-5">{comparison.map((row, index) => <li key={index}>{row}</li>)}</ul> : <p>변경 없음</p>}
        </div>}
      </section>}
      {admin && <details className="space-y-2 rounded border p-4">
        <summary className="font-medium">견적 가격 설정</summary>
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="text-sm">적용 범위
            <select className={cls} value={settingsBuyer} onChange={(e) => setSettingsBuyer(e.target.value)}>
              <option value="">회사 기본값</option>
              {buyers.map((buyer) => <option key={buyer.id} value={buyer.id}>{buyer.name}</option>)}
            </select>
          </label>
          {([["fx","CNY / USD"],["target","목표 배수"],["floor","빨간색 기준"]] as const).map(([key, label]) => <label className="text-sm" key={key}>{label}
            <input className={cls} type="number" step="any" min="0" value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: Number(e.target.value) })} />
          </label>)}
        </div>
        <div className="flex gap-2">
          <button className="rounded border px-3 py-2" onClick={() => void saveSettings()}>기본값 저장</button>
          {settingsBuyer && <button className="rounded border px-3 py-2" onClick={() => void saveSettings(true)}>회사 기본값 사용</button>}
        </div>
      </details>}
      {id && data && <CostEvidence id={id} today={today()} selected={doc.evidence || []}
        editable={editable && !busy} canUpload={canEdit && !data.quotation.archived_at}
        onSelect={(numbers) => change((d) => { d.evidence = numbers; })} />}
      {data?.version && (
        <p className="text-xs text-muted-foreground">
          수정 이유: {data.version.change_note || "최초 견적"} · 발송 기록:{" "}
          {data.version.sent_at
            ? doc.dispatch ? doc.dispatch.date + " · " + (doc.dispatch.method === "EMAIL" ? "메일" : "WeChat") : new Date(data.version.sent_at).toLocaleString("ko-KR", {
                timeZone: "Asia/Seoul",
              })
            : "미발송"}
        </p>
      )}
      {(data?.legacy || doc.requires_review) && (
        <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            기존 견적 자료입니다. 가격 출처와 단위를 확인해 주세요. 발송본의
            변경은 수정본에서 진행합니다.
          </p>
          <select
            className="rounded border bg-white p-2"
            value={source || data.sources[0]?.key || ""}
            disabled={busy || dirty}
            onChange={(e) => {
              setSource(e.target.value);
              void load(version, e.target.value);
            }}
          >
            {data.sources.map((s: any) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          {doc.requires_review && (
            <label className="ml-3">
              <input
                type="checkbox"
                checked={ack}
                onChange={(e) => setAck(e.target.checked)}
              />{" "}
              표시된 가격 출처·통화·단위를 확인했습니다.
            </label>
          )}
        </div>
      )}
      <fieldset disabled={!editable || busy} className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-end gap-3 rounded border p-4 text-sm">
          <label>CNY / USD<input className={cls} type="number" min="0" step="any" value={policy.fx}
            onChange={(e) => change((d) => { d.pricing = { ...policy, fx: Number(e.target.value) }; })} /></label>
          <div className="pb-2">목표 x{policy.target} ({((1 - 1 / policy.target) * 100).toFixed(2)}%) · 빨간색 x{policy.floor} 이하</div>
          <button type="button" className="rounded border px-3 py-2" onClick={() => {
            void quoteRequest("/api/quotations/pricing?buyer=" + (doc.header.buyer_id || ""))
              .then((r) => { setPricingRefresh(true); change((d) => { d.pricing = r.policy; }); })
              .catch((e) => setMessage(e.message));
          }}>바이어 기본값 적용</button>
        </div>
        <div className="grid gap-3 rounded border p-4 md:grid-cols-3">
          <label className="text-sm">
            Buyer
            <select
              className={cls}
              value={doc.header.buyer_id || ""}
              onChange={(e) => {
                const buyer = e.target.value || null;
                change((d) => {
                  d.header.buyer_id = buyer;
                  if(!id) delete d.pricing;
                  const b = buyers.find((b) => b.id === buyer);
                  d.header.buyer_name = b?.name || "";
                });
                if (id) {
                  void quoteRequest("/api/quotations/pricing?buyer=" + (buyer || ""))
                    .then((r) => setDoc((current) => current.header.buyer_id === buyer ? { ...current, pricing: r.policy } : current))
                    .catch((error) => setMessage(error.message));
                }
              }}
            >
              <option value="">바이어 선택</option>
              {buyers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </label>
          {[
            ["subject", "제목"],
            ["brand", "Brand"],
            ["incoterm", "조건 / Incoterm"],
            ["contact", "바이어용 JM 연락처"],
            ["payment_terms", "결제 조건"],
            ["lead_time", "리드타임"],
            ["remarks", "비고"],
          ].map(([key, label]) => (
            <label key={key} className="text-sm">
              {label}
              <input
                className={cls}
                value={(doc.header as any)[key] ?? ""}
                onChange={(e) =>
                  change((d) => {
                    (d.header as any)[key] = e.target.value;
                  })
                }
              />
            </label>
          ))}
          <label className="text-sm">
            견적 통화
            <select
              className={cls}
              value={doc.header.currency}
              onChange={(e) => {
                if (
                  doc.lines.some((l) => l.offer_price != null) &&
                  !window.confirm(
                    "단가가 자동 환산되지 않습니다. 새 통화에 맞게 단가를 확인하시겠습니까?",
                  )
                )
                  return;
                setCurrencyConfirm(true);
                change((d) => {
                  d.header.currency = e.target.value;
                });
              }}
            >
              {[
                "USD",
                "CNY",
                "EUR",
                "GBP",
                "JPY",
                "KRW",
                "HKD",
                "AUD",
                "CAD",
              ].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {[
            ["quotation_date", "견적 날짜"],
            ["received_at", "요청 받은 날짜"],
            ["valid_until", "유효 기한 (기본 6개월)"],
          ].map(([key, label]) => (
            <label key={key} className="text-sm">
              {label}
              <input
                type="date"
                className={cls}
                value={(doc.header as any)[key]}
                onBlur={() => {
                  if (key === "valid_until" && !doc.header.valid_until && doc.header.quotation_date)
                    change((d) => { d.header.valid_until = defaultQuoteExpiry(d.header.quotation_date); });
                }}
                onChange={(e) =>
                  change((d) => {
                    (d.header as any)[key] = e.target.value;
                    if (key === "quotation_date")
                      d.header.valid_until = defaultQuoteExpiry(e.target.value);
                  })
                }
              />
            </label>
          ))}
        </div>
        <div className="rounded border p-3">
          <p className="text-sm">
            Costing 원가를 새 행에 추가하거나 기존 행에 복사합니다.
          </p>
          <div className="mt-2 flex gap-2">
            <select className="rounded border px-2 text-sm" aria-label="Costing 적용 행" value={costTarget} onChange={(e) => setCostTarget(e.target.value)}>
              <option value="">새 행 추가</option>
              {doc.lines.filter((l) => l.style_no).map((l) => <option key={l.id} value={l.id}>{l.style_no}</option>)}
            </select>
            <input
              className={cls}
              placeholder="Style No 검색"
              value={costSearch}
              onChange={(e) => setCostSearch(e.target.value)}
            />
            <button
              className="shrink-0 rounded border px-3"
              onClick={() => void search()}
            >
              Costing 검색
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {costings.map((c) => (
              <button
                key={c.id}
                className="rounded border px-2 py-1 text-sm"
                onClick={() => void importCosting(c.id)}
              >
                {c.style_no} · v{c.version} · USD{" "}
                {c.offer_usd ?? c.offer_price_usd ?? "미입력"} 추가
              </button>
            ))}
          </div>
        </div>
        {doc.lines.map((l, i) => {
          const photo = quotationLinePhoto(l, data?.files || []);
          const cost = l.cost;
          const items = cost?.items;
          const photoUrl = photo?.url || (photo?.file && id
            ? quotationAttachmentImageUrl(id, version, photo.file.id) : "");
          const matrix=l.tiers.some(t=>t.pcs_per_pkg);
          const blank=!l.style_no && !l.cost && !l.costing_id && !l.buyer_item_no && !l.mold_rmb && !l.mold_usd && !photoUrl &&
            l.offer_price==null && l.target_price==null && !l.tiers.some(t=>t.offer_price!=null||t.cost_override!=null);
          const savedLine = data?.revision > 0 && data.document.lines.some((entry: QuoteLine) => entry.id === l.id);
          return (
          <section key={l.id} className="space-y-3 rounded border p-4">
            <div className="flex justify-between gap-4">
              <div className="flex items-center gap-3">
                {photoUrl ? (
                  <a href={photoUrl} target="_blank" rel="noreferrer" aria-label={l.style_no + " 제품 사진 확대"}
                    className="block h-24 w-24 shrink-0 overflow-hidden rounded border bg-white">
                    <img src={photoUrl} alt={l.style_no + " 제품 사진"} loading="lazy" className="h-full w-full object-contain" />
                  </a>
                ) : (
                  <span className="grid h-24 w-24 shrink-0 place-items-center rounded border bg-muted/30 text-xs text-muted-foreground">사진 없음</span>
                )}
                <div className="space-y-1">
                  <h2 className="font-medium">Line {i + 1}{l.style_no && " · " + l.style_no}</h2>
                  {editable && !photoUrl && savedLine && (
                    <label className="block max-w-56 text-xs">
                      제품 사진 추가
                      <input type="file" accept=".png,.jpg,.jpeg" disabled={busy || dirty}
                        className="mt-1 block w-full" onChange={(event) => {
                          void filesUpload(l, event.target.files);
                          event.target.value = "";
                        }} />
                    </label>
                  )}
                  {editable && !photoUrl && !savedLine && (
                    <p className="text-xs text-muted-foreground">견적 저장 후 사진을 추가할 수 있습니다.</p>
                  )}
                </div>
              </div>
              <button type="button" className="ml-auto rounded border px-3 text-sm" disabled={doc.lines.length>=100}
                onClick={()=>{
                  const copied=copyLine(l);
                  change(d=>{d.lines.splice(i+1,0,copied);});
                  requestAnimationFrame(()=>document.getElementById("style-"+copied.id)?.focus());
                }}>이 행 복사</button>
              <button
                className="text-sm text-red-700"
                onClick={() =>
                  change((d) => {
                    d.lines = d.lines.filter((x) => x.id !== l.id);
                  })
                }
              >
                행 제거
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-6">
              {[
                ["style_no", "Style No", "text"],
                ["buyer_item_no", "바이어 품번", "text"],
                ["description", "Description", "text"],
                ["spec", "스펙 / 옵션", "text"],
                ["material", "Material / 재질", "text"],
                ["qty", "Qty", "number"],
                ["unit", "단위", "text"],
                ["mold_rmb", "내부 금형비 (RMB · 일회성)", "number"],
                ["mold_usd", "바이어 금형비 (USD · 미정 시 비고에 Mold required)", "number"],
                ...(matrix ? [] : [["offer_price", "최종 오퍼 / " + l.unit, "number"],
                ["target_price", "바이어 타깃가", "number"]]),
              ].map(([key, label, type]) => (
                <label key={key} className="text-sm">
                  {label}
                  <input
                    type={type}
                    min={type === "number" ? 0 : undefined}
                    step="any"
                    className={cls}
                    id={key==="style_no"?"style-"+l.id:undefined}
                    value={(l as any)[key] ?? ""}
                    onChange={(e) => {
                      const next = e.target.value;
                      change((d) => {
                        if (key === "style_no" && d.lines[i].style_no.trim().toUpperCase() !== next.trim().toUpperCase())
                          delete d.lines[i].image_url;
                        (d.lines[i] as any)[key] =
                          type === "number"
                            ? next === ""
                              ? null
                              : Number(next)
                            : next;
                      });
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {!matrix && <PriceIndicator result={priceInfo(l)} />}
              {!matrix && l.offer_price == null && priceInfo(l)?.target != null && <button type="button" className="underline" onClick={() => {
                change((d) => { d.lines[i].offer_price = priceInfo(l)!.target; });
              }}>목표가를 오퍼에 입력</button>}
              {duplicateCosts.has(l.id) && <span className="rounded bg-amber-100 px-2 py-1 text-amber-900">같은 원가 다른 가격</span>}
              <button type="button" className="underline" onClick={() => void lastOffer(l)}>JM 스타일 마지막 오퍼</button>
              {l.buyer_item_no && <button type="button" className="underline" onClick={() => void lastOffer(l, true)}>바이어 품번 마지막 오퍼</button>}
            </div>
            {history[l.id] && <ul className="space-y-1 border-l pl-3 text-sm">
              {history[l.id].length ? history[l.id].map((row, index) => <li key={index}>
                {row.sent_date} · {row.quotation_no} Rev {row.version_no} · {row.pcs_per_pkg ? row.pcs_per_pkg + " PCS/PKG · " : ""}
                MOQ {row.moq} {row.unit} · {row.currency} {row.offer_price}
              </li>) : <li>발송 오퍼 이력 없음</li>}
            </ul>}
            {data?.version.previous_version_id && <label className="block text-sm">바이어 할인 요청 내용
              <input className={cls} value={l.discount_reason || ""} onChange={(e) => change((d) => { d.lines[i].discount_reason = e.target.value; })} />
            </label>}
            <label className="block text-sm">
              행 비고
              <input
                className={cls}
                value={l.remarks}
                onChange={(e) =>
                  change((d) => {
                    d.lines[i].remarks = e.target.value;
                  })
                }
              />
            </label>
            {!matrix && <p className="text-sm font-medium">
              금액: {doc.header.currency}{" "}
              {(l.qty * (l.offer_price || 0)).toFixed(2)}
            </p>}
            {editable && l.costing_id && <button type="button" disabled={busy}
              className="rounded border px-3 py-2 text-sm" onClick={() => void importCosting(l.costing_id!, l.id)}>
              Costing 사진·원가 다시 불러오기
            </button>}
            {cost && items?.length ? (
              <div className="space-y-2 rounded-lg border bg-slate-50 p-3 text-sm text-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>견적용 원가 명세 · {cost.currency} / pc</strong>
                  <span>원본 {costingTotal(items)} → <b>견적 원가 {cost.unit}</b></span>
                </div>
                <p className="text-xs text-slate-600">조정 단가를 비우면 원본 단가를 사용합니다. 원본 Costing과 오퍼가는 유지됩니다.</p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] bg-white text-right tabular-nums">
                    <thead className="bg-slate-100"><tr>
                      <th className="p-2 text-left">구분</th><th className="p-2 text-left">항목 / 규격</th>
                      <th className="p-2">수량</th><th className="p-2">원본 단가</th>
                      <th className="w-32 p-2">조정 단가</th><th className="p-2">적용 금액</th>
                    </tr></thead>
                    <tbody>{items.map((item) => {
                      const adjusted = cost.adjustments?.[item.id];
                      return <tr key={item.id} className={adjusted == null ? "border-t" : "border-t bg-amber-50"}>
                        <td className="p-2 text-left">{item.kind}</td>
                        <td className="p-2 text-left">{item.name} {item.spec}
                          <div className="text-xs text-slate-500">{[item.supplier, item.note].filter(Boolean).join(" · ")}</div>
                        </td>
                        <td className="p-2">{item.qty}</td><td className="p-2">{item.unit}</td>
                        <td className="p-2"><input className={cls + " text-right"} aria-label={item.name + " 조정 단가"}
                          type="number" min="0" step="any" placeholder={String(item.unit)} value={adjusted ?? ""}
                          onChange={(e) => {
                            const input = e.target.value;
                            if (Number(input) < 0 || Number(input) > 1e9) return;
                            change((d) => {
                              const current = d.lines[i].cost!;
                              const next = { ...current.adjustments };
                              if (input === "") delete next[item.id];
                              else next[item.id] = Number(input);
                              d.lines[i].cost = adjustCosting(current, next);
                            });
                          }} /></td>
                        <td className="p-2 font-medium">{costingTotal([item], cost.adjustments)}</td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div>
                {l.internal.costing_snapshot?.remarks && <p>Costing 메모 · {l.internal.costing_snapshot.remarks}</p>}
                {l.tiers.some(t => t.cost_override != null) && <p className="text-amber-800">보정 원가가 있는 MOQ는 보정 금액을 우선 적용합니다.</p>}
              </div>
            ) : l.costing_id ? <p className="text-sm text-amber-800">상세 원가가 없습니다. Costing에서 원가를 확인하고 다시 불러와 주세요.</p> : null}
            <details className="text-sm" open={matrix && !l.cost ? true : undefined}>
              <summary>내부 원가 근거 · {l.cost ? l.cost.currency + " " + l.cost.unit : "미입력"}</summary>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <button type="button" className="rounded border px-3 py-2" onClick={() => void importDevelopment(l)}>PD 원가 복사</button>
                <button type="button" className="rounded border px-3 py-2" onClick={() => change((d) => {
                  d.lines[i].cost = { source: "direct", currency: l.cost?.currency || "CNY", unit: l.cost?.unit ?? 0, packaging: l.cost?.packaging || (l.tiers.some(t=>t.packaging_cost)?"excluded":"unknown") };
                  d.lines[i].costing_id = null;
                  delete d.lines[i].cost_request;
                })}>직접 입력</button>
                {l.cost && <>
                  <label>개당 원가<input className={cls} type="number" step="any" min="0" value={l.cost.unit}
                    disabled={l.cost.source !== "direct"} onChange={(e) => change((d) => { d.lines[i].cost!.unit = Number(e.target.value); })} /></label>
                  {l.cost.source === "direct" && <label>원가 통화<select className={cls} value={l.cost.currency} onChange={(e) => change((d) => {
                    d.lines[i].cost!.currency = e.target.value === "USD" ? "USD" : "CNY";
                  })}><option>CNY</option><option>USD</option></select></label>}
                  <label>기준 원가의 포장비<select className={cls} value={l.cost.packaging} onChange={(e) => change((d) => {
                    d.lines[i].cost!.packaging = e.target.value as "included" | "excluded" | "unknown";
                  })}><option value="unknown">미확인</option><option value="included">포장 포함</option><option value="excluded">포장 제외</option></select></label>
                </>}
              </div>
              <p>
                Costing: {l.costing_id || "직접 입력"} · 원가 버전:{" "}
                {l.internal.costing_snapshot?.version ??
                  l.internal.legacy_snapshot?.costing_version ??
                  "—"}
              </p>
              <p>
                환율:{" "}
                {l.internal.costing_snapshot?.fx_cny_per_usd ??
                  l.internal.legacy_snapshot?.fx_cny_per_usd ??
                  "—"}{" "}
                · 마진:{" "}
                {l.internal.costing_snapshot?.target_margin_pct ??
                  l.internal.costing_snapshot?.margin_pct ??
                  "—"}
              </p>
            </details>
            {editable && <PackTools line={l} storageKey={userId?"jm-packs:"+userId:""} currency={doc.header.currency}
              remaining={100-doc.lines.length+(blank?1:0)}
              apply={(tiers,unit)=>change(d=>{d.lines[i].tiers=tiers;d.lines[i].unit=unit;})}
              insert={rows=>change(d=>{d.lines.splice(blank?i:i+1,blank?1:0,...rows);})}/>}
            <details className="space-y-2" open={l.tiers.length > 0 || undefined}>
              <summary className="text-sm font-medium">수량별 오퍼 / 팩 × MOQ ({doc.header.currency})</summary>
              {matrix && <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead><tr><th className="border p-2 text-left">PCS / PKG</th>
                    {[...new Set(l.tiers.filter((t) => t.pcs_per_pkg).map((t) => t.qty))].sort((a, b) => a - b)
                      .map((qty) => <th key={qty} className="border p-2">MOQ {qty} pkg</th>)}
                  </tr></thead>
                  <tbody>{[...new Set(l.tiers.flatMap((t) => t.pcs_per_pkg ? [t.pcs_per_pkg] : []))].sort((a, b) => a - b).map((pcs) => (
                    <tr key={pcs}><th className="border p-2 text-left">{pcs}</th>
                      {[...new Set(l.tiers.filter((t) => t.pcs_per_pkg).map((t) => t.qty))].sort((a, b) => a - b).map((qty) => (
                        <td key={qty} className="border p-2">
                          {l.tiers.filter((t) => t.pcs_per_pkg === pcs && t.qty === qty).map((t) => (
                            <div key={t.id} className="flex flex-wrap items-center gap-2">
                              {(t.pack_contents || t.ship_from) && <span>{[t.pack_contents, t.ship_from].filter(Boolean).join(" · ")}</span>}
                              <input aria-label={[l.style_no,pcs+"PC",t.pack_contents,t.ship_from,qty,"오퍼"].join(" ")}
                                className="w-28 rounded border p-2 text-right tabular-nums" type="number" min="0" step="any"
                                value={t.offer_price??""} onChange={e=>{
                                  const value=e.target.value;
                                  change(d=>{d.lines[i].tiers.find(x=>x.id===t.id)!.offer_price=value===""?null:Number(value);});
                                }}/>
                              <span className="text-xs text-slate-600">팩 원가 {l.cost?.currency} {packCost(l.cost,t)??"—"}</span>
                              <PriceIndicator result={priceInfo(l, t)} />
                            </div>
                          ))}
                        </td>
                      ))}
                    </tr>
                  ))}</tbody>
                </table>
              </div>}
              {matrix && <p className="text-xs text-slate-600">팩 원가 = 개당 원가 × PCS + 포장비 + 추가 부자재 원가 ({l.cost?.currency||"CNY"}). 보정 원가가 있으면 그 값을 사용합니다. 금형비는 별도입니다.</p>}
              {l.tiers.map((t, j) => (
                <div key={t.id} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {[
                    ["qty", "MOQ", "number"],
                    ["pcs_per_pkg", "PCS / PKG", "number"],
                    ["pack_contents", "팩 구성 / 옵션", "text"],
                    ...(t.pcs_per_pkg ? [["packaging_cost", "팩 포장비", "number"], ["accessory_cost", "추가 부자재 원가 / 팩", "number"], ["cost_override", "팩 보정 원가", "number"]] : []),
                    ["offer_price", "최종 단가", "number"],
                    ["ship_from", "선적지", "text"],
                    ["remarks", "비고", "text"],
                  ].map(([key, label, type]) => (
                    <label key={key} className="text-xs text-slate-600">{label}<input
                      aria-label={label}
                      placeholder={label}
                      type={type}
                      min="0"
                      step="any"
                      className={cls}
                      value={(t as any)[key] ?? ""}
                      onChange={(e) =>
                        change((d) => {
                          (d.lines[i].tiers[j] as any)[key] =
                            type === "number"
                              ? e.target.value === ""
                                ? null
                                : Number(e.target.value)
                              : e.target.value;
                        })
                      }
                    /></label>
                  ))}
                  <button
                    className="rounded border text-sm"
                    onClick={() =>
                      change((d) => {
                        d.lines[i].tiers.splice(j, 1);
                      })
                    }
                  >
                    MOQ 제거
                  </button>
                  <div className="text-sm"><PriceIndicator result={priceInfo(l, t)} /></div>
                </div>
              ))}
              <button
                className="rounded border px-3 py-1 text-sm"
                onClick={() =>
                  change((d) => {
                    d.lines[i].tiers.push({
                      id: crypto.randomUUID(),
                      qty: 1000,
                      offer_price: null,
                      ship_from: "",
                      remarks: "",
                    });
                  })
                }
              >
                MOQ 추가
              </button>
              <button type="button" className="ml-2 rounded border px-3 py-1 text-sm" onClick={() => addPackPrices(l, i)}>
                3/4/5/6 PCS × 1K/3K/5K 추가
              </button>
            </details>
          </section>
          );
        })}
        <button
          className="rounded border px-3 py-2 text-sm"
          onClick={() =>
            change((d) => {
              d.lines.push(line());
            })
          }
        >
          Style 행 추가
        </button>
      </fieldset>
      {id &&
        data &&
        doc.lines.map((l) => (
          <div key={l.id} className="space-y-2 rounded border p-3">
            <p className="text-sm font-medium">{l.style_no} · 버전 첨부</p>
            {data.files
              .filter((f: any) => f.quotation_line_id === l.id)
              .map((f: any) => (
                <div key={f.id} className="flex gap-3 text-sm">
                  <a
                    className="text-blue-700 underline"
                    target="_blank"
                    rel="noreferrer"
                    href={
                      "/api/quotations/" +
                      id +
                      "/files?version_id=" +
                      version +
                      "&file_id=" +
                      f.id +
                      "&download=1"
                    }
                  >
                    {f.file_name}
                  </a>
                  {editable && (
                    <button
                      disabled={busy || dirty}
                      onClick={() => void removeFile(f)}
                    >
                      이 DRAFT에서 제외
                    </button>
                  )}
                </div>
              ))}
            {editable && (
              <input
                type="file"
                multiple
                disabled={
                  busy ||
                  dirty ||
                  data.revision === 0 ||
                  !data.document.lines.some((x: QuoteLine) => x.id === l.id)
                }
                onChange={(e) => {
                  void filesUpload(l, e.target.files);
                  e.target.value = "";
                }}
              />
            )}
            <p className="text-xs text-muted-foreground">
              행당 최대 10개 · 파일당 10MB · 먼저 견적을 저장해 주세요.
            </p>
          </div>
        ))}
      <div className="flex flex-wrap items-center gap-3">
        <button
          className="rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50"
          disabled={busy || !editable}
          onClick={() => void save()}
        >
          {busy ? "처리 중…" : "견적 전체 저장"}
        </button>
        {id && editable && (
          <>
          <label className="text-sm">발송일
            <input className={cls} type="date" value={dispatchDate} onChange={(e) => setDispatchDate(e.target.value)} />
          </label>
          <label className="text-sm">발송 방법
            <select ref={dispatchFields} className={cls} value={dispatchMethod} onChange={(e) => setDispatchMethod(e.target.value)}>
              <option value="">선택</option><option value="EMAIL">메일</option><option value="WECHAT">WeChat</option>
            </select>
          </label>
          <button
            className="rounded border px-3 py-2 text-sm disabled:opacity-50"
            disabled={busy || dirty || !data?.revision || !dispatchDate || !dispatchMethod}
            onClick={() => void action("sent")}
          >
            발송 처리
          </button>
          </>
        )}
        <span className="text-sm text-muted-foreground">
          {dirty
            ? draftNote || "저장하지 않은 변경이 있습니다."
            : !editable
              ? "발송/확정본 또는 보관된 견적은 조회 전용입니다."
              : "저장된 같은 가격으로 화면·PDF·Excel을 표시합니다."}
        </span>
      </div>
    </main>
  );
}
