# Using jsCAM

Serve the repository over HTTP and open `jscut.html` (see the [README](../README.md#quick-start)). The page fits the window and never scrolls as a whole. Settings are stacked in sections: Files, Operations, Tabs and Tool (shown when an operation needs it) on the left; Material, Size, Curves and G-code on the right. Click a section heading to fold or unfold it; folded sections are remembered in the browser. Only the two side columns scroll.

New projects default to millimetres for material, tools, operations, tabs and G-code, with speeds in mm/min. Tool defaults are a 1 mm diameter, 0.25 mm pass depth and 120 mm/min cutting feed. Explicit units in saved settings are preserved.

## Navigation and zoom

Use the mouse wheel over the drawing to zoom around the pointer, or the +/− buttons to zoom from the center. Zooming out moves back towards the scene center and stops at a centered 100% view; the 100% button (**Reset view**) restores that view directly. Hold the primary mouse button and drag to pan the zoomed view; a simple click still selects a shape. Panning stays inside the global view.

## Rectangle selection

**Rectangle select** (next to the zoom buttons) turns a drag into a selection rectangle instead of panning. Press it again or Esc to return to panning; Esc during a drag cancels it.

Every visible filled shape touching the rectangle is added to the selection. Stroke-only shapes (a board outline, pad rings) are left out by default, because the area they enclose would cover the whole rectangle. The list next to the button switches to **All shapes** or to a single color (fill or stroke).

A shape wholly inside is selected as it is. A shape crossing the rectangle edge is selected as the closed area it shares with the rectangle (using its fill rule), so it can be pocketed directly. A stroke-only shape (no fill) keeps only its lines inside the rectangle. Already selected shapes are left as they are, so several rectangles can be combined; click a shape to deselect it, or use **Deselect all** next to the button.

## Multiple SVG files

The **Files** section holds several drawings in one workspace. Each checkbox shows or hides its file, clicking a file name shows that file alone, **Show all** restores them together, and × removes a file from the workspace. Every display change resets the preview to a centered, fitted 100% view. Original SVG coordinates and the shared scale stay unchanged; display changes do not change G-code offsets.

Operations and tabs keep their geometry and enabled state when a file is hidden or removed; only the drawing and its pending selection are affected. Use an operation's own checkbox to include or exclude it from the G-code. The Size section measures all loaded files, including hidden ones, so toggling visibility does not change the sizing reference.

**Save G-code…** and **Save Settings → File…** open the system "Save as" dialog in browsers that offer it (Chrome, Edge, over HTTPS or localhost), which remembers the last folder per kind of file. Other browsers download the file instead. The G-code name defaults to the first drawing's name. **Save Settings → Browser storage…** keeps a named copy in the browser; name it `preload.jscut` to load it at startup.

Saved settings include the SVG contents, file names and visibility; loading them restores the file list. Older settings still work with separately opened SVGs. SVGs are parsed inertly and stripped of scripts, animations, event and data attributes, links and external references.

Each visible file has a **Select all** button and one color swatch per solid fill or stroke color among its selectable shapes, including styles inherited from groups. Duplicate colors are combined; transparent paint, definitions and hidden shapes are excluded. A swatch replaces the selection with that color's shapes in that file only. Click **Create Operation** afterwards.

## Final size

The **Size** section sets the final **X Width** and **Y Height** in millimetres for the bounding box of all imported artwork. **Keep proportions** links the two dimensions; uncheck it to set them independently. **Apply size** resizes, **Reset size** restores the original scale. The px per inch setting in the Operations tab still determines the original physical size.

Resizing updates the artwork, selection outlines, operation geometry and tabs. It clears the selection, generated toolpaths, G-code and simulation: generate the toolpaths again before saving G-code. Tool diameter, depth, feed and tab margin stay in physical units. Settings keep the two scale factors and the linked mode.

## Laser operations

1. Open an SVG, select its shapes and click **Create Operation**.
2. Choose **Laser Cut** (contours) or **Laser Engrave** (area fill), open the operation details and set **Laser Speed** (operation units per minute), **Laser Power (%)** (0–100) and **Laser Passes** (1–1000). For Laser Engrave, set **Line Spacing** in operation units (default 0.10 mm); a smaller spacing makes the fill denser. Each operation keeps its own values; changing them regenerates the G-code without rebuilding paths.
3. In the **G-code** section, set **Laser Maximum S** to the controller's maximum power value (`$30` on GRBL; default 1000). The row appears once a laser operation exists.
4. Click **Generate** for each operation, inspect the output and save the G-code.

The output targets **GRBL 1.1 dynamic laser mode** (`M4`) with laser mode already enabled on the controller (`$32=1`). jsCAM does not configure or connect to the machine. See [GRBL's laser-mode documentation](https://github.com/gnea/grbl/blob/master/doc/markdown/laser_mode.md).

Jobs start with `M5 S0`. Each contour travels with the laser off, arms with `M4 S0` and applies its power on an actual `G1` XY move. F and S are modal: they appear on the first cut of each contour only, in their shortest form (`F600 S250`). Each contour ends with `M5 S0`, including before return-to-origin and program end. Duplicate coordinates at output precision are skipped. Power scales linearly against maximum S (25% of 1000 gives `S250`). Invalid speed, power, maximum S or coordinates clear the export and show an error. A job is limited to 2,000,000 laser moves.

**Laser Cut** follows the selected open and closed paths as drawn, including single-line lettering, without polygon union or invented closing segments. **Laser Engrave** fills the area with successive inward contours, like Pocket, using its line spacing instead of the tool diameter. Each island is filled completely before the next; holes stay unengraved. Shapes painted with a stroke and no fill (single-line text) are followed as drawn, never closed into areas, so one operation can engrave filled outlines and stroked lettering together. Each pass repeats all contours of the operation. Old `Laser` settings load as Laser Cut.

Laser operations do not handle raster images, kerf compensation, depth passes, ramps or tabs, and emit no Z moves: set focus on the machine. Export laser and milling operations as separate jobs by disabling the other type. The 3D simulation does not show laser power; inspect the XY paths and the G-code.

## Built-in generators

The **Vector Text SVG** button outlines text with one of the bundled fonts (`lib/fonts`, each with its license) at a final height in mm; the SVG contains closed contours only, no `<text>`. **Material Test** builds a power × speed grid (up to 12 × 12) with engraved legends, margin and cell gap, and previews the exact engraving paths. Both can download their SVG, and Material Test its G-code (same GRBL laser rules as above). **Add to workspace** inserts the drawing at the chosen size, 5 mm to the right of the existing artwork. Generator settings are kept in saved settings. Fonts are loaded on demand, which is one reason the app must be served over HTTP.
