import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import { fontFaceCss } from './fonts.js';
import { escapeHtml } from './markdown.js';
import { DEFAULT_THEME, safeColor, type BrandTheme } from './styles.js';

/** Vertical reel for Reels/Stories (9:16), rendered by code: no AI, no faces, no claims. */
export const REEL = { w: 1080, h: 1920, fps: 30, seconds: 12 } as const;

export interface AdVideoSpec {
  /** Opening line (≤ 80 chars). */
  hook: string;
  title: string;
  /** Up to 3 short lines revealed one by one. */
  bullets: string[];
  /** Closing call to action, e.g. "Descargalo hoy". */
  cta: string;
  /** Store domain shown on the end card. */
  domain: string;
  theme?: BrandTheme;
}

/**
 * The reel as one HTML page with a deterministic `window.__frame(t)` (seconds) that sets every
 * element's state, so each frame is a pure function of time (no wall-clock animation).
 */
export function adVideoHtml(s: AdVideoSpec): string {
  const t = s.theme ?? DEFAULT_THEME;
  const primary = safeColor(t.primary, DEFAULT_THEME.primary);
  const accent = safeColor(t.accent, DEFAULT_THEME.accent);
  const bullets = s.bullets
    .slice(0, 3)
    .map((b, i) => `<li id="b${i}">${escapeHtml(b)}</li>`)
    .join('');
  const hookSize = s.hook.length > 55 ? 80 : s.hook.length > 35 ? 92 : 108;
  const titleSize = s.title.length > 45 ? 44 : 54;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${fontFaceCss()}</style><style>
html,body{margin:0;width:${REEL.w}px;height:${REEL.h}px;overflow:hidden;}
body{font-family:'Inter',sans-serif;background:${primary};color:#fff;position:relative;}
.glow{position:absolute;width:1400px;height:1400px;border-radius:50%;left:-160px;top:260px;
  background:radial-gradient(circle,rgba(255,255,255,.16),rgba(255,255,255,0) 62%);}
#hook{position:absolute;left:90px;right:90px;top:620px;font:800 ${hookSize}px/1.08 'Montserrat',sans-serif;transform-origin:left top;}
#hook .bar{display:block;height:12px;width:160px;background:${accent};margin-bottom:40px;}
#book{position:absolute;left:290px;top:560px;width:500px;height:670px;box-sizing:border-box;background:#fff;color:${primary};
  border-radius:6px 16px 16px 6px;padding:70px 50px;display:flex;flex-direction:column;
  box-shadow:-12px 0 0 rgba(0,0,0,.16) inset,0 40px 80px rgba(0,0,0,.35);}
#book .brand{font:700 21px 'Montserrat',sans-serif;letter-spacing:.14em;text-transform:uppercase;opacity:.85;}
#book .rule{height:9px;width:34%;background:${accent};margin-top:20px;}
#book .bt{font:800 ${titleSize}px/1.1 'Montserrat',sans-serif;margin-top:auto;overflow-wrap:anywhere;}
ul{position:absolute;left:110px;right:90px;top:1330px;margin:0;padding:0;list-style:none;font-size:44px;line-height:1.3;}
li{margin:0 0 26px;padding-left:56px;position:relative;}
li::before{content:'';position:absolute;left:0;top:.38em;width:28px;height:28px;border-radius:50%;background:${accent};}
#end{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:56px;text-align:center;padding:0 90px;}
#end .cta{font:800 96px/1.05 'Montserrat',sans-serif;}
#end .btn{background:${accent};color:#111;font:800 52px 'Montserrat',sans-serif;padding:34px 70px;border-radius:999px;}
#end .dom{font:600 44px 'Inter',sans-serif;opacity:.9;letter-spacing:.02em;}
#end .note{font:400 34px 'Inter',sans-serif;opacity:.75;}
</style></head><body>
<div class="glow"></div>
<div id="hook"><span class="bar"></span>${escapeHtml(s.hook)}</div>
<div id="book"><div class="brand">${escapeHtml(t.name)}</div><div class="rule"></div><div class="bt">${escapeHtml(s.title)}</div></div>
<ul>${bullets}</ul>
<div id="end"><div class="cta">${escapeHtml(s.cta)}</div><div class="btn">Comprar ahora</div><div class="dom">${escapeHtml(s.domain)}</div><div class="note">Producto digital · descarga inmediata</div></div>
<script>
const clamp=(x)=>Math.max(0,Math.min(1,x));
const ease=(x)=>{x=clamp(x);return 1-Math.pow(1-x,3);};
const win=(t,a,b)=>ease((t-a)/(b-a));
const $=(id)=>document.getElementById(id);
window.__frame=(t)=>{
  const out=win(t,8.6,9.2);
  // 0–3.4 s: the hook, big and centred; then it moves up and shrinks.
  const hin=win(t,0.1,0.8), hup=win(t,3.4,4.2);
  $('hook').style.opacity=String(hin*(1-out));
  $('hook').style.transform='translateY('+((1-hin)*80-hup*400)+'px) scale('+(1-hup*0.42)+')';
  // 3.8–4.8 s: the cover rises in.
  const bin=win(t,3.8,4.8), bpop=Math.sin(clamp((t-4.6)/0.5)*Math.PI)*0.03;
  $('book').style.opacity=String(bin*(1-out));
  $('book').style.transform='translateY('+((1-bin)*500)+'px) rotate('+((1-bin)*-8)+'deg) scale('+(0.75+bin*0.25+bpop)+')';
  // 5.2 s onwards: the bullets, one by one.
  for(let i=0;i<3;i++){const el=$('b'+i);if(!el)continue;const b=win(t,5.2+i*0.9,5.8+i*0.9);
    el.style.opacity=String(b*(1-out));el.style.transform='translateX('+((1-b)*-120)+'px)';}
  // 9.0 s onwards: the end card, with a gentle pulse on the button.
  const ein=win(t,9.0,9.6);
  $('end').style.opacity=String(ein);
  $('end').style.transform='translateY('+((1-ein)*60)+'px)';
  const pulse=1+Math.max(0,Math.sin((t-9.6)*Math.PI*1.6))*0.04*(t>9.6?1:0);
  document.querySelector('#end .btn').style.transform='scale('+pulse+')';
};
window.__frame(0);
</script></body></html>`;
}

export interface ReelOutput {
  mp4: Buffer;
  /** A frame of the cover with the bullets (thumbnail for the ad). */
  thumbnail: Buffer;
  durationMs: number;
}

/**
 * Renders the reel frame by frame in an offline page and encodes it with ffmpeg (H.264 + silent
 * AAC, yuv420p, faststart), the format Meta recommends for Reels and Stories.
 */
export async function renderAdVideo(
  spec: AdVideoSpec,
  browser: Browser,
  opts: { ffmpegPath?: string; fps?: number; seconds?: number } = {},
): Promise<ReelOutput> {
  const fps = opts.fps ?? REEL.fps;
  const seconds = opts.seconds ?? REEL.seconds;
  const ffmpeg = opts.ffmpegPath ?? process.env.FFMPEG_PATH ?? 'ffmpeg';
  const dir = await mkdtemp(join(tmpdir(), 'reel-'));
  const context = await browser.newContext({
    viewport: { width: REEL.w, height: REEL.h },
    deviceScaleFactor: 1,
    offline: true,
  });
  try {
    const page = await context.newPage();
    await page.route('**/*', (route) => route.abort());
    await page.setContent(adVideoHtml(spec), { waitUntil: 'load', timeout: 30_000 });
    await page.evaluate('document.fonts.ready');
    const file = join(dir, 'reel.mp4');
    const proc = spawn(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'image2pipe',
        '-framerate',
        String(fps),
        '-i',
        '-',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=44100:cl=stereo',
        '-shortest',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '64k',
        '-movflags',
        '+faststart',
        '-y',
        file,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    );
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
    const done = new Promise<void>((resolve, reject) => {
      proc.on('error', reject);
      proc.on('close', (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(0, 500)}`)),
      );
    });
    let pipeError: Error | undefined;
    proc.stdin.on('error', (e) => (pipeError = e));
    const write = (buf: Buffer) =>
      new Promise<void>((resolve, reject) => {
        if (pipeError) return reject(pipeError);
        if (proc.stdin.write(buf)) resolve();
        else proc.stdin.once('drain', resolve);
      });
    let thumbnail: Buffer | undefined;
    const thumbAt = Math.round(7.6 * fps);
    const frames = Math.round(seconds * fps);
    for (let i = 0; i < frames; i++) {
      await page.evaluate(`window.__frame(${i / fps})`);
      const jpg = await page.screenshot({ type: 'jpeg', quality: 90 });
      if (i === thumbAt) thumbnail = await page.screenshot({ type: 'png' });
      await write(jpg);
    }
    proc.stdin.end();
    await done;
    if (!thumbnail) throw new Error('reel thumbnail was not captured');
    return { mp4: await readFile(file), thumbnail, durationMs: Math.round(seconds * 1000) };
  } finally {
    await context.close();
    await rm(dir, { recursive: true, force: true });
  }
}
