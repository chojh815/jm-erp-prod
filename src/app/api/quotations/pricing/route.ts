import { quoteActor, quoteFailure, quoteJson, quotePolicy, db, checkDb, QuoteError, copyDevelopment } from "@/lib/generalQuoteServer";
import { normalizeQuotePolicy, UUID } from "@/lib/generalQuoteRules";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await quoteActor();
    const query = new URL(req.url).searchParams;
    const style = query.get("development");
    if (style) return quoteJson(await copyDevelopment(style));
    const buyer = query.get("buyer");
    if (buyer && !UUID.test(buyer)) throw new QuoteError("바이어를 확인해 주세요.");
    const history = query.get("style");
    if (history && buyer) {
      const buyerItem = query.get("buyer_item") === "1";
      const rows = checkDb(await db.from("quotation_ranked_offer_prices").select("*")
        .eq("buyer_id", buyer).eq(buyerItem ? "buyer_item_no" : "style_no", history.trim().toUpperCase())
        .eq(buyerItem ? "buyer_item_rank" : "jm_rank", 1)
        .order("sent_date", { ascending: false }).order("sent_at", { ascending: false })
        .order("version_no", { ascending: false }).order("version_id", { ascending: false })
        .order("line_id").order("moq").order("pcs_per_pkg").order("pack_contents").order("ship_from")
        .limit(500)) || [];
      return quoteJson({ rows, truncated: rows.length === 500 });
    }
    return quoteJson({ policy: await quotePolicy(buyer) });
  } catch (error) {
    return quoteFailure(error);
  }
}

export async function PUT(req: Request) {
  try {
    const actor = await quoteActor("edit");
    if (actor.role !== "admin") throw new QuoteError("견적 기본값은 관리자만 변경할 수 있습니다.", 403);
    const body = await req.json();
    const buyer = body.buyer || null;
    if (buyer && !UUID.test(buyer)) throw new QuoteError("바이어를 확인해 주세요.");
    if (buyer && body.inherit === true) {
      // Inheritance is recorded without deleting company history or shipping settings.
      const policy = await quotePolicy();
      checkDb(await db.from("quotation_pricing_settings").upsert({ scope: buyer, ...policy, inherited: true }));
      return quoteJson({ policy });
    }
    const policy = normalizeQuotePolicy(body.policy);
    checkDb(await db.from("quotation_pricing_settings").upsert({ scope: buyer || "default", ...policy, inherited: false }));
    return quoteJson({ policy });
  } catch (error) {
    return quoteFailure(error);
  }
}
