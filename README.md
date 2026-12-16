# rex-page-events-search

Current release: `v0.1.0`. Versions follow rex-core's rule: [RELEASING.md](https://github.com/bric-digital/rex-core/blob/main/RELEASING.md).

A REX module that records how a search results page is laid out and used: which result blocks were on screen, how much of each and for how long, and which were clicked. It extends rex-page-events, which records the general page, tab and click events. BRIC decided each rule below.

rex-search-mirror records the results a search returned: each organic result's title, displayed address and link, as the page showed them. It does not record whether a participant saw or clicked a result. This module records that: every block on the page, from the top row to the right-hand panel, how much of each was on screen and for how long, and each click with the block it was in. The records of the two modules can be joined on a result's `link`.

It is its own module because it is conceptually distinct and wanted on its own: a host can record what a search showed with rex-search-mirror, add how it was seen and used with this module, or use either alone.

Google is the default site, built in. A host can add other sites (see Adding a site).

## Install

```
npm install github:bric-digital/rex-page-events-search
```

Entry points:

- `@bric/rex-page-events-search/browser`: the browser part, which records. Import it in the host's browser bundle.
- `@bric/rex-page-events-search/service-worker`: the service worker part, which adds `tab_id` and `window_id` to each record and sends it to rex-core as a `persistEvent` message. Import it in the host's service worker.

Reference each imported plugin in the entry file, for example by logging it, so the bundler keeps it.

## What a host must provide

- **rex-page-events.** It comes in through this package: importing either part also registers the matching part of rex-page-events.
- **rex-page-manipulation with the label rules.** The module finds blocks by the label classes that rex-page-manipulation adds to the page. The host loads rex-page-manipulation and puts the label rules below in its `page_manipulation` configuration. Without them the module records page views with no blocks.
- **Host permissions.** The manifest needs `https://www.google.com/*`. Each added site needs its own host permission in the host's manifest, and each one changes the install warning. The module requests no permissions.
- **Configuration.** `page_events_search.enabled: true`. The module is off without it.

## Label rules

These are the rules for Google, as a `page_manipulation` section. A host that already has a `page_manipulation` section adds the block under `page_elements` to it.

```json
{
  "enabled": true,
  "page_elements": [
    {
      "base_url": "https://www.google.com/search",
      "actions": [
        {
          "selector": ":has(> #center_col) > :not(#center_col, #rhs):not(script, style, noscript, link, meta, template):has(img), :has(> #center_col) > :not(#center_col, #rhs):not(script, style, noscript, link, meta, template):not(:has(img)):not(:trimmedTextEquals(\"\\s*\"))",
          "action": "add_class",
          "class_name": "rex-serp-block-top"
        },
        {
          "selector": "#tads > *:not(script, style, noscript, link, meta, template):has(img), #tads > *:not(script, style, noscript, link, meta, template):not(:has(img)):not(:trimmedTextEquals(\"\\s*\")), #rso > :not(:has(> :has([data-rpos]) ~ :has([data-rpos]))):not(script, style, noscript, link, meta, template):has(img), #rso > :not(:has(> :has([data-rpos]) ~ :has([data-rpos]))):not(script, style, noscript, link, meta, template):not(:has(img)):not(:trimmedTextEquals(\"\\s*\")), #rso > :has(> :has([data-rpos]) ~ :has([data-rpos])) > *:not(script, style, noscript, link, meta, template):has(img), #rso > :has(> :has([data-rpos]) ~ :has([data-rpos])) > *:not(script, style, noscript, link, meta, template):not(:has(img)):not(:trimmedTextEquals(\"\\s*\")), #bottomads > *:not(script, style, noscript, link, meta, template):has(img), #bottomads > *:not(script, style, noscript, link, meta, template):not(:has(img)):not(:trimmedTextEquals(\"\\s*\")), #bres > * > *:not(script, style, noscript, link, meta, template):has(img), #bres > * > *:not(script, style, noscript, link, meta, template):not(:has(img)):not(:trimmedTextEquals(\"\\s*\"))",
          "action": "add_class",
          "class_name": "rex-serp-block-main"
        },
        {
          "selector": "#rhs:not(script, style, noscript, link, meta, template):has(img), #rhs:not(script, style, noscript, link, meta, template):not(:has(img)):not(:trimmedTextEquals(\"\\s*\"))",
          "action": "add_class",
          "class_name": "rex-serp-block-right"
        },
        {
          "selector": "[role=\"dialog\"]:has(#local-place-viewer)",
          "action": "add_class",
          "class_name": "rex-serp-local-panel"
        }
      ]
    }
  ]
}
```

