/** /admin → tab Instagram hỏi: 2 trang đã kết nối chưa, tên trang, đã đăng bao nhiêu bài qua API trong 24 giờ. */
import { requireStaff } from "@/lib/server/sb-admin";
import { accountInfo, igConfig, igMissing, IG_HANDLE, type IgAccount } from "@/lib/server/instagram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await requireStaff(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  const out = await Promise.all((["men", "women"] as IgAccount[]).map(async (acc) => {
    const base = { account: acc, handle: IG_HANDLE[acc] };
    if (!igConfig(acc).ok) return { ...base, missing: igMissing(acc) };
    try { return { ...base, ...(await accountInfo(acc)) }; }
    catch (e) { return { ...base, error: (e as Error).message }; }
  }));
  return Response.json({ accounts: out });
}
