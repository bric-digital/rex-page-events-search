# Saved Google results pages

Each `<name>.html` is a saved Google results page and `<name>.expected.json` the block list the module records for it: `[type, column, contains_ads]` per block, in page order.

The pages added on 2026-12-06 (`coffee-near-me`, `plumbers-near-me`, `starbucks-near-me`, `seaworld-san-diego`, `joes-pizza-nyc-times-square`, `hotels-in-new-york`, `things-to-do-in-nyc`, `boston-to-cambridge-directions`, `plumber-near-me`, `restaurants-near-me`) come from a person's own signed-out Chrome session. Scripts and styles are removed, words are replaced with made-up words except the labels detection reads, and only the attributes the older fixtures carry are kept. Their expected block lists record what the module typed on 2026-12-06, not a reviewed result: the top sights panel, the directions panel and the full-width single-business panel are typed `unknown`, and the standalone sponsored tile in `plumber-near-me` is not recorded as an ad. No spec reads these pages yet.
