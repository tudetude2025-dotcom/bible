// 나의 성경 AI 중계 (Vercel, 미국 워싱턴 iad1에서 실행)
// 키는 Vercel 환경 변수 GEMINI_KEY 에만 있어요. 이 파일에는 키가 없어요.
const ALLOW = ['https://bible2026.kro.kr', 'http://bible2026.kro.kr', 'https://tudetude2025-dotcom.github.io'];
function cors(origin) {
  return {
    'Access-Control-Allow-Origin': ALLOW.includes(origin) ? origin : ALLOW[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Vary': 'Origin'
  };
}
export function OPTIONS(req) {
  return new Response(null, { headers: cors(req.headers.get('origin') || '') });
}
export function GET(req) {
  return new Response('ok', { headers: cors(req.headers.get('origin') || '') });
}
export async function POST(req) {
  const origin = req.headers.get('origin') || '';
  const h = cors(origin);
  if (!ALLOW.includes(origin)) return new Response('forbidden', { status: 403, headers: h });
  const m = new URL(req.url).searchParams.get('m') || '';
  if (!/^[\w.\-]+$/.test(m)) return new Response('bad model', { status: 400, headers: h });
  const g = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':streamGenerateContent?alt=sse', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_KEY || '' },
    body: await req.text()
  });
  return new Response(g.body, { status: g.status, headers: { ...h, 'content-type': g.headers.get('content-type') || 'text/event-stream', 'cache-control': 'no-store' } });
}
