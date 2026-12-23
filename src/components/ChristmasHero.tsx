import Link from "next/link";

const X = "/images/xmas/";
// [left %, top %, width %, class] taken from the approved mobile HTML
const LIGHTS: [number, number, number, string][] = [[80.42,43.44,1.94,"xm-tw"],[78.89,45.47,1.94,"xm-tw"],[82.64,46.88,1.94,"xm-tw"],[76.94,48.83,1.94,"xm-tw"],[84.03,50.00,1.94,"xm-tw"],[80.28,51.56,1.94,"xm-tw"],[74.31,52.50,1.94,"xm-tw"],[86.81,53.12,1.94,"xm-tw"],[77.78,54.69,1.94,"xm-tw"],[83.33,56.09,1.94,"xm-tw"],[71.53,57.42,1.94,"xm-tw"],[89.58,57.97,1.94,"xm-tw"],[76.39,58.98,1.94,"xm-tw"],[85.42,60.00,1.94,"xm-tw"],[69.44,61.09,1.94,"xm-tw"],[80.56,61.72,1.94,"xm-tw"],[91.67,62.11,1.94,"xm-tw"],[74.31,63.12,1.94,"xm-tw"],[86.81,63.67,1.94,"xm-tw"],[80.56,57.03,1.94,"xm-tw"],[9.44,38.05,4.17,"xm-tw xm-st"],[29.58,42.27,4.17,"xm-tw xm-st"],[91.67,28.52,4.17,"xm-tw xm-st"],[29.58,2.34,4.17,"xm-tw xm-st"],[95.83,36.72,4.17,"xm-tw xm-st"],[4.17,60.94,4.17,"xm-tw xm-st"],[44.17,72.50,4.17,"xm-tw xm-st"],[9.72,75.39,4.17,"xm-tw xm-st"],[80.56,41.41,9.72,"xm-tw xm-st"]];
const snow = Array.from({ length: 30 }, (_, i) => <i key={i} className="xm-snow" style={{ left: `${(i * 37) % 100}%`, animationDuration: `${7 + (i % 8)}s`, animationDelay: `-${(i * 1.3) % 15}s`, scale: `${0.4 + (i % 5) * 0.2}` }} />);
const spot = (l: number, t: number, w: number, h: number) => ({ left: `${l / 7.2}%`, top: `${t / 12.8}%`, width: `${w / 7.2}%`, height: `${h / 12.8}%` });

export default function ChristmasHero() {
  return (
    <section className="relative overflow-hidden bg-[#0d2244] text-white">
      <h1 className="sr-only">Celebrate Christmas with PlayNora: 20% off bookings with code CHRIS20</h1>

      {/* Phone: identical to the approved mobile HTML, edge to edge */}
      <div className="relative w-full overflow-hidden md:hidden">
        <img src={`${X}mobile.jpg`} width={720} height={1280} className="block w-full" alt="Join offline games, find top venues, and play Pickleball, Badminton, Football and Basketball this holiday season. Use code CHRIS20. Merry Christmas from PlayNora." />
        <img src="/images/xmas/banner.webp" alt="" className="pointer-events-none absolute" style={{ left: "3.47%", top: "44.14%", width: "23.61%" }} />
        <i className="xm-moon" />
        {LIGHTS.map(([left, top, width, c], i) => <i key={i} className={c} style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, animationDelay: `-${(i * 0.37) % 3}s` }} />)}
        {snow}
        <Link href="/games" aria-label="Find a game" className="absolute rounded-full" style={spot(42, 911, 306, 77)} />
        <Link href="/venues" aria-label="Explore venues" className="absolute rounded-full" style={spot(372, 911, 305, 77)} />
      </div>

      {/* Desktop: full-width night scene */}
      <div className="relative hidden min-h-[max(720px,100vh)] flex-col bg-gradient-to-b from-[#081a38] via-[#12365f] to-[#2b5a82] md:flex">
        <div aria-hidden="true" className="absolute inset-x-0 top-[84px] h-[78px] bg-repeat-x" style={{ backgroundImage: `url(${X}garland.png)`, backgroundSize: "auto 100%", backgroundPosition: "center" }} />
        {snow}
        <div className="relative z-10 mx-auto grid w-full max-w-[1320px] flex-1 grid-cols-[1fr_1.15fr] items-center gap-6 px-[5vw] pb-[150px] pt-[170px]">
          <div>
            <p className="font-serif text-[clamp(2.4rem,4.4vw,4.2rem)] font-bold leading-[1.08]">Celebrate <span className="text-[#ffd978]">Christmas</span><br />with <span className="text-[#ffd978]">PlayNora</span></p>
            <p className="mt-5 max-w-md text-lg text-white/85">Join offline games, find top venues, and play Pickleball, Badminton, Football &amp; Basketball this holiday season.</p>
            <div className="mt-6 flex flex-wrap items-center gap-5">
              <p className="font-bold text-[#ffd978]">Special Christmas Offer •<br />Book Your Slots Now!</p>
              <img src={`${X}tag.png`} width={260} height={100} alt="Use code CHRIS20" className="w-[220px]" />
            </div>
            <div className="mt-7 flex flex-wrap gap-4">
              <Link href="/games" className="rounded-full bg-gradient-to-b from-[#ffe27a] to-[#f5b21c] px-9 py-4 font-extrabold text-[#3a2208] shadow-[0_0_30px_#ffc83d77] transition hover:-translate-y-0.5">FIND A GAME →</Link>
              <Link href="/venues" className="rounded-full border border-white/40 bg-white/10 px-9 py-4 font-extrabold backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/20">EXPLORE VENUES</Link>
            </div>
          </div>
          <div className="relative aspect-[680/440] w-full" role="img" aria-label="Santa and his reindeer flying past the moon beside a Christmas tree">
            <div className="absolute right-[5%] bottom-[-26%] w-[39%] drop-shadow-[0_18px_30px_#04122a88]"><img src={`${X}tree.png`} alt="" className="w-full" /></div>
            <div className="absolute left-0 top-[4%] w-[74%]">
              <div className="relative aspect-[482/185]">
                <img src={`${X}sleigh.png`} alt="" className="absolute right-0 top-0 w-[69.9%] drop-shadow-[0_0_22px_#fff3c466]" />
                <img src={`${X}flag.webp`} alt="" className="absolute left-[-2.7%] top-[29.7%] w-[35.3%]" />
              </div>
            </div>
          </div>
        </div>
        <svg aria-hidden="true" viewBox="0 0 1440 180" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-[170px] w-full"><path fill="#cfe0f5" d="M0 70C240 10 420 90 720 60S1200 0 1440 55V180H0Z" /><path fill="#f7faff" d="M0 120C280 60 520 130 800 100S1220 70 1440 110V180H0Z" /></svg>
        <img src={`${X}gift-l.png`} alt="" className="absolute bottom-2 left-2 w-[clamp(130px,13.5vw,210px)]" />
        <img src={`${X}gift-r.png`} alt="" className="absolute bottom-2 right-2 w-[clamp(130px,13.5vw,210px)]" />
        <p className="absolute inset-x-0 bottom-5 text-center text-[#12264a]"><b className="block font-serif text-2xl text-[#a9772c]">🎄 MERRY CHRISTMAS 🎄</b>From PlayNora • Play, Celebrate &amp; Stay Active</p>
      </div>
    </section>
  );
}
