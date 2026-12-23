// Used only when no road route is available: roads are longer than a straight line.
const DETOUR = 1.3;
const WALK_METRES_PER_MINUTE = 80;

// The rows a job can be explored by. All but Commute filter the nearby places on the map.
const LAYERS = [
  { id: "commute", title: "Commute", icon: "route" },
  { id: "food", title: "Food and essentials", icon: "restaurant" },
  { id: "recreation", title: "Recreation", icon: "park" },
  { id: "transport", title: "Transport", icon: "bus" },
  { id: "services", title: "Health and services", icon: "health" },
];
const CATEGORIES = LAYERS.filter((layer) => layer.id !== "commute");

const $ = (id) => document.getElementById(id);
const narrow = window.matchMedia("(max-width: 760px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Creates an element with text (never HTML), and optional children.
function el(tag, text, ...children) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  node.append(...children);
  return node;
}

function button(text, className, onClick) {
  const node = el("button", text);
  node.type = "button";
  node.className = className;
  if (onClick) node.addEventListener("click", onClick);
  return node;
}

const withClass = (node, className) => Object.assign(node, { className });
const km = (metres) => (metres / 1000).toFixed(1) + " km";
const rupees = (amount) => "₹" + Math.round(amount).toLocaleString("en-IN");
const posted = (days) => (days === 0 ? "Posted today" : `Posted ${days} day${days === 1 ? "" : "s"} ago`);

function load(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem("jobmap." + key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    localStorage.setItem("jobmap." + key, JSON.stringify(value));
  } catch {
    toast("Your browser is blocking storage, so this change won't be remembered.");
  }
}

let toastTimer;
function toast(message, undo) {
  const box = $("toast");
  box.replaceChildren(el("span", message));
  if (undo) box.append(button("Undo", "link", () => { box.hidden = true; undo(); }));
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), 7000);
}

