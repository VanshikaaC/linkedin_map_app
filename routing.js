// Road routes from FOSSGIS's free OpenStreetMap router. It needs no key, but the two end points
// are sent to its server, and it allows one request a second for light use.
// To support another way of travelling, add its profile here, for example:
//   cycling: "https://routing.openstreetmap.de/routed-bike/route/v1/driving/"
const ROUTERS = {
  driving: "https://routing.openstreetmap.de/routed-car/route/v1/driving/",
  walking: "https://routing.openstreetmap.de/routed-foot/route/v1/driving/",
};
const ROUTE_CREDIT = 'Route: <a href="https://routing.openstreetmap.de/about.html">OSRM / FOSSGIS</a> (<a href="https://www.openstreetmap.org/fixthemap">fix the map</a>)';
const MAX_SNAP_METRES = { driving: 1000, walking: 100 }; // further than this from a road or path, a route would be misleading

let nextRequestAt = 0;

// Resolves to { points: [[lat, lng], …], distance: metres }, or null if no longer wanted.
// Throws if there is no usable route.
async function fetchRoute(from, to, isWanted, profile = "driving") {
  const wait = Math.max(0, nextRequestAt - Date.now());
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  if (!isWanted()) return null;
  // Another request may have used this slot while we waited.
  if (Date.now() < nextRequestAt) return fetchRoute(from, to, isWanted, profile);
  nextRequestAt = Date.now() + 1050;

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const ends = [from, to].map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(";");
    const response = await fetch(`${ROUTERS[profile]}${ends}?overview=full&geometries=geojson`, { signal: abort.signal });
    if (!response.ok) throw new Error("Routing failed: " + response.status);
    const body = await response.json();
    const best = body.routes?.[0];
    if (body.code !== "Ok" || !best) throw new Error("No route found");
    if (body.waypoints.some((point) => point.distance > MAX_SNAP_METRES[profile])) throw new Error("Too far from a road");
    return { points: best.geometry.coordinates.map(([lng, lat]) => [lat, lng]), distance: best.distance };
  } finally {
    clearTimeout(timer);
  }
}
