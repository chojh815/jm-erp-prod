import {
  quoteActor,
  quoteJson,
  quoteFailure,
  readQuote,
  prepareQuote,
  resolveBuyer,
  writeQuote,
  db,
  checkDb,
  QuoteError,
  today,
  copyCosting,
} from "@/lib/generalQuoteServer";

import { assertQuoteReady, quoteDate } from "@/lib/generalQuoteRules";
export const dynamic = "force-dynamic";
export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const actor = await quoteActor(),
      p = new URL(req.url).searchParams,
      s = await readQuote(
        params.id,
        p.get("version_id") || undefined,
        p.get("source") || undefined,
      );
    return quoteJson({
      ...s,
      header: s.document.header,
      lines: s.document.lines,
      items: s.document.lines,
      canEdit: actor.permissions.includes("dev.costings.edit"),
      canCreate: actor.permissions.includes("dev.costings.create"),
      canPurge: actor.permissions.includes("dev.costings.delete"),
    });
  } catch (e) {
    return quoteFailure(e);
  }
}
export async function PUT(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const actor = await quoteActor("edit"),
      body = await req.json();
    if (
      !body.document ||
      !Number.isSafeInteger(body.revision) ||
      !body.version_id
    )
      throw new QuoteError(
        "새 화면에서 버전·revision과 견적 전체를 함께 저장해 주세요.",
        409,
      );
    const s = await readQuote(params.id, body.version_id, body.source);
    if (s.document.requires_review && !body.acknowledge_review)
      throw new QuoteError("기존 가격 출처를 확인해 주세요.", 409);
    const [d, previous] = await Promise.all([
      prepareQuote(body.document, s.document),
      s.version.previous_version_id ? readQuote(params.id, s.version.previous_version_id) : null,
    ]);
    if (previous) {
      for (const line of d.lines) {
        const like = previous.document.lines.filter((old) =>
          old.style_no.trim().toUpperCase() === line.style_no.trim().toUpperCase() &&
          (old.buyer_item_no || "") === (line.buyer_item_no || "") && old.unit === line.unit);
        const base = previous.document.lines.find((old) => old.id === line.id) || (like.length === 1 ? like[0] : undefined);
        if (!base) continue;
        const lowered = (next: number | null, prior: number | null | undefined) =>
          next != null && prior != null && next < prior;
        if (!line.discount_reason && (lowered(line.offer_price, base.offer_price) ||
          line.tiers.some((tier) => lowered(tier.offer_price, base.tiers.find((entry) =>
            entry.id === tier.id || (entry.qty === tier.qty && entry.ship_from === tier.ship_from &&
              entry.pcs_per_pkg === tier.pcs_per_pkg && entry.pack_contents === tier.pack_contents)
          )?.offer_price)))) {
          throw new QuoteError(line.style_no + ": 가격을 내리려면 바이어 할인 요청 내용을 입력해 주세요.", 409);
        }
      }
    }
    if (
      d.header.currency !== s.document.header.currency &&
      s.document.lines.some((l) => l.offer_price != null) &&
      !body.confirm_currency_change
    )
      throw new QuoteError(
        "통화 변경은 자동 환산되지 않습니다. 단가를 확인해 주세요.",
        409,
      );
    d.requires_review = false;
    d.source_note = s.document.source_note;
    await resolveBuyer(d);
    const saved = await writeQuote(
        "save",
        actor,
        params.id,
        body.version_id,
        body.revision,
        d,
      );
    return quoteJson({ ...saved, document: d });
  } catch (e) {
    return quoteFailure(e);
  }
}
export async function POST(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const body = await req.json(),
      action = body.action;
    if (
      !["revise", "sent"].includes(action) ||
      !Number.isSafeInteger(body.revision) ||
      !body.version_id
    )
      throw new QuoteError("올바른 버전 작업이 필요합니다.");
    const actor = await quoteActor(action === "revise" ? "create" : "edit"),
      s = await readQuote(params.id, body.version_id, body.source);
    let dispatch = null;
    if (action === "sent") {
      assertQuoteReady(s.document);
      if (body.method !== "EMAIL" && body.method !== "WECHAT")
        throw new QuoteError("발송 방법을 선택해 주세요.");
      dispatch = { date: quoteDate(body.date, true), method: body.method };
    }
    return quoteJson(
      await writeQuote(
        action,
        actor,
        params.id,
        body.version_id,
        body.revision,
        s.document,
        String(body.note || ""),
        dispatch,
      ),
    );
  } catch (e) {
    return quoteFailure(e);
  }
}
export async function DELETE(
  _: Request,
  { params }: { params: { id: string } },
) {
  try {
    const actor = await quoteActor("delete");
    return quoteJson(
      await writeQuote("archive", actor, params.id, null, null, null),
    );
  } catch (e) {
    return quoteFailure(e);
  }
}
export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const actor = await quoteActor("delete"),
      b = await req.json();
    if (b.action !== "restore") throw new QuoteError("복원 요청이 필요합니다.");
    return quoteJson(
      await writeQuote("restore", actor, params.id, null, null, null),
    );
  } catch (e) {
    return quoteFailure(e);
  }
}
