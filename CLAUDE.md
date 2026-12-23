# Project rules

- This site is hosted on GitHub Pages from the root of the main branch.
- Live link: https://vanshikaac.github.io/linkedin_map_app/
- Keep index.html in the root. Use only HTML, CSS and JavaScript with relative paths. No server code.
- The map is Leaflet with OpenStreetMap tiles, styled pale grey in style.css (keep the OpenStreetMap credit visible). CARTO Positron was considered but needs an API key. Ask me before changing the map library or tile provider.
- Commute routes come from FOSSGIS's free OSRM server (routing.js): no key, at most one request a second, light use only, and keep its credit visible. Never show a straight-line distance as a road distance.
- When a .css, .js or jobs.json file changes, raise the `?v=` number on its link so visitors don't get an old cached copy.
- The site is labelled "unofficial concept". Don't use LinkedIn's logo.
- Keep job data in jobs.json in this folder. Use made-up sample data, clearly labelled, unless I give you real data. Don't scrape LinkedIn or other sites.
- Never put secret keys, passwords or personal data in the files. If a map needs a public browser key, tell me first and explain how to restrict it to my site.
- Don't push unless I say "go live".
- When I say "go live", check for secrets, then commit all changes, push to main and give me the live link.