function start(data) {
  const sampleHome = () => ({ id: "home", name: "Home", lat: data.home.lat, lng: data.home.lng });
  const validPlace = (p) => p && typeof p.id === "string" && typeof p.name === "string" && Number.isFinite(p.lat) && Number.isFinite(p.lng);

  const storedPlaces = load("places", null);
  let places = Array.isArray(storedPlaces) ? storedPlaces.filter(validPlace) : [sampleHome()];
  let activeId = load("active", "home");
  const storedSaved = load("saved", []);
  const saved = new Set(Array.isArray(storedSaved) ? storedSaved : []);

  let selectedId = null;
  let openLayer = null; // id of the open row in LAYERS, or null for the overview
  let focusedSpot = null; // the nearby place picked in the list or on the map
  let listScroll = 0;
  let renamingId = null;
  let placing = null; // { id: place being moved, or null for a new place; point }
  let needsFit = true; // the map has not been framed yet

  const map = L.map("map").setView([data.home.lat, data.home.lng], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    className: "pale", // styled light grey in style.css
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  map.attributionControl.setPrefix(false); // leaves room for the credits that are required

  const radiusCircle = L.circle(map.getCenter(), { radius: 40000, color: "#0a66c2", weight: 1, fillOpacity: 0.02, interactive: false });
  // A white edge under the blue line keeps the route clear of the streets below it.
  const routeEdge = L.polyline([], { color: "#fff", weight: 9, opacity: 0.9, interactive: false });
  const routeLine = L.polyline([], { color: "#0a66c2", weight: 5, interactive: false, attribution: ROUTE_CREDIT });
  const straightLine = L.polyline([], { color: "#5e6b78", weight: 2, dashArray: "4 8", interactive: false });
  const placeLayer = L.layerGroup().addTo(map);
  const preview = L.layerGroup().addTo(map);

  // Leaflet ignores or mixes up moves that overlap. Wait for a short pause and for any
  // zoom to finish, then run only the latest move.
  let zooming = false;
  let nextMove = null;
  let moveTimer;
  function moveMap(move) {
    nextMove = move;
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (zooming || !nextMove) return;
      const run = nextMove;
      nextMove = null;
      run();
    }, 60);
  }
  map.on("zoomanim", () => (zooming = true));
  map.on("zoomend", () => {
    zooming = false;
    if (nextMove) moveMap(nextMove);
  });

  // Leaflet drops zoom clicks made while it is still zooming, so add quick clicks together.
  let zoomGoal = null;
  map.on("zoomend", () => { if (!nextMove) zoomGoal = null; });
  const stepZoom = (step) => {
    const limit = (zoom) => Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), zoom));
    zoomGoal = limit((zoomGoal ?? Math.round(map.getZoom())) + step);
    moveMap(() => map.setZoom(zoomGoal));
    return map;
  };
  map.zoomIn = (step = 1) => stepZoom(step);
  map.zoomOut = (step = 1) => stepZoom(-step);

  // Once someone moves the map themselves, a late route must not pull it away from them.
  let userMoved = false;
  for (const type of ["pointerdown", "wheel", "keydown"]) {
    map.getContainer().addEventListener(type, () => (userMoved = true), { capture: true, passive: true });
  }

  // Function declarations, because the clusters below use them as soon as they are created.
  function selectedJob() {
    return data.jobs.find((job) => job.id === selectedId);
  }
  function openCategory() {
    return CATEGORIES.find((category) => category.id === openLayer);
  }

  const pin = (className, size, html = "") => L.divIcon({ className: "pin " + className, iconSize: [size, size], html });
  const placeIcon = (place, isActive) => pin(isActive ? "place" : "place other", isActive ? 30 : 24, icon(/^home$/i.test(place.name.trim()) ? "home" : "flag"));
  const clusters = L.markerClusterGroup({
    maxClusterRadius: 40,
    showCoverageOnHover: false,
    iconCreateFunction: (cluster) => L.divIcon({ html: String(cluster.getChildCount()), className: "cluster", iconSize: [34, 34] }),
  }).addTo(map);

  // Nearby places. With no row open they group loosely, as an overview. A single category
  // has few places, so it groups only where icons would touch.
  const spotClusters = L.markerClusterGroup({
    maxClusterRadius: () => (openCategory() ? 32 : 64),
    disableClusteringAtZoom: 17,
    showCoverageOnHover: false,
    iconCreateFunction: spotClusterIcon,
  }).addTo(map);
  let spotMarkers = new Map(); // nearby place -> its marker

  // A pill with an icon for each category inside, and the number of places.
  function spotClusterIcon(cluster) {
    const inside = new Set(cluster.getAllChildMarkers().map((marker) => marker.options.category));
    const shown = CATEGORIES.filter((category) => inside.has(category.id));
    const count = cluster.getChildCount();
    const pill = withClass(el("span", "", ...shown.map((category) => icon(category.icon)), el("b", String(count))), "spot-cluster");
    pill.title = `${count} nearby places`;
    const width = 34 + shown.length * 18;
    // Zoomed out, the group sits on the workplace itself. Hang it below so both can be read.
    const job = selectedJob();
    const offset = job ? map.project(cluster.getLatLng(), map.getZoom()).distanceTo(map.project([job.lat, job.lng], map.getZoom())) : Infinity;
    return L.divIcon({ html: pill, className: "", iconSize: [width, 28], iconAnchor: [width / 2, offset < 34 ? -6 : 14] });
  }

  const jobMarkers = new Map(
    data.jobs.filter((job) => job.workplace !== "Remote").map((job) => {
      const label = `${job.title}, ${job.area}`;
      const marker = L.marker([job.lat, job.lng], { icon: pin("", 18), title: label, alt: label });
      marker.on("click", () => (placing ? choosePoint(marker.getLatLng()) : select(job.id)));
      return [job.id, marker];
    })
  );

  for (const mode of data.modes) $("mode").append(new Option(mode.label, mode.id));

  const active = () => places.find((p) => p.id === activeId) || places.find((p) => /^home$/i.test(p.name.trim())) || places[0] || null;
  const metres = (place, job) => L.latLng(place.lat, place.lng).distanceTo([job.lat, job.lng]);
  const tripMetres = (job) => {
    const route = routes.get(routeKey(active(), job));
    return route?.status === "road" ? route.distance : metres(active(), job) * DETOUR;
  };
  const oneWay = (job, mode) => Math.round(mode.base + mode.perKm * (tripMetres(job) / 1000));
  const monthly = (job, mode) => oneWay(job, mode) * 2 * data.workingDays;
  const chosenMode = () => data.modes.find((mode) => mode.id === $("mode").value);
  const isRemote = (job) => job.workplace === "Remote";

  // ---------- Commute routes ----------
  const routes = new Map(); // routeKey -> { status: "loading" | "road" | "failed", points, distance }
  const routeKey = (from, job) => `${from.lat.toFixed(5)},${from.lng.toFixed(5)}>${job.id}`;
  let commuteTimer = null; // set while the first view of a commute waits for its route

  // The route for a commute. Starts loading it the first time it is needed.
  function routeFor(from, job) {
    const key = routeKey(from, job);
    if (routes.has(key)) return routes.get(key);
    routes.set(key, { status: "loading" });
    const isCurrent = () => selectedId === job.id && Boolean(active()) && routeKey(active(), job) === key;
    fetchRoute({ ...from }, job, isCurrent)
      .then((route) => (route ? routes.set(key, { status: "road", ...route }) : routes.delete(key)))
      .catch((error) => { console.warn(error); routes.set(key, { status: "failed" }); })
      .then(() => {
        if (!isCurrent()) return;
        render(false);
        const wasWaiting = commuteTimer !== null;
        if (wasWaiting || (!userMoved && !openCategory() && !map.getBounds().contains(commuteBounds(job)))) fit();
      });
    return routes.get(key);
  }

  function commuteBounds(job) {
    const from = active();
    const points = [[job.lat, job.lng]];
    if (from) points.push([from.lat, from.lng], ...(routes.get(routeKey(from, job))?.points || []));
    return L.latLngBounds(points);
  }

  // Frame home, workplace and route. Give the route a moment to arrive so the map moves once, not twice.
  function showCommute() {
    clearTimeout(commuteTimer);
    commuteTimer = null;
    userMoved = false;
    const job = selectedJob();
    if (!job || isRemote(job)) {
      map.invalidateSize();
      if (needsFit) fit();
      return;
    }
    const from = active();
    if (from && routeFor(from, job).status === "loading") commuteTimer = setTimeout(fit, 450);
    else fit();
  }

  // ---------- Filtering ----------
  function visibleJobs() {
    const words = $("search").value.toLowerCase().split(/\s+/).filter(Boolean);
    const workplace = $("workplace").value;
    const type = $("type").value;
    const days = $("posted").value;
    const from = active();
    const radius = Number($("radius").value) * 1000;

    const list = data.jobs.filter((job) =>
      words.every((word) => `${job.title} ${job.company} ${job.area} ${job.workplace} ${job.type}`.toLowerCase().includes(word)) &&
      (!workplace || job.workplace === workplace) &&
      (!type || job.type === type) &&
      (days === "" || job.postedDaysAgo <= Number(days)) &&
      (!$("saved-only").checked || saved.has(job.id)) &&
      // Remote jobs have no location, so the radius never hides them.
      (!from || isRemote(job) || metres(from, job) <= radius)
    );

    // Nearest first, then remote. With no saved place, newest first.
    const rank = (job) => (isRemote(job) ? Infinity : metres(from, job));
    return list.sort((a, b) => (from && rank(a) !== rank(b) ? (rank(a) < rank(b) ? -1 : 1) : a.postedDaysAgo - b.postedDaysAgo));
  }

  // ---------- Rendering ----------
  // Pass false when nothing about the saved places changed, so a name being typed isn't lost.
  function render(withPlaces = true) {
    // Lists are rebuilt below, so remember which control had keyboard focus.
    const focusKey = document.activeElement?.dataset.key;
    const visible = visibleJobs();
    if (!visible.some((job) => job.id === selectedId)) selectedId = openLayer = focusedSpot = null;
    const selected = selectedJob();
    document.body.classList.toggle("has-job", Boolean(selected));
    $("list-view").hidden = Boolean(selected);
    $("details").hidden = !selected;

    renderFilters();
    if (withPlaces) renderPlaces();
    renderList(visible);
    renderMap(visible, selected);
    renderDetails(selected);

    if (focusKey) document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  function renderFilters() {
    const from = active();
    $("from-name").textContent = from ? from.name : "not set";
    $("radius").disabled = !from;
    $("radius-value").textContent = $("radius").value + " km";
    for (const id of ["workplace", "type", "posted"]) $(id).parentElement.classList.toggle("on", $(id).value !== "");
  }

  function renderPlaces() {
    $("no-places").hidden = places.length > 0;
    $("restore-home").hidden = places.some((p) => p.id === "home" && p.lat === data.home.lat && p.lng === data.home.lng);
    $("places").replaceChildren(
      ...places.map((place) => {
        if (place.id === renamingId) return el("li", "", renameForm(place));
        const radio = el("input");
        radio.type = "radio";
        radio.name = "active-place";
        radio.checked = place === active();
        radio.dataset.key = "place-" + place.id;
        radio.addEventListener("change", () => setActive(place.id));

        const action = (text, run) => {
          const node = button(text, "link", run);
          node.dataset.key = `${text}-${place.id}`;
          node.setAttribute("aria-label", `${text} ${place.name}`);
          return node;
        };
        return el("li", "",
          el("label", "", radio, " " + place.name),
          action("Move", () => startPlacing(place.id)),
          action("Rename", () => { renamingId = place.id; render(); $("rename").select(); }),
          action("Delete", () => deletePlace(place))
        );
      })
    );
  }

  function renameForm(place) {
    const input = el("input");
    input.id = "rename";
    input.value = place.name;
    input.required = true;
    input.maxLength = 30;
    input.setAttribute("aria-label", "New name");
    const save = el("button", "Save");
    save.className = "primary";
    const form = el("form", "", input, save, button("Cancel", "link", () => { renamingId = null; render(); }));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      place.name = name;
      renamingId = null;
      savePlaces();
      render();
    });
    return form;
  }

  function renderList(visible) {
    const from = active();
    const mode = chosenMode();
    const status = $("status");

    if (!visible.length) {
      const nothingSaved = $("saved-only").checked && !saved.size;
      status.replaceChildren(
        nothingSaved ? "You haven't saved any jobs yet. Use the bookmark on a job to save it." : "No jobs match your search and filters. Try a wider radius or fewer filters.",
        button(nothingSaved ? "Show all jobs" : "Reset filters", "link", resetFilters)
      );
    } else {
      status.textContent = `${visible.length} of ${data.jobs.length} jobs, ` + (from ? `nearest to ${from.name} first` : "newest first. Add a saved place to see distances.");
    }

    $("jobs").replaceChildren(
      ...visible.map((job) => {
        let distances = "Remote · no commute";
        let cost = "";
        if (!isRemote(job)) {
          distances = places.map((p) => `${p.name} ${km(metres(p, job))}`).join(" · ") + (from ? " (straight line)" : "");
          if (from) cost = `About ${rupees(monthly(job, mode))}/month by ${mode.label.toLowerCase()}`;
        }
        const text = el("span", "",
          el("strong", job.title),
          withClass(el("span", job.company), "line"),
          withClass(el("span", `${job.area} (${job.workplace}) · ${job.type}`), "line muted"),
          withClass(el("span", distances), "line commute"),
          withClass(el("span", cost), "line"),
          withClass(el("span", posted(job.postedDaysAgo)), "line small")
        );
        const card = button("", "job", () => select(job.id));
        card.append(withClass(el("span", job.company[0]), "logo"), text);
        card.dataset.key = "job-" + job.id;
        return el("li", "", card, bookmark(job, "save-" + job.id));
      })
    );
  }

  function bookmark(job, key) {
    const mark = button("", "bookmark", () => toggleSaved(job));
    mark.append(icon("bookmark"));
    mark.dataset.key = key;
    mark.setAttribute("aria-pressed", saved.has(job.id));
    mark.setAttribute("aria-label", `Save ${job.title} at ${job.company}`);
    return mark;
  }

  let drawnJobs = "";
  let drawnSpots = "";

  function renderMap(visible, selected) {
    const from = active();
    // The radius is for searching, so it steps aside while one job is being looked at.
    if (from && !selected) radiusCircle.setLatLng([from.lat, from.lng]).setRadius(Number($("radius").value) * 1000).addTo(map);
    else radiusCircle.remove();

    placeLayer.clearLayers();
    for (const place of places) {
      const isActive = place === from;
      const marker = L.marker([place.lat, place.lng], {
        icon: placeIcon(place, isActive), title: place.name, alt: place.name, draggable: true, zIndexOffset: 1000,
      });
      marker.bindTooltip(el("span", place.name), { permanent: true, direction: "bottom", offset: [0, 12] });
      marker.on("click", () => (placing ? choosePoint(marker.getLatLng()) : setActive(place.id)));
      marker.on("dragend", () => movePlace(place, marker.getLatLng()));
      marker.addTo(placeLayer);
    }

    const located = selected && !isRemote(selected) ? selected : null;
    renderJobPins(visible, located);
    renderRoute(from, located);
    renderSpots(located);
  }

  // Pins are only redrawn when they change, so saving a job or changing fares doesn't disturb the map.
  function renderJobPins(visible, selected) {
    const key = visible.map((job) => job.id).join() + "|" + selected?.id;
    if (key === drawnJobs) return;
    drawnJobs = key;

    // The selected pin is kept out of the clusters so it always shows.
    clusters.clearLayers();
    for (const marker of jobMarkers.values()) marker.remove();
    for (const job of visible) {
      const marker = jobMarkers.get(job.id);
      if (!marker) continue;
      marker.unbindTooltip();
      if (job !== selected) {
        marker.setIcon(pin("", 18)).setZIndexOffset(0);
        clusters.addLayer(marker);
        continue;
      }
      const drop = withClass(el("span", "", icon("briefcase")), "work-pin");
      marker.setIcon(L.divIcon({ className: "", html: drop, iconSize: [40, 48], iconAnchor: [20, 48] })).setZIndexOffset(2000);
      marker.bindTooltip(el("span", job.title), { permanent: true, direction: "top", offset: [0, -48], className: "job-label" });
      marker.addTo(map);
    }
  }

  // Solid blue is a real road route. A thin grey dashed line only joins the two points.
  function renderRoute(from, job) {
    const route = from && job ? routeFor(from, job) : null;
    const isRoad = route?.status === "road";
    if (isRoad) {
      routeEdge.setLatLngs(route.points).addTo(map);
      routeLine.setLatLngs(route.points).addTo(map);
    } else {
      routeEdge.remove();
      routeLine.remove();
    }
    if (route && !isRoad) straightLine.setLatLngs([[from.lat, from.lng], [job.lat, job.lng]]).addTo(map);
    else straightLine.remove();
  }

  // The open row decides which places show. The picked place is kept out of the clusters.
  function renderSpots(job) {
    const category = openCategory();
    const key = job ? [job.id, category?.id, job.facilities?.indexOf(focusedSpot)].join() : "";
    if (key === drawnSpots) return;
    drawnSpots = key;

    spotClusters.clearLayers();
    for (const marker of spotMarkers.values()) marker.remove();
    spotMarkers = new Map();
    if (!job) return;

    const grouped = [];
    for (const place of job.facilities || []) {
      if (category && place.category !== category.id) continue;
      const isFocused = place === focusedSpot;
      const marker = L.marker([place.lat, place.lng], {
        icon: L.divIcon({ className: "spot-pin" + (isFocused ? " focused" : ""), html: icon(TYPE_ICONS[place.type]), iconSize: isFocused ? [36, 36] : [30, 30] }),
        alt: `${place.name}, ${place.type}`,
        category: place.category,
        zIndexOffset: isFocused ? 1500 : 500,
      });
      marker.bindTooltip(el("span", `${place.name} (${place.type})`), { permanent: isFocused, direction: "top", offset: [0, isFocused ? -18 : -14] });
      marker.on("click", () => (placing ? choosePoint(marker.getLatLng()) : pickSpotOnMap(place)));
      spotMarkers.set(place, marker);
      if (isFocused) marker.addTo(map);
      else grouped.push(marker);
    }
    spotClusters.addLayers(grouped);
  }

  function renderDetails(job) {
    const panel = $("details");
    if (!job) {
      panel.replaceChildren();
      return;
    }

    const title = el("h2", job.title);
    title.tabIndex = -1;
    const head = withClass(el("div", "",
      button("← All jobs", "link", backToList),
      withClass(el("div", "",
        withClass(el("span", job.company[0]), "logo"),
        el("div", "", title, el("p", job.company)),
        bookmark(job, "details-save")
      ), "job-title")
    ), "job-head");

    const about = withClass(el("div", "",
      withClass(el("p", `${isRemote(job) ? "" : job.area + " · "}${job.workplace} · ${job.type} · ${posted(job.postedDaysAgo)}`), "muted"),
      el("p", job.description)
    ), "job-about");

    if (isRemote(job)) about.append(el("p", "This job is remote, so there is no map pin, distance or commute cost."));
    panel.replaceChildren(head, about);
    if (isRemote(job)) return;
    const [commute, ...nearby] = LAYERS.map((layer) => layerRow(job, layer));
    panel.append(commute, withClass(el("h3", "Around the workplace"), "group-title"), ...nearby);
  }

  // A row that answers in one line, and opens to show the detail.
  function layerRow(job, layer) {
    const isCommute = layer.id === "commute";
    const from = active();
    const spots = (job.facilities || [])
      .filter((place) => place.category === layer.id)
      .map((place) => ({ place, distance: metres(job, place) }))
      .sort((a, b) => a.distance - b.distance);

    let summary = "No places listed near this job";
    if (isCommute) summary = commuteSummary(job, from);
    else if (spots.length) summary = `${spots.length} place${spots.length === 1 ? "" : "s"} nearby, closest ${Math.round(spots[0].distance)} m`;

    const isOpen = openLayer === layer.id;
    const toggle = button("", "layer-toggle", () => setLayer(isOpen ? null : layer.id));
    toggle.disabled = !isCommute && !spots.length;
    toggle.append(icon(layer.icon), el("span", "", el("strong", layer.title), withClass(el("span", summary), "muted")), withClass(el("span"), "chevron"));
    toggle.dataset.key = "layer-" + layer.id;
    toggle.setAttribute("aria-expanded", isOpen);

    const row = withClass(el("div", "", el("h3", "", toggle)), "layer");
    row.id = "layer-" + layer.id;
    if (!isOpen) return row;

    const list = el("ul", "", ...spots.map(({ place, distance }) => {
      const spot = button("", "spot", () => pickSpotInList(place));
      spot.dataset.key = "spot-" + job.facilities.indexOf(place);
      spot.setAttribute("aria-pressed", place === focusedSpot);
      const minutes = Math.max(1, Math.round((distance * DETOUR) / WALK_METRES_PER_MINUTE));
      spot.append(
        icon(TYPE_ICONS[place.type]),
        el("span", place.name, el("small", place.type)),
        el("span", `${Math.round(distance)} m · about ${minutes} min walk`)
      );
      spot.addEventListener("mouseenter", () => spotMarkers.get(place)?.openTooltip());
      spot.addEventListener("mouseleave", () => spotMarkers.get(place)?.closeTooltip());
      return el("li", "", spot);
    }));

    const body = withClass(el("div"), "layer-body");
    body.append(...(isCommute ? commuteDetail(job, from) : [list]));
    row.append(body);
    return row;
  }

  function commuteSummary(job, from) {
    if (!from) return "Add a saved place to see distance and cost";
    const route = routeFor(from, job);
    if (route.status === "loading") return `Finding the road route from ${from.name}…`;
    const distance = route.status === "road" ? `${km(route.distance)} by road` : `${km(metres(from, job))} in a straight line`;
    return `${distance} from ${from.name} · ${rupees(monthly(job, chosenMode()))}/month by ${chosenMode().label.toLowerCase()}`;
  }

  function commuteDetail(job, from) {
    if (!from) return [button("Choose a starting place", "secondary", () => $("places-menu").showPopover())];

    const mode = chosenMode();
    const rows = data.modes.map((option) => {
      const radio = el("input");
      radio.type = "radio";
      radio.name = "commute-mode";
      radio.checked = option.id === mode.id;
      radio.dataset.key = "mode-" + option.id;
      radio.addEventListener("change", () => { $("mode").value = option.id; render(false); });
      const row = el("tr", "",
        el("td", "", el("label", "", radio, option.label)),
        el("td", rupees(oneWay(job, option))),
        el("td", rupees(monthly(job, option)))
      );
      if (option.id === mode.id) row.className = "chosen";
      return row;
    });
    const { status } = routeFor(from, job);
    let about = el("p", `The blue line is the driving route. In a straight line it is ${km(metres(from, job))}.`);
    if (status === "loading") about = el("p", "Finding the road route. Costs are rough until it arrives.");
    if (status === "failed") {
      about = el("p", "The road route isn't available right now, so the map shows a dashed straight line and costs are rougher. ",
        button("Try again", "link", () => { routes.delete(routeKey(from, job)); render(false); }));
    }
    return [
      about,
      el("table", "", el("tr", "", el("th", "Travel by"), el("th", "One way"), el("th", "Monthly")), ...rows),
      withClass(el("p", `Estimates from sample rates and the driving distance. Trains and metro follow their own lines, and a mode may not run on every route. Monthly is a return trip on ${data.workingDays} days.`), "note"),
    ];
  }

  // ---------- Map view ----------
  // Frame the selected job's commute, or everything in the results.
  function fit() {
    clearTimeout(commuteTimer);
    commuteTimer = null;
    moveMap(() => {
      map.invalidateSize({ animate: false });
      const job = selectedJob();
      if (job && !isRemote(job)) {
        glideTo(commuteBounds(job), 15);
        return;
      }
      const from = active();
      const points = visibleJobs().filter((item) => !isRemote(item)).map((item) => [item.lat, item.lng]);
      if (from) points.push([from.lat, from.lng]);
      if (points.length) glideTo(L.latLngBounds(points), points.length > 1 ? 14 : 12);
    });
  }

  function glideTo(bounds, maxZoom) {
    const size = map.getSize();
    // A hidden map has no size, so fit when it is next shown.
    const isFirstView = needsFit;
    needsFit = !size.x;
    if (needsFit) return;
    // The extra space at the top is for the workplace pin and, on larger screens, its label.
    const gap = narrow.matches ? 28 : Math.min(64, size.y * 0.13);
    const view = { paddingTopLeft: [gap, gap + (narrow.matches ? 26 : 50)], paddingBottomRight: [gap, narrow.matches ? 54 : gap], maxZoom };
    if (isFirstView || reducedMotion.matches || document.hidden) map.fitBounds(bounds, { ...view, animate: false });
    else map.flyToBounds(bounds, { ...view, duration: 0.8 });
  }

  // Bring the streets around the workplace into view, unless places like these can already be seen.
  function showNeighbourhood(job, category) {
    const area = L.latLngBounds([[job.lat, job.lng], ...job.facilities.map((p) => [p.lat, p.lng])]);
    moveMap(() => {
      const closeEnough = map.getZoom() >= Math.min(15, map.getBoundsZoom(area));
      const view = map.getBounds();
      const canSee = job.facilities.some((p) => p.category === category && view.contains([p.lat, p.lng]));
      if (!closeEnough || !canSee) glideTo(area, 16);
    });
  }

  function pickSpotInList(place) {
    focusedSpot = place;
    render(false);
    const job = selectedJob();
    moveMap(() => {
      const isClear = map.getZoom() >= 15 && map.getBounds().pad(-0.1).contains([place.lat, place.lng]);
      if (!isClear) glideTo(L.latLngBounds([[job.lat, job.lng], [place.lat, place.lng]]), 16);
    });
  }

  // Picking a place on the map opens its row and marks it in the list. The map stays where it is.
  function pickSpotOnMap(place) {
    focusedSpot = place;
    openLayer = place.category;
    render(false);
    $("details").querySelector('.spot[aria-pressed="true"]').scrollIntoView({ block: "nearest" });
  }

  function showView(view) {
    document.body.dataset.view = view;
    for (const node of document.querySelectorAll(".view-toggle button")) node.setAttribute("aria-pressed", node.dataset.view === view);
    map.invalidateSize();
    if (view === "map" && needsFit) fit();
  }

  // ---------- Actions ----------
  function select(id) {
    if (!selectedId) listScroll = $("panel").scrollTop;
    selectedId = id;
    openLayer = focusedSpot = null;
    // Give a route that failed earlier another chance.
    const from = active();
    if (from && routes.get(routeKey(from, selectedJob()))?.status === "failed") routes.delete(routeKey(from, selectedJob()));
    render(false);
    $("panel").scrollTop = 0;
    $("details").querySelector("h2").focus({ preventScroll: true });
    showCommute();
  }

  function backToList() {
    const id = selectedId;
    selectedId = openLayer = focusedSpot = null;
    render(false);
    $("panel").scrollTop = listScroll;
    document.querySelector(`[data-key="job-${id}"]`)?.focus({ preventScroll: true });
    fit();
  }

  function setLayer(id) {
    openLayer = id;
    focusedSpot = null;
    render(false);
    if (id) $("layer-" + id).scrollIntoView({ block: "nearest" });
    const job = selectedJob();
    if (id === "commute" && !map.getBounds().contains(commuteBounds(job))) showCommute();
    else if (openCategory()) showNeighbourhood(job, id);
  }

  // After the search or saved places change. A job being explored keeps the map where it is.
  function reframe() {
    if (!selectedId) fit();
    else if (!openCategory()) showCommute();
  }

  function toggleSaved(job) {
    if (!saved.delete(job.id)) saved.add(job.id);
    store("saved", [...saved]);
    render(false);
  }

  function savePlaces() {
    store("places", places);
    store("active", activeId);
  }

  function setActive(id) {
    activeId = id;
    savePlaces();
    render();
    reframe();
  }

  function movePlace(place, latlng) {
    const before = { lat: place.lat, lng: place.lng };
    Object.assign(place, { lat: latlng.lat, lng: latlng.lng });
    savePlaces();
    render();
    toast(`Moved ${place.name}.`, () => { Object.assign(place, before); savePlaces(); render(); });
  }

  function deletePlace(place) {
    const index = places.indexOf(place);
    const wasActive = place === active();
    places.splice(index, 1);
    if (wasActive) activeId = active()?.id ?? null;
    savePlaces();
    render();
    reframe();
    toast(`Deleted ${place.name}.`, () => {
      places.splice(index, 0, place);
      if (wasActive) activeId = place.id;
      savePlaces();
      render();
      reframe();
    });
  }

  function startPlacing(id) {
    placing = { id, point: null };
    $("places-menu").hidePopover();
    showView("map");
    showBanner();
  }

  function stopPlacing() {
    placing = null;
    preview.clearLayers();
    $("banner").hidden = true;
    map.invalidateSize();
  }

  function choosePoint(latlng) {
    if (!placing) return;
    const place = places.find((p) => p.id === placing.id);
    if (place) {
      stopPlacing();
      movePlace(place, latlng);
      return;
    }
    placing.point = latlng;
    preview.clearLayers();
    L.marker(latlng, { icon: pin("place", 30, icon("flag")), alt: "New place", zIndexOffset: 2000 }).addTo(preview);
    showBanner();
  }

  // The bar above the map that guides adding or moving a place.
  function showBanner() {
    const banner = $("banner");
    banner.hidden = false;
    const cancel = button("Cancel", "link", stopPlacing);

    if (!placing.point) {
      const place = places.find((p) => p.id === placing.id);
      banner.replaceChildren(
        el("span", place ? `Click the map to move ${place.name}.` : "Click the map to drop your new place."),
        button("Use map centre", "secondary", () => choosePoint(map.getCenter())),
        cancel
      );
    } else {
      const input = el("input");
      input.required = true;
      input.maxLength = 30;
      input.placeholder = "Name, e.g. College";
      input.setAttribute("aria-label", "Place name");
      input.setAttribute("list", "place-names");
      const names = el("datalist", "", ...["Home", "College", "Preferred city"].map((name) => new Option(name)));
      names.id = "place-names";
      const save = el("button", "Save place");
      save.className = "primary";
      const form = el("form", "", input, names, " ", save);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        const place = { id: "p" + Date.now(), name, lat: placing.point.lat, lng: placing.point.lng };
        places.push(place);
        stopPlacing();
        setActive(place.id);
      });
      banner.replaceChildren(form, cancel);
      input.focus();
    }
    map.invalidateSize();
  }

  function resetFilters() {
    for (const id of ["search", "workplace", "type", "posted"]) $(id).value = "";
    $("saved-only").checked = false;
    $("radius").value = 40;
    render(false);
    if (!selectedId) fit();
  }

  // ---------- Events ----------
  map.on("click", (event) => choosePoint(event.latlng));
  $("add-place").addEventListener("click", () => startPlacing(null));
  $("restore-home").addEventListener("click", () => {
    $("toast").hidden = true; // an old Undo would add Home a second time
    const index = places.findIndex((p) => p.id === "home");
    if (index < 0) places.unshift(sampleHome());
    else Object.assign(places[index], { lat: data.home.lat, lng: data.home.lng });
    setActive("home");
  });
  // Searching only moves the map while the list is showing.
  const search = () => {
    render(false);
    if (!selectedId) fit();
  };
  $("search").addEventListener("input", search);
  $("radius").addEventListener("input", search);
  $("places-menu").addEventListener("beforetoggle", () => {
    const menu = $("places-menu");
    const pill = $("from").getBoundingClientRect();
    menu.style.left = Math.max(8, pill.left) + "px";
    menu.style.top = pill.bottom + 6 + "px";
  });
  $("filters").addEventListener("change", (event) => {
    if (event.target.id === "radius") return;
    if (event.target.id === "mode") render(false);
    else search();
  });
  $("filters").addEventListener("submit", (event) => event.preventDefault());
  $("reset-filters").addEventListener("click", resetFilters);
  for (const node of document.querySelectorAll(".view-toggle button")) node.addEventListener("click", () => showView(node.dataset.view));
  narrow.addEventListener("change", () => fit());

  render();
  fit();
}

fetch("./jobs.json?v=5")
  .then((response) => {
    if (!response.ok) throw new Error(response.status);
    return response.json();
  })
  .then(start)
  .catch((error) => {
    console.error(error);
    $("status").textContent = "Could not load the map or jobs. Check your connection and reload.";
  });
