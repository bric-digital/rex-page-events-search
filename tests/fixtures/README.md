# Saved Google results pages

Each `<name>.html` is a saved Google results page and `<name>.expected.json` the block list the module records for it: `[type, column, contains_ads]` per block, in page order.

The ten pages added on 2026-12-06 come from a person's own signed-out Chrome session. Scripts and styles are removed, words are replaced with made-up words except the labels detection reads, and only the attributes the older fixtures carry are kept. Their expected block lists were corrected on 2026-12-07 to the intended result: each element on the page has its type, including the top sights, directions and full-width single-business panels, and the blocks that hold a sponsored tile have `contains_ads` true. `tests/specs/search.spec.js` reads every page in this folder that has an expected block list.