- `rex-serp-block-top`, `rex-serp-block-main` and `rex-serp-block-right` mark the candidate blocks of the top row, the main column and the right-hand panel. Candidates are taken in that order. A candidate inside another candidate is part of the outer one, and a candidate with no shown text or image is skipped.
- `rex-serp-local-panel` marks the dialog that shows a local pack listing (see Local pack panel).

## Adding a site

A site is a subclass of `SearchSite`, registered with the browser part:

```ts
import searchPlugin, { SearchSite, type BlockRules } from '@bric/rex-page-events-search/browser'

class ExampleSite extends SearchSite {
  identifier(): string { return 'example' }
  onSite(location: Location): boolean { return location.host === 'search.example.org' && location.pathname === '/results' }
  extractQuery(location: Location): string { return new URL(location.href).searchParams.get('q') ?? '' }
  recordedUrlParameters(): string[] { return ['q'] }
  labelClassPrefix(): string { return 'example-' }
  blockRules(): BlockRules { /* labels, types, fields and flags */ }
}

searchPlugin.registerSearchSite(new ExampleSite())
```

- `identifier()` names the site. It is the `engine` of every record and the key of the site's settings under `page_events_search.sites`.
- `onSite(location)` says whether a page is one of the site's results pages. The first registered site that matches records the page; Google is first.
- `extractQuery(location)` gives the query, and `recordedUrlParameters()` the address parameters kept in `search_url`.
- `labelClassPrefix()` is the start of every label class the site's rules add. Adding such a class to the page makes the module look at the page again at once. A site without a prefix does not start, and the module logs that it could not start.
- `blockRules()` gives the block labels with their columns, the ordered block types, the fields and flags, the types that carry fields, and the heading selector.
- `linkRole`, `itemPosition` and `panelBlockType` are optional. Without them a click records no `link_role`, and a click outside every block is `type: none`. A click in a block whose type has a listing rule (see `listing_rules`) takes `item_position` and `item_name` from that rule; in other blocks, `itemPosition` gives `item_position`.

The host also adds the site's host permission to its manifest, a `page_manipulation` rule block for the site's pages, and any settings under `page_events_search.sites.<identifier>`.

## Configuration

The browser part reads the configuration when a page loads, so a change reaches pages loaded after it, not pages already open. Every setting has a default, and a site entry sets only what a study changes. A setting of the wrong type or out of range, such as a `visibility_step` of 0, is ignored, its default kept, and a warning names it. Settings are merged in this order: the defaults, then `sites.default`, then the site's own entry, such as `sites.google`.

```json
"page_events_search": {
  "enabled": true,
  "sites": {
    "default": { "record_clicks": true },
    "google": { "unclaimed_block_types": [] }
  }
}
```

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | When false the module records nothing. |
| `debug` | `false` | Log the module's configuration to the page console. |
| `sites.<site>.visibility_step` | `0.02` | Exposure is reported at every multiple of this share of a block. |
| `sites.<site>.coalesce_ms` | `250` | Visibility changes for one block within this many milliseconds become one exposure record, with the latest values. |
| `sites.<site>.record_clicks` | `true` | Record clicks. When false, clicks are neither recorded nor claimed. |
| `sites.<site>.compensate_sticky_header` | `true` | Leave a fixed or sticky header out of the visible area. |
| `sites.<site>.unclaimed_block_types` | `[]` | Block types whose clicks are recorded but not claimed (see Claims). |
| `sites.<site>.query_check_ms` | `500` | Milliseconds between checks for a new search in the same tab. |
| `sites.<site>.block_check_ms` | `250` | After the page changes, its blocks are checked again within this many milliseconds. |
| `sites.<site>.geometry_step_px` | `10` | A block whose box moves or changes size by at least this many pixels is recorded again, with `change: resized`. |

