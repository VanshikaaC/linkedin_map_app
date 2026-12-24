// Location suggestions from Photon, a free OpenStreetMap search run by komoot. It needs no key, but
// what is typed is sent to its server, and it is for fair, light use: https://photon.komoot.io/
// Only areas, housing and stations around Mumbai are searched, because that is where the jobs are.
const AREA_SEARCH = "https://photon.komoot.io/api/?limit=8&lang=en&lat=19.08&lon=72.88&bbox=72.7,18.8,73.4,19.6"
  + "&osm_tag=place&osm_tag=railway:station&osm_tag=landuse:residential";

const SUGGESTED_AREAS = [
  { name: "Bandra West", label: "Bandra West, Mumbai, Maharashtra", lat: 19.0583, lng: 72.8303 },
  { name: "Powai", label: "Powai, Mumbai, Maharashtra", lat: 19.1187, lng: 72.9073 },
  { name: "Thane", label: "Thane, Maharashtra", lat: 19.1943, lng: 72.9702 },
  { name: "Vashi", label: "Vashi, Navi Mumbai, Maharashtra", lat: 19.0758, lng: 72.9952 },
];

const areaResults = new Map(); // text -> areas, so the same search isn't sent twice

// Resolves to up to five { name, label, lat, lng }. Throws if the search fails or is aborted.
async function searchAreas(text, signal) {
  const key = text.toLowerCase();
  if (areaResults.has(key)) return areaResults.get(key);
  const response = await fetch(`${AREA_SEARCH}&q=${encodeURIComponent(text)}`, { signal });
  if (!response.ok) throw new Error("Location search failed: " + response.status);

  const areas = new Map();
  for (const { properties: p, geometry } of (await response.json()).features) {
    if (!p.name) continue;
    const name = p.osm_key === "railway" && !/station/i.test(p.name) ? p.name + " station" : p.name;
    const district = /ward$/i.test(p.district || "") ? "" : p.district;
    const label = [...new Set([name, district, p.city, p.state].filter(Boolean))].join(", ");
    const [lng, lat] = geometry.coordinates;
    if (!areas.has(label)) areas.set(label, { name, label, lat, lng });
  }
  const found = [...areas.values()].slice(0, 5);
  areaResults.set(key, found);
  return found;
}
