"use client";
import { useEffect, useRef } from "react";

/**
 * New Year 2027 decoration for the home hero only (purely visual).
 * To remove: delete this file and the two <NewYear…/> lines plus the import in app/page.tsx.
 */
const COLORS = ["255,224,138", "251,191,18", "223,230,243", "255,255,255"];
const SPARKLES: [string, string, string][] = [["62%", "26%", "0s"], ["78%", "20%", "1.1s"], ["90%", "36%", "2.2s"], ["52%", "19%", "1.7s"], ["70%", "48%", "0.6s"]];

const CSS = `
@property --ny-a{syntax:"<angle>";initial-value:0deg;inherits:false}
@keyframes ny-spin{to{--ny-a:360deg}}
@keyframes ny-tw{0%,100%{opacity:.15;transform:scale(.7)}50%{opacity:1;transform:scale(1)}}
@keyframes ny-in{from{opacity:0;transform:translateY(18px) scale(.97)}}
@keyframes ny-up{from{opacity:0;transform:translateY(8px)}}
@keyframes ny-yin{from{opacity:0;filter:blur(12px);transform:translateY(12px) scale(1.14)}}
@keyframes ny-sweep{0%{background-position:-150% 0,0 0}42%,100%{background-position:250% 0,0 0}}
.ny-card{position:relative;display:inline-flex;align-items:center;gap:20px;padding:18px 26px 18px 22px;border-radius:16px;overflow:hidden;color:#fff;
  background:linear-gradient(120deg,rgba(8,14,48,.78),rgba(34,22,86,.62));-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);
  box-shadow:0 18px 50px rgba(4,4,28,.5),0 0 40px rgba(251,191,18,.16),inset 0 1px 0 rgba(255,255,255,.16);animation:ny-in .9s .2s cubic-bezier(.2,.7,.2,1) both}
.ny-card::before,.ny-card::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude}
.ny-card::before{padding:1px;background:linear-gradient(135deg,rgba(255,224,138,.5),rgba(223,230,243,.2),rgba(255,224,138,.5))}
.ny-card::after{padding:1.5px;background:conic-gradient(from var(--ny-a),transparent 0 62%,rgba(255,224,138,.15) 72%,#ffe08a 88%,#fff6d6 92%,transparent 96%);animation:ny-spin 6s linear infinite}
.ny-yr{display:block;font-family:var(--font-playfair),serif;font-style:italic;font-weight:700;font-size:58px;line-height:1.12;letter-spacing:-.02em;filter:drop-shadow(0 0 16px rgba(150,185,255,.38))}
.ny-y{display:inline-block;padding-right:.06em;
  background:linear-gradient(100deg,transparent 30%,rgba(255,232,160,.98) 50%,transparent 70%) no-repeat,linear-gradient(180deg,#fff 0%,#d6e4ff 48%,#8fa9de 100%);
  background-size:50% 100%,100% 100%;background-position:-150% 0,0 0;-webkit-background-clip:text;background-clip:text;color:transparent;
  animation:ny-yin 1.2s .5s cubic-bezier(.2,.7,.2,1) both,ny-sweep 6s 2.2s ease-in-out infinite}
.ny-cd{padding-left:20px;border-left:1px solid rgba(255,255,255,.18)}
.ny-cd small{display:flex;align-items:center;gap:8px;font-size:10.5px;font-weight:800;letter-spacing:.32em;text-transform:uppercase;color:#ffe08a;animation:ny-up .7s .9s both}
.ny-cd small::before{content:"✦";font-size:11px}
.ny-cd p{margin-top:6px;max-width:215px;font-size:14px;line-height:1.45;color:rgba(255,255,255,.82);animation:ny-up .7s 1.1s both}
@media (max-width:767px){
  .ny-card{gap:14px;padding:12px 18px 12px 14px;border-radius:14px}.ny-yr{font-size:38px}
  .ny-cd{padding-left:14px}.ny-cd small{font-size:9px;letter-spacing:.26em}.ny-cd p{font-size:12px;max-width:170px}
}
@media (prefers-reduced-motion:reduce){.ny-card,.ny-card::after,.ny-y,.ny-cd small,.ny-cd p,.ny-sp{animation:none!important}}
`;

/** Glow, fireworks and sparkles: sits behind the hero content. */
export default function NewYearHero() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const cx = cv?.getContext("2d");
    if (!cv || !cx || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    type P = { x: number; y: number; vx: number; vy: number; l: number; c: string; r: number };
    let W = 0, H = 0, ps: P[] = [], visible = true, last = 0, raf = 0;
    const fit = () => { const r = cv.getBoundingClientRect(), k = devicePixelRatio || 1; W = cv.width = r.width * k; H = cv.height = r.height * k; };
    fit();
    addEventListener("resize", fit);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(cv);
    const burst = () => {
      const k = devicePixelRatio || 1, x = W * (0.45 + Math.random() * 0.5), y = H * (0.14 + Math.random() * 0.4);
      const c = COLORS[(Math.random() * COLORS.length) | 0], n = 28 + ((Math.random() * 14) | 0);
      for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, v = (1 + Math.random() * 1.5) * k; ps.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, c, r: (1 + Math.random()) * k }); }
    };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible) return;
      if (t - last > 2800) { last = t; burst(); }
      cx.globalCompositeOperation = "destination-out"; cx.fillStyle = "rgba(0,0,0,.14)"; cx.fillRect(0, 0, W, H);
      cx.globalCompositeOperation = "lighter";
      ps = ps.filter((p) => p.l > 0);
      for (const p of ps) { p.x += p.vx; p.y += p.vy; p.vx *= 0.975; p.vy = p.vy * 0.975 + 0.018; p.l -= 0.011; cx.fillStyle = `rgba(${p.c},${Math.max(p.l, 0) * 0.9})`; cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 6.283); cx.fill(); }
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", fit); io.disconnect(); };
  }, []);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_85%_8%,rgba(251,191,18,.18),transparent_45%),radial-gradient(ellipse_at_8%_0%,rgba(40,60,160,.3),transparent_50%)]" />
      <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden md:block">
        {SPARKLES.map(([l, t, d], i) => (
          <span key={i} className="ny-sp absolute text-[14px] text-[#ffe08a] [text-shadow:0_0_10px_rgba(251,191,18,.9)]" style={{ left: l, top: t, animation: `ny-tw 3.6s ${d} ease-in-out infinite` }}>✦</span>
        ))}
      </div>
    </>
  );
}

/** The "Happy New Year 2027" card. Bottom-right on wide screens, below the buttons on tablet and mobile. */
export function NewYearCard() {
  return (
    <div className="z-[2] mt-[26px] min-[1101px]:absolute min-[1101px]:bottom-1.5 min-[1101px]:right-0 min-[1101px]:mt-0">
      <div className="ny-card" role="note" aria-label="Happy New Year 2027">
        <span className="ny-yr" aria-hidden="true"><span className="ny-y">2027</span></span>
        <div className="ny-cd"><small>Happy New Year</small><p>Here’s to more games, more wins and a great season ahead.</p></div>
      </div>
    </div>
  );
}
