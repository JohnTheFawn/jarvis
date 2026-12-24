# Dashboard design

The root URL redirects to [the scheduler](../public/scheduler/index.html) at `/scheduler/`. The visual reference is the Gibson cityscape in *Hackers* (1995). Use the rhythm of illuminated towers and thin orange connections in a modern dark interface. Shared styles live in `public/css/common.css`.

The [YouTube library](../public/youtube/index.html) uses a wireframe waveform. Both pages import `public/js/common.js` for navigation, icons and DOM helpers. Shared dashboard layout lives in `public/css/dashboard.css`. Set the page’s `--illustration` to a root-relative URL so it resolves from the shared stylesheet.

## Palette

| Use | Hex |
| --- | --- |
| Page | `#0B0D0F` |
| Surface | `#121518` |
| Raised surface | `#191D21` |
| Neutral divider | `#292E33` |
| Amber focus and selection | `#FF8A32` |
| Muted orange rule | `#75401F` |
| Main text | `#E5E7EB` |
| Secondary text | `#88929C` |
| Running | `#52D9E8` |
| Success | `#51C990` |
| Warning or retry | `#EAB464` |
| Failure | `#F06464` |

Use 1px rules, small corner radii, restrained shadows and generous contrast. Pair soft, vibrant status colors with text labels. Use system sans-serif for prose and monospace for times, IDs, cron and JSON. Reserve amber for focus, navigation and selected rows. A small execution timeline could echo the Gibson towers. Keep animation optional and respect reduced motion.

## Page structure

- The YouTube bookmark dialog uses up to 1000px. At viewport widths of 800px and above, show the thumbnail and links beside the metadata, with the description and errors spanning both columns.
- Serve vanilla HTML, CSS and JavaScript from URL-shaped directories such as `public/scheduler/index.html`. Keep page code together until separation improves readability. Share common styles through CSS variables. Favor native tables, forms, dialogs and details with minimal markup.
- Show active and total job counts, completed and failed runs over 24 hours, a job table, and recent executions. Label the time window. Show local times with UTC details and display the configured schedule timezone.
- Open job details for the next five cron occurrences, retry policy and recent history. Let users select a registered handler, edit validated options and preview their cron expression. Support creating, editing, enabling, disabling and manually triggering jobs.
- Show scheduled versus actual start, duration and error or JSON result for each run. Render server text as text, never as markup. Keep forms and selection intact during refresh.
- Use same-origin fetch against [the scheduler API](../README.md#scheduler-api). Start with five-second polling while visible, one-second local countdowns and immediate refresh after changes or tab return. Avoid overlapping requests. Show stale data and last successful refresh on disconnect. API reachability alone does not establish worker health.
- No Socket.IO, WebSocket client, frontend framework or build step. Do not expose database credentials or lease tokens to the browser.
