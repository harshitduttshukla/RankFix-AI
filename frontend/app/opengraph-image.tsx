import { ImageResponse } from "next/og";

export const alt = "RankFix AI: fix the pages that are close to ranking";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BG = "#0d0e11";
const INK = "#f2f2f4";
const INK3 = "#8b8d94";

/** Social preview card in the landing page's dark monochrome style. No claims or metrics. */
export default function OpengraphImage() {
  const lines = Array.from({ length: 18 }, (_, i) => i);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: BG, color: INK, position: "relative" }}>
        {/* Converging lines, right side */}
        <svg width="560" height="630" viewBox="0 0 560 630" style={{ position: "absolute", right: 0, top: 0 }}>
          {lines.map((i) => {
            const y = 40 + i * 32;
            const ty = 270 + i * 5;
            return <path key={i} d={`M0 ${y} C 220 ${y}, 260 ${ty}, 400 ${ty}`} fill="none" stroke={INK} strokeOpacity={0.2} strokeWidth={1} />;
          })}
          <rect x="400" y="200" width="120" height="170" rx="6" fill={BG} stroke={INK} strokeOpacity={0.7} />
          <rect x="416" y="222" width="76" height="4" rx="2" fill={INK} fillOpacity={0.8} />
          {[246, 258, 270, 282, 300, 312, 324].map((y) => (
            <rect key={y} x="416" y={y} width="86" height="2" fill={INK} fillOpacity={0.22} />
          ))}
        </svg>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 80, width: 760 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, letterSpacing: -1 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, border: `1.5px solid ${INK3}`, display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 4, padding: 9 }}>
              <div style={{ width: 5, height: 9, borderRadius: 2, background: INK, opacity: 0.45 }} />
              <div style={{ width: 5, height: 15, borderRadius: 2, background: INK, opacity: 0.7 }} />
              <div style={{ width: 5, height: 20, borderRadius: 2, background: INK }} />
            </div>
            RankFix <span style={{ color: INK3, marginLeft: 8 }}>AI</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 72, fontWeight: 300, letterSpacing: -4, lineHeight: 1.02 }}>
            <span>Close to page one.</span>
            <span style={{ color: "#c4c5ca", fontStyle: "italic" }}>Fixed with your say-so.</span>
          </div>
          <div style={{ display: "flex", fontSize: 24, color: INK3 }}>Search Console · Site audit · Human approval</div>
        </div>
      </div>
    ),
    size,
  );
}
