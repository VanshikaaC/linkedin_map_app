// Roads and rail lines are longer than a straight line, so pad the distance.
const DETOUR = 1.3;

const $ = (id) => document.getElementById(id);

// Creates an element with text (never HTML), and optional children.
function el(tag, text, ...children) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  node.append(...children);
  return node;
}

const km = (metres) => (metres / 1000).toFixed(1) + " km";
const rupees = (amount) => "₹" + Math.round(amount).toLocaleString("en-IN");

function start(data) {
  const map = L.map("map").setView([data.home.lat, data.home.lng], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  let home = L.latLng(data.home.lat, data.home.lng);
  let selectedId = null;

  const pin = (className, size) => L.divIcon({ className: "pin " + className, iconSize: [size, size] });
  const homeMarker = L.marker(home, { icon: pin("home", 20), title: "Home", alt: "Home", zIndexOffset: 1000 }).addTo(map);
  const radiusCircle = L.circle(home, { radius: 40000, color: "#0b69c7", weight: 1, fillOpacity: 0.04, interactive: false }).addTo(map);
  const route = L.polyline([], { color: "#102a43", weight: 3, dashArray: "6 8", interactive: false }).addTo(map);
  const facilityLayer = L.layerGroup();
  // Nearby places sit within 1 km, so only draw them once zoomed in enough to tell them apart.
  const toggleFacilities = () => (map.getZoom() >= 14 ? facilityLayer.addTo(map) : facilityLayer.remove());
  map.on("zoomend", toggleFacilities);
  toggleFacilities();

  const jobMarkers = new Map(
    data.jobs.map((job) => {
      const label = `${job.title}, ${job.area}`;
      const marker = L.marker([job.lat, job.lng], { icon: pin("", 18), title: label, alt: label });
      marker.on("click", () => select(job.id));
      return [job.id, marker];
    })
  );

  for (const mode of data.modes) $("mode").append(new Option(mode.label, mode.id));

  const straight = (job) => home.distanceTo([job.lat, job.lng]);
  const oneWay = (job, mode) => Math.round(mode.base + mode.perKm * (straight(job) / 1000) * DETOUR);
  const monthly = (job, mode) => oneWay(job, mode) * 2 * data.workingDays;
  const chosenMode = () => data.modes.find((mode) => mode.id === $("mode").value);
  const categories = () => [...document.querySelectorAll('input[name="category"]:checked')].map((box) => box.value);

  function render() {
    const radius = Number($("radius").value) * 1000;
    const mode = chosenMode();
    const visible = data.jobs.filter((job) => straight(job) <= radius).sort((a, b) => straight(a) - straight(b));
    if (!visible.some((job) => job.id === selectedId)) selectedId = null;

    $("radius-value").textContent = $("radius").value + " km";
    radiusCircle.setLatLng(home).setRadius(radius);
    homeMarker.setLatLng(home);

    $("status").textContent = visible.length
      ? `${visible.length} of ${data.jobs.length} jobs within range, nearest first`
      : "No jobs in this radius. Try a larger one.";

    $("jobs").replaceChildren(
      ...visible.map((job) => {
        const button = el("button", "",
          el("strong", job.title),
          el("span", `${job.company} · ${job.area}`),
          el("span", `${km(straight(job))} away · about ${rupees(monthly(job, mode))}/month`)
        );
        button.type = "button";
        button.dataset.id = job.id;
        button.setAttribute("aria-pressed", job.id === selectedId);
        button.addEventListener("click", () => select(job.id));
        return el("li", "", button);
      })
    );

    for (const [id, marker] of jobMarkers) {
      if (visible.some((job) => job.id === id)) marker.addTo(map);
      else marker.remove();
      marker.getElement()?.classList.toggle("selected", id === selectedId);
    }

    renderSelection(data.jobs.find((job) => job.id === selectedId), mode);
  }

  function renderSelection(job, mode) {
    facilityLayer.clearLayers();
    route.setLatLngs(job ? [home, [job.lat, job.lng]] : []);

    const wasHidden = $("details").hidden;
    $("details").hidden = !job;
    if (wasHidden !== !job) map.invalidateSize();
    if (!job) return;

    const shown = categories();
    const nearby = job.facilities
      .filter((place) => shown.includes(place.category))
      .map((place) => ({ ...place, distance: L.latLng(job.lat, job.lng).distanceTo([place.lat, place.lng]) }))
      .sort((a, b) => a.distance - b.distance);

    for (const place of nearby) {
      const color = getComputedStyle(document.querySelector(".dot." + place.category)).backgroundColor;
      L.circleMarker([place.lat, place.lng], { radius: 7, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(el("span", `${place.name} (${place.type})`))
        .addTo(facilityLayer);
    }

    const rows = data.modes.map((option) => {
      const row = el("tr", "", el("td", option.label), el("td", rupees(oneWay(job, option))), el("td", rupees(monthly(job, option))));
      if (option.id === mode.id) row.className = "chosen";
      return row;
    });

    const groups = shown.map((category) => {
      const items = nearby
        .filter((place) => place.category === category)
        .map((place) => el("li", "", el("span", "", ), ` ${place.name} · ${place.type} · ${Math.round(place.distance)} m`));
      for (const item of items) item.firstChild.className = "dot " + category;
      return el("div", "", el("h3", category[0].toUpperCase() + category.slice(1)), el("ul", "", ...items));
    });

    const zoomButton = el("button", "See nearby places on map");
    zoomButton.type = "button";
    zoomButton.addEventListener("click", () => map.setView([job.lat, job.lng], 15));

    const closeButton = el("button", "Close");
    closeButton.type = "button";
    closeButton.addEventListener("click", () => { selectedId = null; render(); fitAll(); });

    const heading = el("h2", job.title);
    $("details").replaceChildren(
      closeButton,
      heading,
      el("p", `${job.company} · ${job.area} · ${job.workMode}`),
      el("h3", "Distance from home"),
      el("p", km(straight(job)) + " in a straight line"),
      el("p", `about ${km(straight(job) * DETOUR)} by road or rail (estimate)`),
      el("h3", `Commute by ${mode.label.toLowerCase()}`),
      el("p", "", Object.assign(el("span", rupees(monthly(job, mode))), { className: "big" }), " a month"),
      el("table", "",
        el("tr", "", el("th", "Mode"), el("th", "One way"), el("th", "Monthly")),
        ...rows
      ),
      Object.assign(el("p", `Estimates from sample rates. Monthly means a return trip on ${data.workingDays} days. A mode may not run on every route.`), { className: "muted" }),
      zoomButton,
      ...(groups.length ? groups : [el("p", "Tick a category above to see nearby places.")])
    );
  }

  // Zoom so that home and every job in range are visible.
  function fitAll() {
    const points = [home];
    for (const marker of jobMarkers.values()) if (map.hasLayer(marker)) points.push(marker.getLatLng());
    if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [30, 30] });
    else map.setView(home, 12);
  }

  function select(id) {
    selectedId = id;
    render();
    const job = data.jobs.find((item) => item.id === id);
    map.fitBounds(L.latLngBounds([home, [job.lat, job.lng]]), { padding: [50, 50], maxZoom: 14 });
    // The list was rebuilt, so put keyboard focus back on the chosen job.
    document.querySelector(`#jobs button[data-id="${id}"]`).focus();
  }

  function moveHome(latlng) {
    home = L.latLng(latlng);
    render();
  }

  map.on("click", (event) => moveHome(event.latlng));
  $("reset-home").addEventListener("click", () => { moveHome(data.home); fitAll(); });
  $("radius").addEventListener("input", () => { render(); fitAll(); });
  $("controls").addEventListener("change", (event) => { if (event.target.id !== "radius") render(); });
  $("controls").addEventListener("submit", (event) => event.preventDefault());

  render();
  fitAll();
}

fetch("./jobs.json")
  .then((response) => {
    if (!response.ok) throw new Error(response.status);
    return response.json();
  })
  .then(start)
  .catch((error) => {
    console.error(error);
    $("status").textContent = "Could not load the map or jobs. Check your connection and reload.";
  });