`<site>` is `default` or a site's identifier. `config.sample.json` lists every setting with its default.

### Rule overrides

Google's rules ship as module defaults, and a study can adjust them during data collection without a new release. Overrides are read only from a site's own entry, such as `sites.google`. An override under `sites.default` is ignored and logged. Sites added by a host take no overrides unless they implement `configured`.

| Key | Default | Meaning |
|---|---|---|
| `host` | `www.google.com` | The host of the site's results pages, compared in lower case. |
| `path` | `/search` | The path of the site's results pages. A link to this host and path has `link_role: search`. |
| `query_parameter` | `q` | The address parameter that holds the query. |
| `recorded_url_parameters` | `q`, `udm`, `tbm`, `start` | The address parameters kept in `search_url`. Configuration can only remove parameters from the default list; a parameter not in it is ignored and logged. The query parameter is always kept, in the place of `q`. |
| `link_texts.<role>` | `Website`, `Schedule`, `Directions`, `Call` and `Call us` | For `website`, `schedule`, `directions` and `call`: the whole link texts that give a link that role. A configured list replaces the default list. |
| `block_types` | Google's list, in `config.sample.json` | The block types in the order they are tried. The first type that matches a block gives its `type`; a block no type matches is `unknown`. A configured list replaces the default list whole, in its own order. |
| `fields.<name>` | Google's fields, in `config.sample.json` | How a recorded field is read: `selector` (a jQuery selector for the element inside the block), `attribute` (the attribute that holds the value; without it, the element's text) and `enabled` (when `false`, the field is recorded as `null`). Only `link`, `title`, `citation`, `site_name` and `snippet` can be changed. |
| `block_labels.<name>` | `top`, `main` and `right`, in `config.sample.json` | A label class that marks candidate blocks (`class_name`) and the `column` recorded for them. An override replaces the parts it gives, a new name adds a label (with both parts), and `enabled: false` removes one. Labels are taken in their order, new ones last. |
| `listing_rules.<block type>` | `ad`, `local_pack`, `hotel_pack`, `business_panel`, `knowledge_panel` and `ai_overview`, in `config.sample.json` | How the listings of a block type are read: `item` (a CSS selector for one listing; one that starts with `:scope` is the block itself when the block matches it), `name` (a CSS selector for the name inside a listing, or `''` for the first line of the listing's text), `page_name` (optional: a CSS selector read from the whole page when `name` finds no text in the listing, such as a place's title shown above a right-column panel) and `sponsored` (a CSS selector; the listing is sponsored when it, or an element inside it, matches). A configured rule replaces the default for its type, `null` removes it, and any block type can be given one. A rule that lacks `item`, `name` or `sponsored`, or has a selector that does not work, is ignored and logged, and the default kept. |
| `panel` | `rex-serp-local-panel`, `local_pack` | The label class on a panel outside every block (`class_name`), and the block type a click in it counts for when no block was clicked before it (`block_type`). |
| `result_selector` | `[data-rpos]:not(#rhs *), [data-text-ad]` | A CSS selector for one result. A labeled block that holds two or more results is recorded as one block per result (see the block record). Google's knowledge panel in `#rhs` marks its own items with `data-rpos`, so the default leaves the right column out. |
| `ad_selector` | `[role="region"][aria-label="Ads"] [data-text-ad], [role="region"][aria-label="Ads"] > [data-hb]` | A CSS selector for one unit of the site's ad area, such as a text ad or a carousel. It is a block of its own when the labeled block holds anything else with a link (see the block record). |
| `fields_for_types` | `organic`, `ad` | The block types whose fields are read. Blocks of other types record their fields and `domain` as `null`. A configured list replaces the default list. |
| `button_text_types` | `ai_overview` | The block types where a click on a button that is not a link records the button's text as `button_text`. A configured list replaces the default list. |
| `flags.<name>` | Google's flags, in `config.sample.json` | `selector`: a CSS selector; the flag is `true` when the block, or an element inside it, matches it. Only `contains_ads` can be changed. |

Each block type has a `name` and any of these conditions. `has_all` must hold if given; of the others, any one is enough.

