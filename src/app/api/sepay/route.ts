/**
 * Webhook SePay: mỗi lần có tiền vào tài khoản shop, SePay gửi 1 giao dịch tới đây.
 * Kiểm chữ ký → chuyển cho Supabase khớp mã đơn "DHxxxx" + số tiền → đủ tiền thì đơn thành "đã trả",
 * màn hình QR của khách tự đổi sang "Thanh toán thành công".
 *
 * Cấu hình trên Vercel (chủ shop tự dán, không gửi qua chat):
 *   SEPAY_WEBHOOK_SECRET  — nếu chọn bảo mật HMAC-SHA256 trong SePay (khuyên dùng)
 *   SEPAY_API_KEY         — nếu chọn bảo mật API Key
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { botDb } from "@/lib/server/sb-admin";

export const runtime = "nodejs";

const ok = () => Response.json({ success: true });
const bad = (status: number, error: string) => Response.json({ success: false, error }, { status });

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function verify(req: Request, body: string): string | null {
  const secret = process.env.SEPAY_WEBHOOK_SECRET;
  const apiKey = process.env.SEPAY_API_KEY;
  if (!secret && !apiKey) return "not_configured";
  if (secret) {
    const sig = req.headers.get("x-sepay-signature") || "";
    const ts = req.headers.get("x-sepay-timestamp") || "";
    if (sig && ts) {
      if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return "stale";
      const expect = "sha256=" + createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
      return same(expect, sig) ? null : "bad_signature";
    }
  }
  if (apiKey) {
    const auth = req.headers.get("authorization") || "";
    return same(auth, `Apikey ${apiKey}`) ? null : "bad_key";
  }
  return "missing_signature";
}

export async function POST(req: Request) {
  const body = await req.text();
  const err = verify(req, body);
  if (err === "not_configured") return bad(503, err);
  if (err) return bad(401, err);

  let tx: Record<string, unknown>;
  try { tx = JSON.parse(body); } catch { return bad(400, "bad_json"); }
  if (tx.transferType && tx.transferType !== "in") return ok(); // tiền ra: bỏ qua

  try {
    const r = await botDb<{ result?: string; order_no?: string; error?: string }>("bank_tx", { tx });
    if (r.error) throw new Error(r.error);
    console.log("[sepay]", tx.id, r.result, r.order_no ?? "");
    return ok();
  } catch (e) {
    console.error("[sepay] lỗi, SePay sẽ gửi lại:", (e as Error).message);
    return bad(500, "db_error");
  }
}
