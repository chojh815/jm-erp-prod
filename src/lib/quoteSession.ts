// Save the current editor synchronously before leaving, including edits inside
// the debounced autosave window. Never retry a write after authentication.
export const quoteExpiry = "jm:quote-session-expired";
let leaving = false;
export function expiredQuoteLogin() {
  if (leaving || !/^\/quotations(?:\/|$)/.test(window.location.pathname))
    return;
  leaving = true;
  window.dispatchEvent(new Event(quoteExpiry));
  const { pathname, search, hash } = window.location;
  window.location.replace(
    "/login?expired=1&redirectTo=" +
      encodeURIComponent(pathname + search + hash),
  );
}
export async function quoteResponse(response: Response) {
  const data = await response.json().catch(() => null);
  if (
    response.status === 401 ||
    ((!response.ok || data?.ok === false || data?.success === false) &&
      /auth session missing|jwt expired|invalid refresh token/i.test(
        String(data?.error || data?.message),
      ))
  ) {
    expiredQuoteLogin();
    throw Error("로그인이 만료되어 로그인 화면으로 이동합니다.");
  }
  if (!data) throw Error("견적 응답을 확인할 수 없습니다.");
  return data;
}