- `has`: a CSS selector that must match an element inside the block.
- `has_all`: a list of CSS selectors that must each match an element inside the block.
- `is`: a CSS selector the block itself must match.
- `first_heading`: a jQuery selector the block's first heading must match. It can use rex-core's pseudo-selectors, such as `:trimmedTextEquals`, whose argument is a regular expression matched against the whole text.
- `any_heading`: the same, for any heading in the block.

A changed label class also needs the host's label rules to add it. Adding any configured label class to the page makes the module look at the page again at once, as a class with the site's prefix does.

The way a link's role is worked out stays in code; only the texts it looks for can be configured. Listings are read by `listing_rules`.

Configuration cannot add a field or a flag: a new name is ignored and logged, and the record keeps the same keys. A field or flag override changes only the items it names. A selector can still point an existing name at any element, so code review decides which names are recorded, and the configuration decides their content.

A configured list pins the rules: a later change to the module's default list does not reach a host that configured its own list, for example by copying the one in `config.sample.json`.

Overrides are checked once, when the page loads. Each configured selector is tried on a small element with text, with the engine it runs in: the browser's own for `has`, `has_all`, `is` and flags, jQuery for headings and fields. An unusable override is ignored, its default is kept, and a warning names it. For `block_types`, one unusable item makes the whole list ignored, because a partial list would change the order. A rule that passes that check but fails on a page switches that page to the default rules, with one warning, until the page is loaded again. Block records made after the switch have `block_rules: default`, so a `retyped` or `moved` record that the switch caused can be told from one the page caused.

Changing a rule during a study changes what a recorded value, such as `type`, means from that point. Collectors built on rex-data-collection, such as rex-local-download, store a `configuration-hash` in each record's metadata, which tells which configuration a record was made under.

## Records

Each record is a `persistEvent` message with the record's `name`, `source` `rex-page-events-search`, the time in `when`, and the fields below in `payload`. Every payload has:

| Field | Meaning |
|---|---|
| `page_view_id` | One results page view: from the page load, a new search in the same tab, or a return through the back and forward cache, until the page is left or the next search starts. |
| `query` | The page view's query. |
| `engine` | The site's identifier, such as `google`. |
| `elapsed_ms` | Milliseconds since the page view started: a duration, not a time. |
| `tab_id`, `window_id` | The tab and window, added by the service worker part. Join with rex-page-events on `tab_id` and time. |

The message's `when` is the time the service worker part received the record, a rex-core `DateString`.

### Page record (`page-events-search-page`)

