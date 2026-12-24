// Original logos for the made-up companies in jobs.json, drawn for this concept. Don't add real companies' logos.
// Each one is a tile colour and the shapes on it (48 x 48). A company without one gets its first letter.
const lines = (color, width, d) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const shape = (color, d) => `<path d="${d}" fill="${color}"/>`;
const dot = (color, x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
const box = (color, x, y, w, h = w, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`;
const word = (color, text, y, size, width, style = "") => `<text x="24" y="${y}" fill="${color}" font-size="${size}" text-anchor="middle" textLength="${width}" lengthAdjust="spacingAndGlyphs" style="${style}">${text}</text>`;
const SERIF = "font-family:Georgia,serif;font-weight:700";
const SANS = "font-family:Arial,sans-serif;font-weight:700";

const LOGOS = {
  "Northwind Studio": ["#12263f", shape("#fff", "M24 7L13 39l11-7z") + shape("#7fb2e5", "M24 7l11 32-11-7z")],
  "Bluefern Labs": ["#fff", lines("#1f6fb5", 3.5, "M24 41V8M24 35c-7 0-12-3-13-9M24 35c7 0 12-3 13-9M24 25c-5 0-9-3-10-8M24 25c5 0 9-3 10-8")],
  "Corallo Tech": ["#e8553f", lines("#fff", 4, "M24 40V10M24 32l-10-8v-8M24 26l10-7v-7")],
  "Marigold Metrics": ["#fff", [0, 45, 90, 135, 180, 225, 270, 315].map((turn) => `<ellipse cx="24" cy="13" rx="5" ry="7" fill="#f2960f" transform="rotate(${turn} 24 24)"/>`).join("") + dot("#7a3e00", 24, 24, 6)],
  "Tidepool Media": ["#0b7a75", dot("#fff", 24, 24, 16) + shape("#0b7a75", "M10 25c5-5 9-5 14 0s9 5 14 0v3c-5 5-9 5-14 0s-9-5-14 0z") + dot("#f2b84b", 29, 16, 3)],
  "Paperkite Press": ["#fff", shape("#d7263d", "M24 6l13 14H24z") + shape("#f0727f", "M24 6L11 20h13z") + shape("#a3162a", "M37 20L24 35V20z") + shape("#d7263d", "M11 20l13 15V20z") + lines("#a3162a", 2, "M24 35c-4 3 4 4 0 8")],
  "Banyan Works": ["#1f4d36", shape("#fff", "M8 24a9 9 0 0 1 8-10 9 9 0 0 1 16 0 9 9 0 0 1 8 10z") + lines("#fff", 3, "M24 24v15M16 24v11M32 24v11")],
  "Indigo Lantern Digital": ["#33267f", lines("#ffd166", 2.5, "M18 14a6 6 0 0 1 12 0") + box("#ffd166", 14, 15, 20, 20, 7) + box("#33267f", 22.5, 20, 3, 10, 1.5) + box("#ffd166", 19, 37, 10, 3, 1.5)],
  "Saffron Grid Creative": ["#fff", [[9, 9], [20, 9], [31, 9], [9, 20], [31, 20], [9, 31], [20, 31]].map(([x, y]) => box("#f08a00", x, y, 8)).join("") + box("#7c2d12", 20, 20, 8) + dot("#7c2d12", 35, 35, 4)],
  "Kitebird Foundry": ["#161616", shape("#fff", "M7 15l19 6-6 16z") + shape("#f4c430", "M26 21l15-10-9 20-12 6z")],
  "Mangrove Apps": ["#fff", lines("#14805e", 4, "M9 40V25a15 15 0 0 1 30 0v15M17 40V26a7 7 0 0 1 14 0v14") + dot("#ff8a5b", 24, 36, 3)],
  "Copperleaf Partners": ["#f6ebe1", shape("#b05a26", "M10 38C8 20 20 9 39 9c1 19-9 31-27 29z") + lines("#f6ebe1", 2.2, "M10 39L31 17M20 28v-8M20 28h9")],
  "Driftwood Studio": ["#e6d9c5", word("#4a3826", "drift", 27, 17, 34, SERIF + ";font-style:italic") + lines("#a07a4f", 2.5, "M8 35c5-4 11-4 16 0s11 4 16 0")],
  "Quillstone Labs": ["#3c4858", shape("#fff", "M38 8C22 9 13 18 13 33l3 1C30 33 38 24 38 8z") + lines("#3c4858", 2, "M15 34L30 18") + lines("#fff", 2.5, "M9 40l6-7")],
  "Monsoon Frame House": ["#10243e", lines("#fff", 3, "M9 11h30v26H9z") + lines("#4cc9f0", 3, "M20 17l-3 6M28 17l-3 6M35 17l-3 6M20 27l-2 4M28 27l-2 4")],
  "Palmgrove Collective": ["#fff", dot("#ffb03a", 33, 15, 7) + lines("#7a5230", 3.5, "M23 20c0 8-1 14-4 21") + lines("#1d8a4e", 4, "M23 20c-4-6-10-6-14-1M23 20c-6-1-10 3-10 9M23 20c5-5 11-4 14 2M23 20c6 1 8 5 7 10")],
  "Ledgerleaf": ["#0f6b4f", shape("#fff", "M24 6c11 8 15 16 13 25-1 5-6 9-13 9s-12-4-13-9C9 22 13 14 24 6z") + lines("#0f6b4f", 2.5, "M18 20h12M16 26h16M18 32h12")],
  "Hornbill Lab": ["#fff", dot("#1c1c1c", 17, 26, 11) + shape("#f5b301", "M21 16c11-5 20 2 21 16-6-6-12-7-19-5z") + shape("#d97706", "M20 13c4-6 12-6 16 1-6-2-11-1-15 3z") + dot("#fff", 17, 23, 2.5)],
  "Inkreed Print": ["#161616", word("#fff", "ink", 27, 21, 28, SANS) + dot("#00aeef", 15, 36, 3.5) + dot("#ec008c", 24, 36, 3.5) + dot("#ffe600", 33, 36, 3.5)],
  "Stackmoor Systems": ["#fff", shape("#0c3c78", "M24 24l17 8-17 8-17-8z") + shape("#2c74c9", "M24 16l17 8-17 8-17-8z") + shape("#8cc0f5", "M24 8l17 8-17 8-17-8z")],
  "Brightlatch Works": ["#ffc629", lines("#1c1c1c", 4, "M16 23v-6a8 8 0 0 1 16 0") + box("#1c1c1c", 11, 22, 26, 18, 4) + dot("#ffc629", 24, 31, 3.5)],
  "Pebblewise Insights": ["#fff", '<ellipse cx="24" cy="36" rx="16" ry="6" fill="#56616f"/><ellipse cx="23" cy="24" rx="11" ry="5.500" fill="#8fa1b3"/><ellipse cx="25" cy="14" rx="7" ry="4.500" fill="#19a69a"/>'],
  "Terracotta Build": ["#b5482e", [[8, 11, 14], [25, 11, 15], [8, 20, 7], [18, 20, 14], [35, 20, 5], [8, 29, 14], [25, 29, 15]].map(([x, y, w]) => box("#fff", x, y, w, 6)).join("")],
  "Storyloom House": ["#6b1d3a", word("#fff", "story", 23, 15, 33, SERIF) + word("#f3b6c6", "loom", 37, 15, 33, SERIF)],
  "Cargowren Logistics": ["#0a4fa3", shape("#fff", "M8 14h24l-5 6H13z") + shape("#9cc7ff", "M13 22h20l-5 6H18z") + shape("#ff8b2b", "M18 30h22l-5 6H23z")],
  "Clayform Objects": ["#ead7c7", box("#8c4a32", 9, 25, 14) + dot("#c97b5a", 32, 32, 7) + shape("#3f2a22", "M12 21a12 12 0 0 1 24 0z")],
  "Tamarind Cloud": ["#fff", shape("#8a4b2a", "M14 36a8 8 0 0 1-1-16 12 12 0 0 1 22-1 8.500 8.500 0 0 1 0 17z") + dot("#f4a259", 17, 28, 3) + dot("#f4a259", 25, 28, 3) + dot("#f4a259", 33, 28, 3)],
  "Farfield Software": ["#183a37", shape("#f6ae2d", "M13 24a11 11 0 0 1 22 0z") + lines("#fff", 2.5, "M7 27h34M20 27l-9 13M28 27l9 13M24 27v13")],
  "Wordwillow": ["#dcefdc", word("#24563a", "Ww", 31, 24, 34, SERIF) + lines("#5fa777", 2.5, "M10 37h28")],
  "Parrotfish Research": ["#fff", shape("#ff7f50", "M33 24l10-9v18z") + shape("#12a5a0", "M5 24c6-12 22-14 31 0-9 14-25 12-31 0z") + lines("#ffd166", 2.5, "M22 16c3 5 3 11 0 16") + dot("#fff", 14, 22, 3) + dot("#10302f", 14, 22, 1.500)],
};

function logo(company) {
  const tile = document.createElement("span");
  tile.className = "logo";
  const art = LOGOS[company];
  if (art) tile.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="${art[0]}"/>${art[1]}</svg>`;
  else tile.textContent = company[0];
  return tile;
}
