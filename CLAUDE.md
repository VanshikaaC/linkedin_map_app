# Project rules

- This site is hosted on GitHub Pages from the root of the main branch.
- Live link: https://vanshikaac.github.io/linkedin_map_app/
- Keep index.html in the root. Use only HTML, CSS and JavaScript with relative paths. No server code.
- The map is Leaflet with OpenStreetMap tiles, styled pale grey in style.css (keep the OpenStreetMap credit visible). CARTO Positron was considered but needs an API key. Ask me before changing the map library or tile provider.
- Commute routes come from FOSSGIS's free OSRM server (routing.js): no key, at most one request a second, light use only, and keep its credit visible. Never show a straight-line distance as a road distance.
- When a .css, .js or jobs.json file changes, raise the `?v=` number on its link so visitors don't get an old cached copy.
- Keep the "Unofficial student concept. Jobs, companies, fares and places are made up." line visible on every screen. I asked for the LinkedIn logo in the top bar (linkedin-logo.svg), so that label must stay with it. Never add a sign-in, password or payment form.
- Don't write "sample", "demo" or "test" on individual jobs or places. Name nearby places by type, such as "Clinic". Don't put made-up jobs under real company names.
- Keep job data in jobs.json in this folder. Use made-up data unless I give you real data. The line at the top of the page is the label. Don't scrape LinkedIn or other sites.
- Never put secret keys, passwords or personal data in the files. If a map needs a public browser key, tell me first and explain how to restrict it to my site.
- Don't push unless I say "go live".
- When I say "go live", check for secrets, then commit all changes, push to main and give me the live link.