`phase` is `start` or `end`. A start record also has `start_reason` (`load`, `query_change` or `bfcache_restore`), `search_url` (the page address with only the recorded parameters kept), `viewport_width`, `viewport_height`, `tab_visible`, `window_focused` and `page_language` (the `lang` attribute of the results page's `<html>` element, such as `en`, or null when the page has none). `page_language` is the language the site says it showed the page in, so analysis can find page views in a language other than the one the study's rules expect. After a search in the same tab, the old results stay in the page until the site replaces them; they are not found again in the new page view.

### Block record (`page-events-search-block`)

`change` is `found`, `moved`, `resized`, `removed` or `restored`. A block whose type changes is recorded as `removed`, and what is in its place as a new block, `found` with its own `block_id`; so when rex-local-search swaps its result into a block's place, a click on that result is never recorded under the block it replaced. A block is recorded as `resized` when, at a check of the page's blocks, its top or either size differs from its last record by at least `geometry_step_px`, or it gained or lost its rendered box, and nothing else about it changed. Content added above the results, such as a late AI Overview, gives every block below it one `resized` record. The blocks are checked after elements are added or removed, after a tracked block changes size (including being hidden or shown), and after the window is resized. The record also has `block_id`, `type`, `column` (`top`, `main` or `right` for Google), `position` (1-based, in page order), `type_position` (1-based, among blocks of the same type), `block_rules` (`configured` when the site's own entry has rule overrides and they are in use, `default` otherwise), `top_px` (the distance in CSS pixels from the top of the page to the top of the block, as rendered), `height_px` and `width_px` (the block's rendered size), the fields `link`, `title`, `citation`, `site_name` and `snippet` (the description Google shows under the title), and the flag `contains_ads`. Fields are null except for `organic` and `ad` blocks (see `fields_for_types`). An ad's `link` is the advertiser's address from its title link, which Google replaces with its own `/aclk` redirect only when the link is pressed; an ad has no `snippet`. `domain` is the result's host name, lowercase and without a leading `www.`: from `link` when it is a direct address off Google, or a `/url?` redirect whose `q` or `url` parameter is one; otherwise from the address at the start of `citation`. A link to an opaque redirect, such as `/goto?`, gives no domain, so a result with such a link and no displayed address has `domain` null. Like the fields, `domain` is null except for `organic` and `ad` blocks. A block with no rendered box, such as one hidden by `display: none`, has `top_px` null and both sizes 0. `position` is the order in the page as sent; `top_px` is where the block was drawn, after anything the page or another module added, moved or hid. A removed block keeps the geometry it last had.

A labeled block that holds two or more results, as `result_selector` defines them, is recorded as one block per result, in the labeled block's column, however deeply the site nests them. A result inside another result counts as part of the outer one. A part of the labeled block beside its results that holds a link, such as a strip of sponsored local services, is a block of its own; text beside them with no link, such as a "Sponsored results" heading, belongs to no block. A unit of Google's ad area, as `ad_selector` defines it, such as a Sponsored places or Tickets & Tours carousel, is a block of its own even when it is the only result, as long as something else with a link, such as a local pack, is in the same labeled block. A sponsored row inside a local pack stays part of the pack. `position` counts each result as its own block. A labeled block that holds one result or none stays one block, and so does a labeled block that is itself a result. When a block's results change after it is found, for example when a second ad is added to a group of one, the old block is recorded as `removed` and the new ones as `found`, although the old block's element may still be on the page; a click in a removed block is recorded as outside every block.

Google replaces an ad's title link with its `/aclk` redirect when the link is pressed. A block check after that reads the changed `link`, so the ad gets a `moved` record whose `link` is the redirect, and its `domain` comes from the displayed address only. The ad's earlier records and the click keep the advertiser's address.

A block whose type has a listing rule carries `listings`: the places it shows, in page order, each `{ position, name, sponsored }`. `position` is 1-based, `name` is the listing's name or `null` when it has none, leaving out the text of any dialog inside it, such as Google's ad menu, and `sponsored` says whether the listing is marked as an ad. In a local pack layout whose listings carry no ad marker, `sponsored` is `false` for every listing: `false` there means not marked, not known to be unsponsored. On Google these are the cards of an ad carousel (an `ad` block of any other kind has `listings: []`), the businesses or other places in a local pack (in every layout: Places, Businesses and a chain's Locations), the hotels in a hotels pack, and the place of a single-place panel, including one in the right column, named from the title above the columns when the panel itself shows no name. In an AI Overview, the listings are the place cards that have a Directions link. A local pack or hotels pack lists only its rows that hold text; a map pin is not a listing. The card Google adds in an `article` when a listing is opened is not a listing either. A right-column panel that is not about a place has `listings: []`. A block whose type has no listing rule has no `listings` field. The listings of an `ad` block also have `domain`, the advertiser's domain, or `null` when the card does not give one, as in Sponsored places. A change in the listings gives a `moved` record.

On Google, types are checked in order, most specific first, and the first match wins. A sponsored listing does not make a block an ad; `contains_ads` records it. A result that rex-local-search writes in place of a local element (class `rex-local-search-collapsed`), or a block that holds one, is typed `treated_result`; when the element it replaced held an ad, it carries `data-rex-local-search-contains-ads="true"`, which Google's `contains_ads` counts. Positions are those of the page as shown, after any such change. Heading text is matched with rex-core's `:trimmedTextEquals`, whose argument is a regular expression matched against the whole text. `site_name` is found by the page's structure, because Google obfuscates its class names.

### Exposure record (`page-events-search-exposure`)

`block_id`, `type`, `position`, `link`, `fraction` (the share of the block on screen, below any sticky header), `visible_px`, `viewport_height`, `header_px` and `tab_visible`. When a page view ends, every block still on screen gets a record with `fraction` 0, so each exposure run has an end.

### State record (`page-events-search-state`)

`state` is `hidden`, `visible`, `blur` or `focus`: the tab was hidden or shown, or the window lost or gained focus.

### Header record (`page-events-search-header`)

`header_px`: the height of whatever is pinned across the top of the viewport, measured when the page view starts and after scrolling or resizing.

### Click record (`page-events-search-click`)

A link is an `a[href]` element or an element with `role="link"`.

Each click on the results page makes one `page-events-search-click` record. This includes right clicks, clicks with other buttons, and clicks outside every block. The record has no button field. The button is `click_type` on rex-page-events' `click` record, which shares the `click_id`. Counting click-through from these records alone counts every right click and every click on blank space, so join on `click_id` and filter on `click_type`.

| Field | Meaning |
|---|---|
| `click_id` | The same ID as the `click_id` on rex-page-events' `click` record for that click. |
| `type` | The type of the block the click is in, or `none` outside every block. |
| `block_id`, `position`, `link` | The block's ID, its position on the page and its link. Absent when `type` is `none`. |
| `on_link` | Whether the click was on a link with an address (`a[href]`). A click on a `role="link"` element, such as a panel Directions link, records `on_link: false`. |
| `link_role` | Which part of a result the click was on, for any link, and for a Call button that is not a link. Absent otherwise. A panel Directions link (`role="link"`) records `on_link: false` and `link_role: directions`. |
| `item_position`, `item_name` | The 1-based position and the name of the listing the click is in, as the block's `listings` give them. Absent outside a listing. |
| `item_domain` | The advertiser's domain of the ad carousel card the click is in. Absent when the card gives none, and outside an ad carousel. |
| `button_text` | The text of the button (`role="button"`) the click is on, in a block type listed in `button_text_types` (by default `ai_overview`, where a business named in the answer's text is a button). Absent for a click on a link, off every button, inside a listing (which `item_name` names), in the local pack panel, or in another block type. |
| `page_view_id`, `query`, `engine`, `elapsed_ms` | The results page view, its query, the site and the milliseconds since the view started. |

A click outside every block, such as a click on the menu at the top right, has `type: none` and no block fields. A click inside a dialog that is not the local pack panel is also `type: none`.

#### link_role

| Value | The click was on |
|---|---|
| `main` | A result's title link: a link around an `h3`, or a link inside a heading, as in Sponsored Results ads. A click on the title text or an image inside the link counts for the link. |
| `website` | A Website button. |
| `directions` | A Directions link, or any link to Google Maps directions. |
| `call` | A `tel:` link, or a button or other control labeled Call or Call us, such as an ad's Call us. A control that is not a link records `on_link: false` and is not claimed, since it opens no page. |
| `schedule` | A Schedule link, such as one in an ad. |
| `search` | A link to the results page (`/search` on www.google.com) from any block: a follow-up search, such as one in People also search for, People also ask or an AI answer, or a local pack's More places. Claimed like any other link. |
| `sitelink` | Another link inside an organic result. |
| `other` | Any other link in a block that is not organic. |

The role comes from the link that encloses the click. Website, Directions, Schedule and Call are recognized by their English text, which `link_texts` can change (see Rule overrides).

#### item_position

A local pack lists several places. `item_position` is the 1-based place of the listing a click was in, counted among the block's listings in page order, and `item_name` is its name, the same as in the block's `listings`. A click on a part of the block outside every listing, such as More places, has neither. Every listing counts, sponsored ones and ones without a Directions link included, so a place below a sponsored row has a position one higher than its place among the unsponsored ones. Versions before listing rules counted only listings with a Directions link.

#### Local pack panel

Clicking a local pack listing opens a panel. Other blocks can open the same panel, such as a business named in a People also ask answer. Google shows it in a dialog outside every block. The host's label rules label that dialog with `rex-serp-local-panel`:

```json
{
  "selector": "[role=\"dialog\"]:has(#local-place-viewer)",
  "action": "add_class",
  "class_name": "rex-serp-local-panel"
}
```

A click inside the labeled panel is recorded as a click in the block last clicked in this page view, which is the block that opened it. When that block has listings, the click carries the `item_position` and `item_name` of the listing last clicked in it. A click in the panel before any block was clicked, for example when the panel was opened from the keyboard, is recorded as a click in the local pack with no `item_position`. Without the rule in the configuration, a panel click is `type: none`.

## The page view on the page

Other modules in the same page can link their own records to the current page view without importing this one. While a page view lasts, the results page's `<html>` element has the attribute `data-rex-search-page-view-id`, whose value is the view's `page_view_id`. The attribute is removed when the view ends. Each time a view starts, after the attribute is set, the module dispatches a `rex-search-page-view` event on `document`, with `detail` `{ page_view_id, start_reason }`. A module that records once per page load reads the attribute; one that also follows later views in the same document, such as a return through the back and forward cache, listens for the event.

## Claims

The module tells rex-page-events which clicks are search results. A click is claimed when it is on a link, as defined above, inside a block, or inside the local pack panel. The claim carries no destination: the record's `click_id` and `claimed: true` on the `click` record say it was a result.

- Every block type is claimable. `unclaimed_block_types` on a site lists block types whose clicks are recorded but not claimed. The default is an empty list.
- A click outside every block is never claimed.
- A click that is not on a link is never claimed. A `role="link"` element is a link, so a click on one is claimed even though `on_link` is false.

## When `enabled` changes

The browser part checks `enabled` when a page loads. A page loaded while `enabled` is false installs no listener and records nothing. A page already open when `enabled` turns false keeps recording until it is closed, so its records end normally. The service worker part passes on every record it receives.

## Logging

Lines start with `[rex-page-events-search]`.

- `Requires ...`, naming rex-page-events, in the console of every page the browser part runs on, and in the service worker console, when the module starts.
- `Configuration:`, with the module's section, in the page console when `debug` is true.
- `no block labels in this page view`, when a page view ends without any block label: the label rules did not run or did not match. It is logged at the debug level, which Chrome's console hides by default.
- A warning, which Chrome's console shows by default, for `could not start` and `sendMessage failed`, for each ignored setting or override, naming it, and for a configured rule that failed on a page.

## Limits

- By default, Website, Directions, Schedule and Call are recognized by their English text (a link to `/maps/dir` is recognized for Directions whatever the language). On a Google page in another language, a Website or Schedule button is recorded as `main` or `other`, a Directions link without a Maps address as `other`, and a Call button gets no role.
- A panel click with no block clicked first counts for the local pack and has no `item_position`.
- A panel click counts for the block last clicked, even if the panel was opened some other way after that click.
- A click is not seen by either module when a page listener on `window` that runs first stops the event.
- A listing is marked sponsored by the selector in its rule, `[data-is-ad]` on Google. A sponsored listing Google marks some other way is recorded as `sponsored: false`.
- A listing's name comes from its name selector, or from the first line of its text when the selector is empty or finds no text. A row with no text at all is not a listing.
- A link inside a shadow root is not seen as a link.
- Exposure is reported in steps of `visibility_step`, and changes within `coalesce_ms` become one record, so a block that passes the screen faster than that may get fewer records.
- The sticky header is found by sampling three points along the top edge of the viewport. Something pinned there that is narrower than half the viewport, or that reaches the middle of the viewport or lower, is not counted as a header.
- The browser part waits for rex-core's configuration for 60 seconds, then a further second, and then records nothing on that page. Nothing is recorded before the configuration arrives.
- A page that Chrome prerenders is recorded only once it is shown.
- After the page changes, the blocks are checked within `block_check_ms`, even when the page keeps changing, so a page that never settles is still checked.

## Testing

```
npm install
npx playwright install chromium
npm test
```

`npm test` builds the test extension in `tests/extension/` and runs the specs in `tests/specs/` against saved Google pages in `tests/fixtures/`, served with every other request blocked. The pages in `tests/fixtures/listings/` cover the place layouts, each with a `.listings.json` file of the listings it should give; their README says where each page came from. `npm run build` type-checks the source, and `npm run lint` lints it. Tests run one at a time, because each starts its own browser with the test extension installed.

## License

Apache 2.0. See `LICENSE`.
