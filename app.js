// Roads and rail lines are longer than a straight line, so pad the distance.
const DETOUR = 1.3;

const $ = (id) => document.getElementById(id);
const narrow = window.matchMedia("(max-width: 900px)");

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

function bookmarkIcon() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M6 3h12v18l-6-4.5L6 21z");
  svg.append(path);
  return svg;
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
  let renamingId = null;
  let placing = null; // { id: place being moved, or null for a new place; point }
  let needsFit = false;

  const map = L.map("map").setView([data.home.lat, data.home.lng], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  const radiusCircle = L.circle(map.getCenter(), { radius: 40000, color: "#0a66c2", weight: 1, fillOpacity: 0.04, interactive: false });
  const route = L.polyline([], { color: "#000", weight: 3, dashArray: "6 8", interactive: false }).addTo(map);
  const placeLayer = L.layerGroup().addTo(map);
  const preview = L.layerGroup().addTo(map);
  const facilityLayer = L.layerGroup();
  // Nearby places sit within 1 km, so only draw them once zoomed in enough to tell them apart.
  const toggleFacilities = () => (map.getZoom() >= 14 ? facilityLayer.addTo(map) : facilityLayer.remove());
  map.on("zoomend", toggleFacilities);

  const pin = (className, size) => L.divIcon({ className: "pin " + className, iconSize: [size, size] });
  const clusters = L.markerClusterGroup({
    maxClusterRadius: 40,
    showCoverageOnHover: false,
    iconCreateFunction: (cluster) => L.divIcon({ html: String(cluster.getChildCount()), className: "cluster", iconSize: [34, 34] }),
  }).addTo(map);

  const jobMarkers = new Map(
    data.jobs.filter((job) => job.workplace !== "Remote").map((job) => {
      const label = `${job.title}, ${job.area}`;
      const marker = L.marker([job.lat, job.lng], { icon: pin("", 18), title: label, alt: label });
      marker.on("click", () => (placing ? choosePoint(marker.getLatLng()) : select(job.id)));
      return [job.id, marker];
    })
  );

  for (const mode of data.modes) $("mode").append(new Option(mode.label, mode.id));

  const active = () => places.find((place) => place.id === activeId) || places[0] || null;
  const metres = (place, job) => L.latLng(place.lat, place.lng).distanceTo([job.lat, job.lng]);
  const oneWay = (job, mode) => Math.round(mode.base + mode.perKm * (metres(active(), job) / 1000) * DETOUR);
  const monthly = (job, mode) => oneWay(job, mode) * 2 * data.workingDays;
  const chosenMode = () => data.modes.find((mode) => mode.id === $("mode").value);
  const categories = () => [...document.querySelectorAll('input[name="category"]:checked')].map((box) => box.value);
  const isRemote = (job) => job.workplace === "Remote";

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
  function render() {
    // Lists are rebuilt below, so remember which control had keyboard focus.
    const focusKey = document.activeElement?.dataset.key;
    const visible = visibleJobs();
    if (!visible.some((job) => job.id === selectedId)) selectedId = null;
    const selected = data.jobs.find((job) => job.id === selectedId);

    renderFilters();
    renderPlaces();
    renderList(visible);
    renderMap(visible, selected);
    renderDetails(selected);

    if (focusKey) document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  function renderFilters() {
    const from = active();
    $("from").replaceChildren(...(places.length ? places.map((p) => new Option(p.name, p.id)) : [new Option("No saved places", "")]));
    $("from").value = from ? from.id : "";
    $("from").disabled = !from;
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
          distances = places.map((p) => `${p.name} ${km(metres(p, job))}`).join(" · ");
          if (from) cost = `About ${rupees(monthly(job, mode))}/month from ${from.name} by ${mode.label.toLowerCase()}`;
        }
        const text = el("span", "",
          el("strong", job.title),
          withClass(el("span", job.company), "line"),
          withClass(el("span", `${job.area} (${job.workplace}) · ${job.type}`), "line muted"),
          withClass(el("span", distances), "line"),
          withClass(el("span", cost), "line"),
          withClass(el("span", posted(job.postedDaysAgo)), "line small")
        );
        const card = button("", "job", () => select(job.id));
        card.append(withClass(el("span", job.company[0]), "logo"), text);
        card.dataset.key = "job-" + job.id;
        card.setAttribute("aria-current", job.id === selectedId);

        const mark = button("", "bookmark", () => toggleSaved(job));
        mark.append(bookmarkIcon());
        mark.dataset.key = "save-" + job.id;
        mark.setAttribute("aria-pressed", saved.has(job.id));
        mark.setAttribute("aria-label", `Save ${job.title} at ${job.company}`);
        return el("li", "", card, mark);
      })
    );
  }

  function renderMap(visible, selected) {
    const from = active();
    if (from) radiusCircle.setLatLng([from.lat, from.lng]).setRadius(Number($("radius").value) * 1000).addTo(map);
    else radiusCircle.remove();

    placeLayer.clearLayers();
    for (const place of places) {
      const isActive = place === from;
      const marker = L.marker([place.lat, place.lng], {
        icon: pin(isActive ? "place" : "place other", isActive ? 20 : 16),
        title: place.name, alt: place.name, draggable: true, zIndexOffset: 1000,
      });
      marker.bindTooltip(el("span", place.name), { permanent: true, direction: "bottom", offset: [0, 8] });
      marker.on("click", () => (placing ? choosePoint(marker.getLatLng()) : setActive(place.id)));
      marker.on("dragend", () => movePlace(place, marker.getLatLng()));
      marker.addTo(placeLayer);
    }

    // The selected pin is kept out of the clusters so it always shows.
    clusters.clearLayers();
    for (const marker of jobMarkers.values()) marker.remove();
    for (const job of visible) {
      const marker = jobMarkers.get(job.id);
      if (!marker) continue;
      const isSelected = job === selected;
      marker.setIcon(pin(isSelected ? "selected" : "", isSelected ? 22 : 18));
      if (isSelected) marker.addTo(map);
      else clusters.addLayer(marker);
    }

    facilityLayer.clearLayers();
    const located = selected && !isRemote(selected);
    route.setLatLngs(located && from ? [[from.lat, from.lng], [selected.lat, selected.lng]] : []);
    if (located) {
      for (const place of selected.facilities.filter((p) => categories().includes(p.category))) {
        const color = getComputedStyle(document.querySelector(".dot." + place.category)).backgroundColor;
        L.circleMarker([place.lat, place.lng], { radius: 7, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 })
          .bindTooltip(el("span", `${place.name} (${place.type})`))
          .addTo(facilityLayer);
      }
    }
    toggleFacilities();
  }

  function renderDetails(job) {
    const panel = $("details");
    panel.classList.toggle("empty", !job);
    if (!job) {
      panel.replaceChildren(withClass(el("p", "Select a job to see its details, commute and nearby places."), "muted"));
      return;
    }

    const close = button("← Back to jobs", "link", () => { selectedId = null; render(); fit(); });
    const save = button(saved.has(job.id) ? "Saved" : "Save", "primary", () => toggleSaved(job));
    save.dataset.key = "details-save";
    save.setAttribute("aria-pressed", saved.has(job.id));
    const actions = withClass(el("div", "", save), "actions");

    const parts = [
      close,
      el("h2", job.title),
      el("p", `${job.company} · ${job.area} · ${job.workplace} · ${job.type}`),
      withClass(el("p", posted(job.postedDaysAgo)), "muted"),
      actions,
      el("h3", "About the job"),
      el("p", job.description),
    ];

    if (isRemote(job)) {
      parts.push(el("h3", "Location"), el("p", "This job is remote, so there is no map pin, distance or commute cost."));
      panel.replaceChildren(...parts);
      return;
    }

    actions.append(
      button("Show on map", "secondary only-narrow", () => { showView("map"); closeSheet(); }),
      button("See nearby places on map", "secondary", () => {
        showView("map");
        if (narrow.matches) closeSheet();
        map.setView([job.lat, job.lng], 15);
      })
    );

    const from = active();
    if (from) {
      const mode = chosenMode();
      const rows = data.modes.map((option) => {
        const row = el("tr", "", el("td", option.label), el("td", rupees(oneWay(job, option))), el("td", rupees(monthly(job, option))));
        if (option.id === mode.id) row.className = "chosen";
        return row;
      });
      parts.push(
        el("h3", "Distance from " + from.name),
        el("p", km(metres(from, job)) + " in a straight line"),
        el("p", `about ${km(metres(from, job) * DETOUR)} by road or rail (estimate)`),
        el("h3", `Commute by ${mode.label.toLowerCase()}`),
        el("p", "", withClass(el("span", rupees(monthly(job, mode))), "big"), " a month"),
        el("table", "", el("tr", "", el("th", "Mode"), el("th", "One way"), el("th", "Monthly")), ...rows),
        withClass(el("p", `Estimates from sample rates. Monthly means a return trip on ${data.workingDays} days. A mode may not run on every route.`), "muted")
      );
    } else {
      parts.push(el("h3", "Commute"), el("p", "Add a saved place to see distance and commute cost."));
    }

    const shown = categories();
    for (const category of shown) {
      const items = job.facilities
        .filter((place) => place.category === category)
        .map((place) => ({ ...place, distance: metres(job, place) }))
        .sort((a, b) => a.distance - b.distance)
        .map((place) => el("li", "", withClass(el("span"), "dot " + category), ` ${place.name} · ${place.type} · ${Math.round(place.distance)} m`));
      parts.push(el("h3", "Nearby " + category), el("ul", "", ...items));
    }
    if (!shown.length) parts.push(el("p", "Turn on Food, Transport or Recreation to see nearby places."));
    panel.replaceChildren(...parts);
  }

  // On a phone the details cover the screen. This hides them but keeps the job selected on the map.
  function closeSheet() {
    $("details").classList.add("empty");
    fit();
  }

  // ---------- Map view ----------
  // Zoom to the selected job, or to everything in the results.
  function fit() {
    map.invalidateSize();
    // A hidden map has no size, so fit when it is next shown.
    needsFit = !map.getSize().x;
    if (needsFit) return;

    const from = active();
    const selected = jobMarkers.get(selectedId);
    const markers = selected ? [selected] : visibleJobs().map((job) => jobMarkers.get(job.id)).filter(Boolean);
    const points = markers.map((marker) => marker.getLatLng());
    if (from) points.push(L.latLng(from.lat, from.lng));
    if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 14 });
    else if (points.length) map.setView(points[0], 12);
  }

  function showView(view) {
    document.body.dataset.view = view;
    for (const node of document.querySelectorAll(".view-toggle button")) node.setAttribute("aria-pressed", node.dataset.view === view);
    map.invalidateSize();
    if (view === "map" && needsFit) fit();
  }

  // ---------- Actions ----------
  function select(id) {
    selectedId = id;
    render();
    $("details").scrollTop = 0;
    fit();
  }

  function toggleSaved(job) {
    if (!saved.delete(job.id)) saved.add(job.id);
    store("saved", [...saved]);
    render();
  }

  function savePlaces() {
    store("places", places);
    store("active", activeId);
  }

  function setActive(id) {
    activeId = id;
    savePlaces();
    render();
    fit();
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
    if (wasActive) activeId = places[0]?.id ?? null;
    savePlaces();
    render();
    fit();
    toast(`Deleted ${place.name}.`, () => {
      places.splice(index, 0, place);
      if (wasActive) activeId = place.id;
      savePlaces();
      render();
      fit();
    });
  }

  function startPlacing(id) {
    placing = { id, point: null };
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
    L.marker(latlng, { icon: pin("place", 20), alt: "New place", zIndexOffset: 2000 }).addTo(preview);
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
    for (const box of document.querySelectorAll('input[name="category"]')) box.checked = true;
    render();
    fit();
  }

  // ---------- Events ----------
  map.on("click", (event) => choosePoint(event.latlng));
  $("add-place").addEventListener("click", () => startPlacing(null));
  $("restore-home").addEventListener("click", () => {
    const index = places.findIndex((p) => p.id === "home");
    if (index < 0) places.unshift(sampleHome());
    else Object.assign(places[index], { lat: data.home.lat, lng: data.home.lng });
    setActive("home");
  });
  $("search").addEventListener("input", () => { render(); fit(); });
  $("radius").addEventListener("input", () => { render(); fit(); });
  $("from").addEventListener("change", () => setActive($("from").value));
  $("filters").addEventListener("change", (event) => {
    if (event.target.id === "radius" || event.target.id === "from") return;
    render();
    if (["workplace", "type", "posted", "saved-only"].includes(event.target.id)) fit();
  });
  $("filters").addEventListener("submit", (event) => event.preventDefault());
  $("reset-filters").addEventListener("click", resetFilters);
  for (const node of document.querySelectorAll(".view-toggle button")) node.addEventListener("click", () => showView(node.dataset.view));
  narrow.addEventListener("change", () => fit());

  if (narrow.matches) $("places-card").open = false;
  render();
  fit();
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
