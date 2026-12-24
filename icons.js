// One set of line icons (24 x 24), shared by the map and the job panel.
const ICONS = {
  bookmark: "M6 3h12v18l-6-4.5L6 21z",
  home: "M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6",
  flag: "M6 21V4h12l-2.5 4 2.5 4H6",
  briefcase: "M3 8h18v12H3zM8 8V4h8v4M3 13h18",
  route: "M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19h7a3.500 3.500 0 0 0 0-7H9a3.500 3.500 0 0 1 0-7h7",
  restaurant: "M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21v-7M17 14c-2 0-3-2-3-5s1-6 3-6z",
  cafe: "M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10.500h1.500a2.500 2.500 0 0 1 0 5H16M8.500 3v3M12.500 3v3",
  snack: "M3 11h18a9 9 0 0 1-18 0zM9 8c0-2 2-2 2-5M14 8c0-2 2-2 2-5",
  grocery: "M2 4h3l2.500 11h11L21 7H6M9 20h.01M17 20h.01",
  supermarket: "M3 10h18l-2 10H5zM8 10l3-6M16 10l-3-6M10 14v3M14 14v3",
  park: "M12 22v-9M12 16l3-3M12 17c-5 0-8-3-7-7 1-5 4-7 7-7s6 2 7 7c1 4-2 7-7 7z",
  gym: "M3 10v4M6.500 6.500v11M17.500 6.500v11M21 10v4M6.500 12h11",
  cinema: "M4 5h16v14H4zM8 5v14M16 5v14M4 9.500h4M4 14.500h4M16 9.500h4M16 14.500h4",
  sports: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.500 5.800c3.500 3.500 3.500 9 0 12.400M18.500 5.800c-3.500 3.500-3.500 9 0 12.400",
  bus: "M5 4h14v13H5zM5 11h14M8 17v3M16 17v3M8.500 14h.01M15.500 14h.01",
  train: "M8 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM5 10h14M8.500 17L6 21M15.500 17l2.500 4M9 13.500h.01M15 13.500h.01",
  metro: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 16V9l4 4 4-4v7",
  auto: "M3 16v-4l3-6h12l3 6v4zM3 12h18M7 16v3M17 16v3",
  bag: "M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2",
  health: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
  clinic: "M4 21V8l8-5 8 5v13zM12 10v7M8.500 13.500h7",
  atm: "M3 6h18v12H3zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM6.500 12h.01M17.500 12h.01",
};

// The "type" of each nearby place in jobs.json, and the icon it gets.
const TYPE_ICONS = {
  Restaurant: "restaurant", "Café": "cafe", "Snack stall": "snack", "Grocery store": "grocery", Supermarket: "supermarket",
  Park: "park", Gym: "gym", Cinema: "cinema", "Sports court": "sports",
  "Bus stop": "bus", "Railway station": "train", "Metro station": "metro", "Auto stand": "auto",
  Pharmacy: "health", Clinic: "clinic", ATM: "atm",
};

function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name] || ICONS.flag);
  svg.append(path);
  return svg;
}
