// Used only when no road route is available: roads are longer than a straight line.
const DETOUR = 1.3;
const WALK_METRES_PER_MINUTE = 80;

// Kinds of nearby places. Each has a chip above the map, and a colour in style.css.
const CATEGORIES = [
  { id: "food", title: "Food", icon: "restaurant" },
  { id: "transport", title: "Transport", icon: "train" },
  { id: "recreation", title: "Recreation", icon: "park" },
  { id: "essential", title: "Essentials", icon: "bag" },
];

const TABS = ["commute", "nearby", "about"];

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

const link = (text, href) => Object.assign(el("a", text), { href, target: "_blank", rel: "noopener" });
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
  let openLayer = null; // id of the open category, or null to show all of them
  let tab = "commute"; // or "nearby" or "about". Remote jobs always show "about"
  let focusedSpot = null; // the nearby place picked in the list or on the map
  let listScroll = 0; // the list is hidden while a job is open
  let renamingId = null;
  let placing = null; // { id: place being moved, or null for a new place; point }
  let needsFit = true; // the map has not been framed yet

  const map = L.map("map", { zoomControl: false }).setView([data.home.lat, data.home.lng], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    className: "pale", // styled light grey in style.css
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  L.control.zoom({ position: "topright" }).addTo(map); // the radius card is at the top left
  map.attributionControl.setPrefix(false); // leaves room for the credits that are required

  const radiusCircle = L.circle(map.getCenter(), { radius: 40000, color: "#0a66c2", weight: 1, fillOpacity: 0.3, className: "radius-circle", interactive: false });
  // A white edge under the blue line keeps the route clear of the streets below it.
  const routeEdge = L.polyline([], { color: "#fff", weight: 8, opacity: 0.9, className: "route-edge", interactive: false });
  const routeLine = L.polyline([], { color: "#0a66c2", weight: 4, className: "route-line", interactive: false, attribution: ROUTE_CREDIT });
  const straightLine = L.polyline([], { color: "#404040", weight: 2, className: "route-straight", dashArray: "4 8", interactive: false });
  // From the workplace to a nearby place: dotted along real paths, or thin dashes if there is no route.
  const walkLine = L.polyline([], { color: "#191919", weight: 5, className: "route-walk", dashArray: "0.1 9", interactive: false, attribution: ROUTE_CREDIT });
  const walkStraight = L.polyline([], { color: "#404040", weight: 2, className: "route-straight", dashArray: "4 8", interactive: false });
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

  // A pill centred on its point. It has no fixed width, so the text sets the size.
  const pin = (className, ...content) => L.divIcon({ className: "pin-anchor", iconSize: [0, 0], html: withClass(el("span", "", ...content), "pin " + className) });
  const placeIcon = (place, isActive) => pin(isActive ? "home" : "", icon(/^home$/i.test(place.name.trim()) ? "home" : "flag"), place.name);
  const clusters = L.markerClusterGroup({
    maxClusterRadius: 56,
    showCoverageOnHover: false,
    iconCreateFunction: (cluster) => {
      const badge = withClass(el("span", String(cluster.getChildCount())), "cluster");
      badge.title = `${cluster.getChildCount()} jobs`;
      return L.divIcon({ html: badge, className: "", iconSize: [36, 36] });
    },
  }).addTo(map);

  // Nearby places. With no category open they group loosely, as an overview. A single category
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
    const pill = withClass(el("span", "", ...shown.map((category) => withClass(el("span", "", icon(category.icon)), "ink " + category.id)), el("b", String(count))), "spot-cluster");
    pill.title = `${count} nearby places`;
    const width = 36 + shown.length * 20;
    // The workplace pin sits just above its point. Hang a group it would cover below that point.
    const job = selectedJob();
    let top = 14;
    if (job) {
      const from = map.project([job.lat, job.lng], map.getZoom());
      const gap = map.project(cluster.getLatLng(), map.getZoom()).subtract(from);
      if (Math.abs(gap.x) < 95 && gap.y > -52 && gap.y < 22) top = gap.y - 8;
    }
    return L.divIcon({ html: pill, className: "", iconSize: [width, 28], iconAnchor: [width / 2, top] });
  }

  const jobMarkers = new Map(
    data.jobs.filter((job) => job.workplace !== "Remote").map((job) => {
      const label = `${job.title}, ${job.area}`;
      const marker = L.marker([job.lat, job.lng], { icon: pin("", job.area), title: label, alt: label });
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
  const monthly = (job, mode) => Math.round((oneWay(job, mode) * 2 * data.workingDays) / 10) * 10;
  const minutes = (job, mode) => Math.round((mode.baseMinutes + mode.minutesPerKm * (tripMetres(job) / 1000)) / 5) * 5;
  const estimate = (job, mode) => `about ${minutes(job, mode)} min by ${mode.label.toLowerCase()} · about ${rupees(monthly(job, mode))} a month (estimate)`;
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
        if (wasWaiting || (!userMoved && tab !== "nearby" && !map.getBounds().contains(commuteBounds(job)))) fit();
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
    if (!zooming) map.invalidateSize({ animate: false }); // opening a job changes the map's size
    if (!job || isRemote(job)) {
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
    document.body.classList.toggle("has-pin", Boolean(selected) && !isRemote(selected));
    $("list-view").hidden = Boolean(selected);
    $("job-view").hidden = !selected;

    renderFilters();
    if (withPlaces) renderPlaces();
    const scroll = $("panel").scrollTop;
    renderList(visible);
    renderDetails(selected);
    $("panel").scrollTop = scroll;
    renderMap(visible, selected);

    if (focusKey) document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  function renderFilters() {
    const from = active();
    const radius = $("radius").value;
    $("from").textContent = from ? `From ${from.name} (${radius} km)` : "Add a starting place";
    $("radius").disabled = !from;
    $("radius-text").textContent = from ? `Within ${radius} km of ${from.name}` : "Add a place to use the radius";
    for (const id of ["workplace", "type", "posted"]) $(id).parentElement.classList.toggle("on", $(id).value !== "");

    const isFiltered = ["search", "workplace", "type", "posted"].some((id) => $(id).value !== "") || $("saved-only").checked || radius !== "40";
    $("reset-filters").hidden = !isFiltered;

    // The radius floats on the map while browsing. On phones, or with a job open, it moves
    // into the starting place menu. It never moves while that menu is in use.
    const menu = $("places-menu");
    const host = narrow.matches || selectedId ? menu : $("map-box");
    if ($("radius-card").parentElement !== host && !menu.matches(":popover-open")) host.append($("radius-card"));
  }

  function renderPlaces() {
    const home = places.find((p) => p.id === "home");
    if (!$("places-menu").classList.contains("searching")) $("area").value = home?.area || "";
    $("update-home").hidden = !home;
    if (home) $("update-home").textContent = `Update ${home.name}`;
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
    save.className = "btn primary";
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
    $("status").textContent = `${visible.length} result${visible.length === 1 ? "" : "s"}`;
    $("sorted").textContent = from ? `Nearest to ${from.name} first` : "Newest first";

    $("empty").hidden = visible.length > 0;
    if (!visible.length) {
      const nothingSaved = $("saved-only").checked && !saved.size;
      $("empty").replaceChildren(
        el("p", nothingSaved ? "You haven't saved any jobs yet. Use the bookmark on a job to save it." : "No jobs match your search and filters. Try a wider radius or fewer filters."),
        button(nothingSaved ? "Show all jobs" : "Reset filters", "btn", resetFilters)
      );
    }

    $("jobs").replaceChildren(
      ...visible.map((job) => {
        let commute = "Remote · no commute";
        if (!isRemote(job)) {
          commute = from
            ? `${places.map((p) => `${p.name} ${km(metres(p, job))}`).join(" · ")} (straight line) · ${estimate(job, mode)}`
            : "Add a starting place to see your commute";
        }
        const card = button("", "job", () => select(job.id));
        card.append(
          logo(job.company),
          el("span", "",
            el("b", job.title),
            withClass(el("span", job.company), "line"),
            withClass(el("span", `${isRemote(job) ? "Remote" : `${job.area} (${job.workplace})`} · ${posted(job.postedDaysAgo)}`), "line sec"),
            withClass(el("span", commute), "line meta")
          )
        );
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
  let drawnPick = "";
  let drawnSpots = "";

  function renderMap(visible, selected) {
    const from = active();
    // The radius is for searching, so it steps aside while one job is being looked at.
    if (from && (!selected || isRemote(selected))) radiusCircle.setLatLng([from.lat, from.lng]).setRadius(Number($("radius").value) * 1000).addTo(map);
    else radiusCircle.remove();

    placeLayer.clearLayers();
    for (const place of places) {
      const isActive = place === from;
      const marker = L.marker([place.lat, place.lng], {
        icon: placeIcon(place, isActive), title: place.name, alt: place.name, draggable: true, zIndexOffset: 1000,
      });
      marker.on("click", () => (placing ? choosePoint(marker.getLatLng()) : setActive(place.id)));
      marker.on("dragend", () => movePlace(place, marker.getLatLng()));
      marker.addTo(placeLayer);
    }

    const located = selected && !isRemote(selected) ? selected : null;
    renderJobPins(visible, located);
    renderRoute(from, located);
    renderSpots(located);
    renderWalk(located);
  }

  // Pins are only redrawn when their text or place changes, so saving a job doesn't disturb the map.
  function renderJobPins(visible, selected) {
    const label = (job) => (active() ? rupees(monthly(job, chosenMode())) + "/mo" : job.area);
    const others = visible.filter((job) => job !== selected && !isRemote(job));
    const pickKey = selected ? selected.id + label(selected) : "";
    const jobsKey = selected?.id + "|" + others.map((job) => job.id + label(job)).join();

    if (jobsKey !== drawnJobs) {
      drawnJobs = jobsKey;
      clusters.clearLayers();
      clusters.addLayers(others.map((job) => jobMarkers.get(job.id).setIcon(pin("", label(job))).setZIndexOffset(0)));
      drawnPick = "";
    }
    // The selected pin is kept out of the clusters so it always shows.
    if (pickKey !== drawnPick || !selected) {
      drawnPick = pickKey;
      for (const [id, marker] of jobMarkers) if (id !== selected?.id && !clusters.hasLayer(marker)) marker.remove();
      if (selected) jobMarkers.get(selected.id).setIcon(pin("sel", icon("briefcase"), label(selected))).setZIndexOffset(2000).addTo(map);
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

  // The walk from the workplace to the picked place. The commute line is not affected.
  function renderWalk(job) {
    walkLine.remove();
    walkStraight.remove();
    const place = focusedSpot;
    if (!job || !place) return;

    const key = `walk>${job.id}>${job.facilities.indexOf(place)}`;
    const walk = routes.get(key);
    const ends = [[job.lat, job.lng], [place.lat, place.lng]];
    if (walk?.status === "road") walkLine.setLatLngs([ends[0], ...walk.points, ends[1]]).addTo(map);
    if (walk?.status === "failed") walkStraight.setLatLngs(ends).addTo(map);
    if (walk) return;

    routes.set(key, { status: "loading" });
    const isCurrent = () => selectedId === job.id && focusedSpot === place;
    fetchRoute(job, place, isCurrent, "walking")
      .then((route) => (route ? routes.set(key, { status: "road", ...route }) : routes.delete(key)))
      .catch((error) => { console.warn(error); routes.set(key, { status: "failed" }); })
      .then(() => { if (isCurrent()) renderWalk(job); });
  }

  // The open category decides which places show. The picked place is kept out of the clusters.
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
        icon: L.divIcon({ className: `dot ${place.category}${isFocused ? " focused" : ""}`, html: icon(TYPE_ICONS[place.type]), iconSize: [28, 28] }),
        alt: place.type,
        category: place.category,
        zIndexOffset: isFocused ? 1500 : 500,
      });
      marker.bindTooltip(el("span", place.type), { permanent: isFocused, direction: "top", offset: [0, -16] });
      marker.on("click", () => (placing ? choosePoint(marker.getLatLng()) : pickSpotOnMap(place)));
      spotMarkers.set(place, marker);
      if (isFocused) marker.addTo(map);
      else grouped.push(marker);
    }
    spotClusters.addLayers(grouped);
  }

  // One job in the left panel. The map on the right follows the open tab.
  function renderDetails(job) {
    if (!job) return;
    const shown = isRemote(job) ? "about" : tab;
    $("tabs").hidden = isRemote(job);
    for (const name of TABS) {
      $("tab-" + name).setAttribute("aria-selected", name === shown);
      $("tab-" + name).tabIndex = name === shown ? 0 : -1;
    }

    const title = el("h2", job.title);
    title.tabIndex = -1;
    const back = button("← All jobs", "link", backToList);
    back.dataset.key = "back";
    const apply = button("Apply", "btn primary", () => toast("This is a concept, so nothing was sent."));
    apply.dataset.key = "apply";
    const save = button(saved.has(job.id) ? "Saved" : "Save", "btn", () => toggleSaved(job));
    save.dataset.key = "details-save";
    save.setAttribute("aria-pressed", saved.has(job.id));
    $("job-head").replaceChildren(
      back,
      withClass(el("div", "",
        logo(job.company),
        el("div", "", title, el("p", job.company),
          withClass(el("p", `${isRemote(job) ? "Remote" : `${job.area} (${job.workplace})`} · ${job.type}`), "sec"),
          withClass(el("p", posted(job.postedDaysAgo)), "meta"))
      ), "job-title"),
      withClass(el("div", "", apply, save), "row")
    );

    const body = { commute: commuteTab, nearby: nearbyTab, about: aboutTab }[shown];
    $("tab-body").setAttribute("aria-labelledby", "tab-" + shown);
    $("tab-body").replaceChildren(...body(job, active()));
  }

  function aboutTab(job) {
    return [
      el("h3", "About the job"),
      el("p", job.description),
      ...(isRemote(job) ? [el("p", "This job is remote, so there is no commute.")] : []),
      el("h4", "What you'd do"),
      withClass(el("ul", "", ...job.duties.map((duty) => el("li", duty))), "bullets"),
      el("h4", "Tools you'd use"),
      el("p", job.tools.join(" · ")),
      // The licence asks for this credit, so keep it with the text.
      withClass(el("p", `Duties and tools adapted from "${job.occupation}" in the `,
        link("O*NET 31.1 Database", "https://www.onetcenter.org/database.html"),
        " by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), used under ",
        link("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"),
        ". O*NET® is a trademark of USDOL/ETA. The wording has been shortened, and USDOL/ETA has not approved, endorsed or tested these changes."), "meta"),
    ];
  }

  // Places near the job, nearest first. The chips filter this list and the map together.
  function nearbyTab(job) {
    if (!job.facilities?.length) return [el("p", "No places listed near this job.")];
    const chips = withClass(el("div", "", ...CATEGORIES.map((category) => {
      const isOpen = openLayer === category.id;
      const chip = button("", `chip ${category.id}${isOpen ? " on" : ""}`, () => setLayer(isOpen ? null : category.id));
      chip.append(withClass(el("span", "", icon(category.icon)), "ink"), category.title);
      chip.disabled = !job.facilities.some((place) => place.category === category.id);
      chip.dataset.key = "layer-" + category.id;
      chip.setAttribute("aria-pressed", isOpen);
      return chip;
    })), "layers");
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "Show only");

    const spots = job.facilities
      .filter((place) => !openLayer || place.category === openLayer)
      .map((place) => ({ place, distance: metres(job, place) }))
      .sort((a, b) => a.distance - b.distance);
    const list = el("ul", "", ...spots.map(({ place, distance }) => {
      const spot = button("", "spot " + place.category, () => pickSpotInList(place));
      spot.dataset.key = "spot-" + job.facilities.indexOf(place);
      spot.setAttribute("aria-pressed", place === focusedSpot);
      const walk = Math.max(1, Math.round((distance * DETOUR) / WALK_METRES_PER_MINUTE));
      spot.append(
        withClass(el("span", "", icon(TYPE_ICONS[place.type])), "dot"), // the same marker as on the map
        el("span", place.type),
        withClass(el("span", `${Math.round(distance)} m · about ${walk} min walk`), "meta")
      );
      spot.addEventListener("mouseenter", () => spotMarkers.get(place)?.openTooltip());
      spot.addEventListener("mouseleave", () => spotMarkers.get(place)?.closeTooltip());
      return el("li", "", spot);
    }));
    return [chips, list];
  }

  function commuteTab(job, from) {
    if (!from) {
      return [
        el("p", "Add a starting place to see distance, time and cost."),
        button("Choose a starting place", "btn", () => $("places-menu").showPopover()),
      ];
    }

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
        el("td", minutes(job, option) + " min"),
        el("td", rupees(oneWay(job, option))),
        el("td", rupees(monthly(job, option)))
      );
      if (option.id === mode.id) row.className = "chosen";
      return row;
    });

    const { status, distance } = routeFor(from, job);
    const straight = km(metres(from, job));
    let about = el("p", `${km(distance || 0)} by road from ${from.name}. In a straight line it is ${straight}.`);
    if (status === "loading") about = el("p", "Finding the road route. These figures are rough until it arrives.");
    if (status === "failed") {
      about = el("p", `The road route isn't available right now. The dashed line is ${straight} in a straight line, so these figures are rougher. `,
        button("Try again", "link", () => { routes.delete(routeKey(from, job)); render(false); }));
    }
    return [
      about,
      el("table", "", el("tr", "", el("th", "Travel by"), el("th", "Time"), el("th", "One way"), el("th", "A month")), ...rows),
      withClass(el("p", `Estimates based on driving distance, for ${data.workingDays} working days. Live traffic and parking are not included, and a mode may not run on every route.`), "meta"),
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
    // The extra space at the bottom is for the nearby places group under the workplace pin.
    const gap = Math.min(64, size.y * 0.12);
    const view = { paddingTopLeft: [gap, gap], paddingBottomRight: [gap, gap + 20], maxZoom };
    if (isFirstView || reducedMotion.matches || document.hidden) map.fitBounds(bounds, { ...view, animate: false });
    else {
      const isLongMove = Math.abs(map.getBoundsZoom(bounds) - map.getZoom()) > 2;
      map.flyToBounds(bounds, { ...view, duration: isLongMove ? 0.6 : 0.3 });
    }
  }

  // Bring the streets around the workplace into view, unless places like these can already be seen.
  function showNeighbourhood(job, category) {
    // A commute view still waiting for its route must not replace this one.
    clearTimeout(commuteTimer);
    commuteTimer = null;
    const area = L.latLngBounds([[job.lat, job.lng], ...job.facilities.map((p) => [p.lat, p.lng])]);
    moveMap(() => {
      const closeEnough = map.getZoom() >= Math.min(15, map.getBoundsZoom(area));
      const view = map.getBounds();
      const canSee = job.facilities.some((p) => (!category || p.category === category) && view.contains([p.lat, p.lng]));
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

  // Picking a place on the map marks it in the list. The map stays where it is.
  function pickSpotOnMap(place) {
    focusedSpot = place;
    tab = "nearby";
    render(false);
    $("tab-body").querySelector('.spot[aria-pressed="true"]').scrollIntoView({ block: "nearest" });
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
    tab = "commute";
    // Give a route that failed earlier another chance.
    const from = active();
    if (from && routes.get(routeKey(from, selectedJob()))?.status === "failed") routes.delete(routeKey(from, selectedJob()));
    render(false);
    $("panel").scrollTop = 0;
    $("job-head").querySelector("h2").focus({ preventScroll: true });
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

  function showTab(name) {
    tab = name;
    // The category chips live in the Nearby tab, so leaving it shows every place again.
    openLayer = focusedSpot = null;
    render(false);
    const job = selectedJob();
    if (name === "nearby" && job.facilities?.length) showNeighbourhood(job, null);
    if (name === "commute" && !map.getBounds().contains(commuteBounds(job))) showCommute();
  }

  function setLayer(id) {
    openLayer = id;
    focusedSpot = null;
    render(false);
    if (id) showNeighbourhood(selectedJob(), id);
  }

  // After the search or saved places change. A job being explored keeps the map where it is.
  function reframe() {
    if (!selectedId) fit();
    else if (tab !== "nearby") showCommute();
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

  function movePlace(place, latlng, follow = false) {
    const before = { lat: place.lat, lng: place.lng, area: place.area };
    Object.assign(place, { lat: latlng.lat, lng: latlng.lng, area: undefined });
    savePlaces();
    render();
    if (follow) reframe();
    toast(`Moved ${place.name}.`, () => { Object.assign(place, before); savePlaces(); render(); if (follow) reframe(); });
  }

  // ---------- Location search ----------
  const storedAreas = load("recent", []);
  let recentAreas = Array.isArray(storedAreas) ? storedAreas.filter((a) => typeof a?.label === "string" && typeof a.name === "string" && Number.isFinite(a.lat) && Number.isFinite(a.lng)) : [];
  let areaTimer;
  let areaRequest = new AbortController();

  function startAreaSearch() {
    if ($("places-menu").classList.contains("searching")) return;
    $("places-menu").classList.add("searching");
    $("area").select();
    showAreaStart();
  }

  function stopAreaSearch() {
    clearTimeout(areaTimer);
    areaRequest.abort();
    $("places-menu").classList.remove("searching");
    $("areas").hidden = true;
    $("area").value = places.find((p) => p.id === "home")?.area || "";
  }

  // Each group is a heading and its areas. The note says what happened when there are none.
  function showAreas(groups, note = "") {
    const status = el("p", note);
    status.setAttribute("role", "status");
    $("areas").replaceChildren(
      ...groups.filter(([, areas]) => areas.length).flatMap(([title, areas]) => [
        el("h3", title),
        ...areas.map((area) => button(area.label, "area", () => chooseArea(area))),
      ]),
      ...(note ? [status] : []),
      button("Back", "link", stopAreaSearch),
      withClass(el("p", "Search by ", link("Photon", "https://photon.komoot.io/"), " with OpenStreetMap data"), "meta")
    );
    $("areas").hidden = false;
  }

  function showAreaStart() {
    const isRecent = (area) => recentAreas.some((recent) => recent.label === area.label);
    showAreas([["Recent", recentAreas], ["Try searching for", SUGGESTED_AREAS.filter((area) => !isRecent(area))]]);
  }

  // Waits for a pause in typing, so one search is sent for a word and not one for each letter.
  function typeArea() {
    clearTimeout(areaTimer);
    areaRequest.abort();
    $("places-menu").classList.add("searching");
    const text = $("area").value.trim();
    if (text.length < 3) return showAreaStart();
    showAreas([], "Searching…");
    const request = (areaRequest = new AbortController());
    areaTimer = setTimeout(async () => {
      const slow = setTimeout(() => request.abort("slow"), 8000);
      try {
        const areas = await searchAreas(text, request.signal);
        if (request !== areaRequest || request.signal.aborted) return;
        showAreas([["Places", areas]], areas.length ? "" : "No match found. This concept covers jobs in and around Mumbai.");
      } catch (error) {
        if (request !== areaRequest || (request.signal.aborted && request.signal.reason !== "slow")) return;
        console.warn(error);
        showAreas([["Try searching for", SUGGESTED_AREAS]], "Search isn't available right now. Pick an area above, or go back and use the map.");
      } finally {
        clearTimeout(slow);
      }
    }, 350);
  }

  // Moves Home to the area and measures from there. Other saved places are not touched.
  function chooseArea(area) {
    let home = places.find((p) => p.id === "home");
    const before = home && { lat: home.lat, lng: home.lng, area: home.area };
    const activeBefore = activeId;
    if (!home) places.unshift((home = sampleHome()));
    Object.assign(home, { lat: area.lat, lng: area.lng, area: area.label });
    recentAreas = [area, ...recentAreas.filter((recent) => recent.label !== area.label)].slice(0, 3);
    store("recent", recentAreas);
    $("places-menu").hidePopover();
    stopAreaSearch();
    setActive("home");
    toast(`${home.name} is now ${area.name}.`, () => {
      if (before) Object.assign(home, before);
      else places.splice(places.indexOf(home), 1);
      setActive(activeBefore);
    });
  }

  // Only runs when asked. Rounded to about 100 metres, because routes send this point to the routing service.
  function useMyLocation(event) {
    const request = placing;
    const trigger = event.currentTarget;
    const failed = () => {
      if (placing !== request) return;
      trigger.disabled = false;
      trigger.textContent = "Use my location";
      toast("Couldn't get your location. Click the map instead.");
    };
    if (!navigator.geolocation) return failed();
    trigger.disabled = true;
    trigger.textContent = "Finding you…";
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const place = places.find((p) => p.id === request.id);
      if (placing !== request || !place) return;
      stopPlacing();
      movePlace(place, { lat: Number(coords.latitude.toFixed(3)), lng: Number(coords.longitude.toFixed(3)) }, true);
    }, failed, { timeout: 10000, maximumAge: 60000 });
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
    // On phones a remote job hides the map, which is needed here.
    if (selectedJob() && isRemote(selectedJob())) selectedId = null;
    render();
    showView("map");
    // Stays open while the map is clicked or dragged.
    $("places-menu").popover = "manual";
    $("places-menu").classList.add("placing");
    $("places-menu").showPopover();
    showBanner();
  }

  function stopPlacing() {
    placing = null;
    preview.clearLayers();
    $("banner").hidden = true;
    $("places-menu").hidePopover();
    $("places-menu").classList.remove("placing");
    $("places-menu").popover = "auto";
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
    L.marker(latlng, { icon: pin("home", icon("flag"), "New place"), alt: "New place", zIndexOffset: 2000 }).addTo(preview);
    showBanner();
  }

  // The steps inside the menu that guide adding or moving a place.
  function showBanner() {
    const banner = $("banner");
    banner.hidden = false;
    const cancel = button("Cancel", "link", stopPlacing);

    if (!placing.point) {
      const place = places.find((p) => p.id === placing.id);
      banner.replaceChildren(
        el("span", place ? `Click the map to move ${place.name}.` : "Click the map to drop your new place."),
        ...(place?.id === "home" ? [button("Use my location", "btn", useMyLocation)] : []),
        button("Use map centre", "btn", () => choosePoint(map.getCenter())),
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
      save.className = "btn primary";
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
  $("area").addEventListener("click", startAreaSearch);
  $("area").addEventListener("input", typeArea);
  // Down and Up move through the suggestions. Enter picks the first one.
  $("area-search").addEventListener("keydown", (event) => {
    const stops = [$("area"), ...$("areas").querySelectorAll(".area")];
    const at = stops.indexOf(event.target);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && at >= 0) {
      event.preventDefault();
      if (at === 0 && $("areas").hidden) startAreaSearch();
      else stops[at + step]?.focus();
    } else if (event.key === "Enter" && at === 0) {
      event.preventDefault();
      if ($("areas").querySelector("h3")?.textContent === "Places") stops[1].click();
    }
  });
  $("update-home").addEventListener("click", () => startPlacing("home"));
  $("restore-home").addEventListener("click", () => {
    $("toast").hidden = true; // an old Undo would add Home a second time
    const index = places.findIndex((p) => p.id === "home");
    if (index < 0) places.unshift(sampleHome());
    else Object.assign(places[index], { lat: data.home.lat, lng: data.home.lng, area: undefined });
    setActive("home");
  });
  // Searching only moves the map while the list is showing.
  const search = () => {
    render(false);
    if (!selectedId) fit();
  };
  $("search").addEventListener("input", search);
  $("radius").addEventListener("input", search);
  $("places-menu").addEventListener("toggle", () => {
    if ($("places-menu").matches(":popover-open")) return;
    if (placing) stopPlacing();
    stopAreaSearch();
    renderFilters();
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && placing) stopPlacing(); });
  $("places-menu").addEventListener("beforetoggle", (event) => {
    if (event.newState !== "open") return;
    const menu = $("places-menu");
    const pill = $("from").getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(pill.left, innerWidth - 352)) + "px";
    menu.style.top = pill.bottom + 6 + "px";
  });
  $("filters").addEventListener("change", (event) => {
    if (event.target.id !== "radius") search();
  });
  $("mode").addEventListener("change", () => render(false));
  $("filters").addEventListener("submit", (event) => event.preventDefault());
  $("reset-filters").addEventListener("click", resetFilters);
  for (const node of document.querySelectorAll(".view-toggle button")) node.addEventListener("click", () => showView(node.dataset.view));
  narrow.addEventListener("change", () => { render(false); fit(); });
  for (const name of TABS) $("tab-" + name).addEventListener("click", () => showTab(name));
  $("tabs").addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length];
    showTab(next);
    $("tab-" + next).focus();
  });
  // Lets Enter and Space work on every pin, group and place on the map.
  $("map").addEventListener("keydown", (event) => {
    if (!["Enter", " "].includes(event.key) || !event.target.classList.contains("leaflet-marker-icon")) return;
    event.preventDefault();
    event.target.click();
  });

  render();
  fit();
}

fetch("./jobs.json?v=11")
  .then((response) => {
    if (!response.ok) throw new Error(response.status);
    return response.json();
  })
  .then(start)
  .catch((error) => {
    console.error(error);
    $("status").textContent = "Could not load the map or jobs. Check your connection and reload.";
  });
