// 더글로벌처치 유튜브 새 영상을 sermons.json에 넣고, GEMINI_API_KEY가 있으면 자동 요약까지 해요.
// GitHub Actions(.github/workflows/update-sermons.yml)가 6시간마다 실행해요.
import fs from 'node:fs';

const CHANNEL_URL = 'https://www.youtube.com/@obcbroadcastmission9899';
const FILE = 'sermons.json';
const KEY = process.env.GEMINI_API_KEY || '';
const API = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta';
const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash'];
const MAX_SUMMARIES = Number(process.env.MAX_SUMMARIES || 2); // 한 번 실행에 새로 요약할 최대 개수
const MIN_TITLE = process.env.SERMON_FILTER || ''; // 예: "설교|주일" (비우면 모든 영상)
const KEEP = 80;
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'accept-language': 'ko-KR,ko;q=0.9', cookie: 'CONSENT=YES+1' };

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

async function channelId() {
  if (process.env.CHANNEL_ID) return process.env.CHANNEL_ID;
  const html = await (await fetch(CHANNEL_URL, { headers: UA })).text();
  const m = html.match(/"(?:externalId|channelId)":"(UC[\w-]{22})"/) || html.match(/channel\/(UC[\w-]{22})/);
  if (!m) throw new Error('채널 ID를 찾지 못했어요');
  return m[1];
}

async function latestVideos() {
  const url = process.env.RSS_URL || `https://www.youtube.com/feeds/videos.xml?channel_id=${await channelId()}`;
  const xml = await (await fetch(url, { headers: UA })).text();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const g = (re) => (e.match(re) || [])[1] || '';
    const id = g(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    const link = g(/<link rel="alternate" href="([^"]+)"/) || `https://www.youtube.com/watch?v=${id}`;
    return { id, title: unxml(g(/<title>([\s\S]*?)<\/title>/)), published: g(/<published>([^<]+)<\/published>/), url: `https://www.youtube.com/watch?v=${id}`, short: /\/shorts\//.test(link) };
  }).filter((v) => v.id);
}

const PROMPT = `당신은 설교를 꼼꼼히 정리해 주는 신학생 조교입니다. 이 유튜브 영상은 더글로벌처치 이동훈 목사의 설교 영상입니다. 영상 속 설교를 처음부터 끝까지 듣고 자세히 요약 정리해 주세요.
규칙: 마크다운 기호(#, *, **) 없이 평문 한국어로 쓰세요. 설교자가 실제로 한 말만 정리하고, 들리지 않거나 확실하지 않은 내용은 지어내지 말고 '확인 어려움'이라고 쓰세요. 찬양·광고 등 설교가 아닌 부분은 빼세요. 영상에 설교가 없으면 '[설교 아님]' 한 줄만 쓰세요. 성경 구절은 개역개정 약어(예: 요 3:16)로 쓰세요.
아래 소제목 순서대로 쓰세요. 전체 2000~3500자.
[제목] 설교 제목
[본문 말씀] 설교 본문 구절
[한 줄 요약]
[설교 흐름] 서론-본론(대지별로 1, 2, 3…)-결론 순서로, 각 부분의 내용과 근거를 자세히
[인용한 성경 구절] 설교 중 인용한 구절과 어떻게 쓰였는지
[예화와 간증] 설교에 나온 예화, 이야기
[핵심 메시지]
[적용과 도전] 설교자가 청중에게 권한 삶의 적용
[기억할 문장] 설교자의 인상적인 말 3~5개(가능한 한 그대로)
[묵상 질문] 이 설교로 나눔할 질문 3개`;

async function summarize(url) {
  let mi = 0, plain = false;
  for (;;) {
    const video = plain ? { file_data: { file_uri: url } } : { file_data: { file_uri: url }, video_metadata: { fps: 0.1 } };
    const gen = plain ? { maxOutputTokens: 8192 } : { maxOutputTokens: 8192, mediaResolution: 'MEDIA_RESOLUTION_LOW' };
    const r = await fetch(`${API}/models/${MODELS[mi]}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [video, { text: PROMPT }] }], generationConfig: gen }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return (j.candidates?.[0]?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
    const msg = j.error?.message || '';
    console.log(`  ${MODELS[mi]} → ${r.status} ${msg.slice(0, 160)}`);
    if (r.status === 400 && !plain && !/API key/i.test(msg)) { plain = true; continue; }
    if ((r.status === 404 || (r.status === 429 && /limit: 0/.test(msg))) && mi < MODELS.length - 1) { mi++; continue; }
    throw new Error(`Gemini ${r.status}`);
  }
}

const old = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : [];
const byId = new Map(old.map((x) => [x.id, x]));
const vids = await latestVideos();
console.log(`영상 ${vids.length}개 확인`);
for (const v of vids) if (!byId.has(v.id)) byId.set(v.id, v); else Object.assign(byId.get(v.id), { title: v.title, published: v.published });
const list = [...byId.values()].sort((a, b) => (b.published || '').localeCompare(a.published || '')).slice(0, KEEP);

let done = 0;
if (KEY) {
  const re = MIN_TITLE ? new RegExp(MIN_TITLE) : null;
  for (const v of list) {
    if (done >= MAX_SUMMARIES) break;
    if (v.summary || v.skip || v.short || (re && !re.test(v.title)) || (v.tries || 0) >= 3) continue;
    console.log(`요약: ${v.title}`);
    try {
      const s = await summarize(v.url);
      if (!s || /^\[설교 아님\]/.test(s)) v.skip = true; else { v.summary = s; v.summarized = new Date().toISOString(); }
    } catch (e) { v.tries = (v.tries || 0) + 1; console.log('  실패:', e.message); }
    done++;
  }
} else console.log('GEMINI_API_KEY가 없어서 요약은 건너뛰어요 (목록만 업데이트).');

const out = JSON.stringify(list, null, 1);
if (!fs.existsSync(FILE) || fs.readFileSync(FILE, 'utf8') !== out) { fs.writeFileSync(FILE, out); console.log('sermons.json 저장'); }
else console.log('바뀐 것 없음');
