import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { quoteActor, quoteFailure, quoteJson, db, checkDb, QuoteError } from "@/lib/generalQuoteServer";
import { quoteDate, UUID } from "@/lib/generalQuoteRules";

export const dynamic = "force-dynamic";
const bucket = "quotation-cost-evidence";

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    await quoteActor();
    if (!UUID.test(params.id)) throw new QuoteError("견적 ID를 확인해 주세요.");
    const num = new URL(req.url).searchParams.get("download");
    if (num) {
      if (!/^\d{1,9}$/.test(num)) throw new QuoteError("원가표 순번을 확인해 주세요.");
      const file = checkDb(await db.from("quotation_cost_evidence").select("file_path,file_name")
        .eq("quotation_id", params.id).eq("file_no", Number(num)).maybeSingle());
      if (!file) throw new QuoteError("원가표가 없습니다.", 404);
      const result = checkDb(await db.storage.from(bucket).createSignedUrl(file.file_path, 60, { download: file.file_name }));
      return NextResponse.redirect(result.signedUrl, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
    }
    const rows = checkDb(await db.from("quotation_cost_evidence")
      .select("file_no,file_name,file_size,received_date,sender,memo,hidden_at")
      .eq("quotation_id", params.id).order("file_no")) || [];
    return quoteJson({ rows });
  } catch (error) {
    return quoteFailure(error);
  }
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const actor = await quoteActor("edit");
    if (!UUID.test(params.id)) throw new QuoteError("견적 ID를 확인해 주세요.");
    const quote = checkDb(await db.from("quotation_headers").select("id,archived_at,is_deleted").eq("id", params.id).maybeSingle());
    if (!quote || quote.archived_at || quote.is_deleted) throw new QuoteError("활성 견적을 확인해 주세요.", 404);
    const body = await req.json();
    if (body.action === "hide") {
      if (!Number.isSafeInteger(body.file_no) || body.file_no < 1) throw new QuoteError("원가표 순번을 확인해 주세요.");
      checkDb(await db.rpc("quotation_evidence_write", { p_quote: params.id, p_actor: actor.user.id, p_file: null, p_hide: body.file_no }));
      return quoteJson({});
    }
    const name = String(body.file?.name || "").trim();
    const size = Number(body.file?.size);
    const ext = name.split(".").at(-1)?.toLowerCase();
    if (!name || name.length > 240 || /[\x00-\x1f]/.test(name) || !["xlsx", "xls", "xlsm", "xlsb"].includes(ext || "") ||
      !Number.isSafeInteger(size) || size < 1 || size > 52428800) throw new QuoteError("Excel 원가표는 파일당 50MB 이하여야 합니다.");
    const prefix = params.id + "/" + actor.user.id + "/";
    if (body.action === "sign") {
      const path = prefix + randomUUID() + "." + ext;
      const data = checkDb(await db.storage.from(bucket).createSignedUploadUrl(path, { upsert: false }));
      return quoteJson({ path, token: data.token, bucket });
    }
    const path = String(body.file?.path || "");
    if (body.action !== "finalize" || !path.startsWith(prefix) || !path.endsWith("." + ext) ||
      !UUID.test(path.slice(prefix.length, -(ext!.length + 1)))) throw new QuoteError("원가표 업로드 경로를 확인해 주세요.");
    const received_date = quoteDate(body.received_date, true);
    const sender = String(body.sender || "").trim().slice(0, 200);
    const memo = String(body.memo || "").trim().slice(0, 2000);
    if (!sender) throw new QuoteError("보낸 사람을 입력해 주세요.");
    const objectName = path.slice(prefix.length);
    const objects = checkDb(await db.storage.from(bucket).list(prefix.slice(0, -1), { search: objectName, limit: 5 })) || [];
    if (!objects.some((item: any) => item.name === objectName && Number(item.metadata?.size) === size))
      throw new QuoteError("파일이 모두 업로드되었는지 확인해 주세요.");
    const file_no = checkDb(await db.rpc("quotation_evidence_write", {
      p_quote: params.id, p_actor: actor.user.id, p_file: { name, size, path, received_date, sender, memo },
    }));
    return quoteJson({ file_no });
  } catch (error) {
    return quoteFailure(error);
  }
}
