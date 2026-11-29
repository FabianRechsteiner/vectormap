# Website inventory and shared design

The site is a static website. Existing paths are retained during the redesign.

| Page | Purpose | Redesign status |
| --- | --- | --- |
| `/` | Introduction, live map and entry points | Petrol homepage |
| `/dataset/` | AV coverage, PMTiles and searchable `av.json` layers | Shared editorial design |
| `/maps/` | Main map, module overview and examples | Shared editorial design |
| `/styles/` | Style documentation and previews | Existing design; future migration |
| `/about/`, `/licenses/` | Project and source information | Existing design; future migration |
| `/maps/map/` | Complete interactive map | Application UI; review separately |
| `/maps/base/`, `/maps/basemaps/`, `/maps/search/`, `/maps/compare/` | Focused map examples | Application UI; retain functionality |
| `/offline.html` | Offline fallback | Existing design; future migration |

## Shared design

`assets/css/tokens.css` defines colours, typography, widths and radii for light and dark themes. `assets/css/pages.css` adapts the existing editorial page components to these tokens; it is loaded after `style.css` on migrated pages. `theme.js` stores the visitor's preference, and `navigation.js` controls the mobile menu. The homepage has its own layout in `home.css` using the same tokens. Future pages should adopt the shared assets and navigation while preserving their content, links and interactive behaviour. Motion must respect `prefers-reduced-motion`.
