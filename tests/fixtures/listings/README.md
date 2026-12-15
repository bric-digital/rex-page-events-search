# Saved Google results pages for place listings

These pages keep Google's attributes, unlike the block pages one folder up, which keep only the attributes block detection reads. `tests/specs/listings.spec.js` reads them.

- `plumbers-naperville`, `personal-injury-attorney-chicago`, `coffee-near-me`, `starbucks-near-me`, `hotels-in-new-york`, `joes-pizza-nyc-times-square` and `seaworld-san-diego` come from rex-local-search's saved pages (`tests/data/`), saved on 2026-12-06 from a person's own signed-out Chrome session.
- `pizza-near-me`, `parks-near-me` and `personal-injury-attorney-chicago-2` were saved on 2026-12-09 from a fresh signed-out Chrome profile with a US location.
- `pizza-near-me-content-id`, `plumbers-near-me-content-id`, `starbucks-near-me-content-id`, `place-panel-restaurant`, `place-panel-landmark` and `ai-overview-places` were saved on 2026-12-12 from a test profile on live searches. In the first three, each local pack listing is a `div[data-content-id]`; the place panel pages name the place only in a header above both columns; `ai-overview-places` is an expanded AI Overview with place cards.

The pages keep Google's real text, ids and attributes; only scripts, styles, comments and anything the extension added are removed. Three pages are older copies with made-up words in place of the text: `parks-near-me`, `pizza-near-me` and `personal-injury-attorney-chicago-2`. Their ids and attribute values can be made up too, so do not write a selector from them.

`ai-overview-places` is the AI Overview section of a page, placed inside Google's `#rcnt`, `#center_col` and `#rso` containers.

Each `<name>.listings.json` lists, in block order, the blocks of the page that have listings: `{ "type": <block type>, "listings": [[<name>, <sponsored>], ...] }`.
