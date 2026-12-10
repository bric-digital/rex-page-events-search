# Saved Google results pages for place listings

These pages keep Google's attributes, unlike the block pages one folder up, which keep only the attributes block detection reads. `tests/specs/listings.spec.js` reads them.

- `plumbers-naperville`, `personal-injury-attorney-chicago`, `coffee-near-me`, `starbucks-near-me`, `hotels-in-new-york`, `joes-pizza-nyc-times-square` and `seaworld-san-diego` come from rex-local-search's saved pages (`tests/data/`), saved on 2026-12-06 from a person's own signed-out Chrome session.
- `pizza-near-me`, `parks-near-me` and `personal-injury-attorney-chicago-2` were saved on 2026-12-09 from a fresh signed-out Chrome profile with a US location.

All were scrubbed the same way: scripts, styles and comments removed, words of three or more letters replaced with made-up words except the labels detection reads, URLs scrambled except their host and the parameters detection reads, and images replaced with placeholders. Business and place names are scrubbed too, so expected names are the made-up words.

Each `<name>.listings.json` lists, in block order, the blocks of the page that have listings: `{ "type": <block type>, "listings": [[<name>, <sponsored>], ...] }`.
