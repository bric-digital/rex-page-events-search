# Saved Google results pages for place listings

These pages keep Google's attributes, unlike the block pages one folder up, which keep only the attributes block detection reads. `tests/specs/listings.spec.js` reads them.

- `plumbers-naperville`, `personal-injury-attorney-chicago`, `coffee-near-me`, `starbucks-near-me`, `hotels-in-new-york`, `joes-pizza-nyc-times-square` and `seaworld-san-diego` come from rex-local-search's saved pages (`tests/data/`), saved on 2026-12-06 from a person's own signed-out Chrome session.
- `pizza-near-me`, `parks-near-me` and `personal-injury-attorney-chicago-2` were saved on 2026-12-09 from a fresh signed-out Chrome profile with a US location.

All were scrubbed the same way: scripts, styles and comments removed, words of three or more letters replaced with made-up words except the labels detection reads, URLs scrambled except their host and the parameters detection reads, and images replaced with placeholders. Business and place names are scrubbed too, so expected names are the made-up words.

`hotels-in-new-york-beside-text-ads` was saved on 2026-12-08 from a tester's Chrome with the extension running. Google put the hotels pack and the top text ads in the same top-level block. It keeps its real text, except the location line in the footer, which is blank. The extension's classes and `data-rex-*` attributes were removed, scripts, styles and comments were removed, and the absolute `https://www.google.com/` links that Chrome writes on save were made relative again, as Google serves them.

Each `<name>.listings.json` lists, in block order, the blocks of the page that have listings: `{ "type": <block type>, "listings": [[<name>, <sponsored>], ...] }`.
