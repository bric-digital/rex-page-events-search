# Saved Google results pages

Each `<name>.html` is a saved Google results page and `<name>.expected.json` the block list the module records for it: `[type, column, contains_ads]` per block, in page order.

The ten pages added on 2026-12-06 come from a person's own signed-out Chrome session. They keep Google's real text, ids and attributes; only scripts, styles, comments and anything the extension added are removed. Their expected block lists were corrected on 2026-12-07 to the intended result: each element on the page has its type, including the top sights, directions and full-width single-business panels, and the blocks that hold a sponsored tile have `contains_ads` true. `tests/specs/search.spec.js` reads every page in this folder that has an expected block list.

`plumbers-naperville` comes from rex-local-search's saved pages (`tests/data/`), saved on 2026-12-06, and is kept the same way. Its top area holds the location line, a sponsored local services strip, a group of two text ads and the local pack in one container, and a second group of two text ads sits among the results, so it shows grouped results being split into one block each.

The other pages are older copies with made-up words in place of the text. Their ids and attribute values can be made up too, so do not write a selector from them.
