# jsCAM

Browser-based CAM that turns SVG drawings into G-code for CNC milling and GRBL laser cutters.

jsCAM is a revival of [jscut](https://github.com/tbfleming/jscut) by Todd Fleming. jscut is no longer developed. jsCAM keeps its code base, its milling operations and its settings format, and brings it up to date: laser output, a multi-file workspace, better selection tools and generators. It also adds a fixed layout with foldable sections, an offline app with no cloud integrations, and tests.

## Features

Inherited from jscut:

- Milling operations Pocket, Inside, Outside, Engrave and V Pocket, with holding tabs, ramp plunge, climb or conventional cutting and union/intersect/diff/xor combination of shapes.
- Material, tool and G-code settings, with zero lower left or center, and X/Y offsets.
- 3D simulation of the milling G-code.
- Settings saved in the browser or as a `.jscut` file. jsCAM still reads jscut settings.

### Added by jsCAM

**Operations**

- **Laser Cut** follows the selected open and closed paths as drawn. It adds no polygon union or closing segments, so single-line lettering works.
- **Laser Engrave** fills areas with inward contours, one island at a time. Holes are left unengraved. Stroke-only shapes, such as single-line text, are followed as lines instead of being closed into areas.
- Each laser operation has its own speed, power (%), pass count (1–1000) and line spacing.
- Laser output targets GRBL 1.1 dynamic laser mode (`M4`, `$32=1`):
  - the laser is off on every travel;
  - power is applied only on `G1` XY moves;
  - F and S are modal and written in their shortest form;
  - Laser Maximum S matches `$30`;
  - invalid values clear the export rather than producing dubious G-code.
- **Hole** drills straight down at the center of each selected shape, in nearest-neighbor order. The preview shows the drill diameter and a center cross.
- Settings values cannot inject G-code: numbers are validated before they reach the output.

**Workspace and selection**

- Several SVG files in one workspace:
  - show, hide, show only or remove each file;
  - **Select all** per file, or one button per fill or stroke color.
- Saved settings embed the SVG files, so a project reopens with its drawings.
- **Rectangle select**:
  - a shape inside the rectangle is selected whole;
  - a shape crossing its edge is cut to the closed area it shares with the rectangle, ready to pocket;
  - a stroke-only shape crossing it keeps only its lines inside;
  - by default the rectangle takes only filled shapes, or you can pick all shapes or a single color.
- Zoom around the pointer with the mouse wheel, pan by dragging, and a reset-view button.
- Larger, padded click targets and hover feedback on thin strokes.
- The **Size** section sets the final size of all imported artwork in millimetres, with or without keeping proportions.

**Generators**

- **Vector Text SVG** turns text into closed outlines. It ships 30 bundled fonts with previews, and the output is set to a final height in mm.
- **Material Test** builds a laser power × speed grid (up to 12 × 12):
  - engraved legends, adjustable margin and cell gap;
  - a preview of the exact engraving paths;
  - SVG and G-code download.
- Generated drawings can be added to the workspace, next to the existing artwork.

**Interface**

- **Save G-code…** and **Save Settings → File…** open the system "Save as" dialog (Chrome, Edge), remembering the last folder; other browsers download the file. The G-code name defaults to the first drawing's name.
- The page fits the window and never scrolls.
- Settings are stacked in foldable sections: Files, Operations, Tabs and Tool on the left; Material, Size, Curves and G-code on the right. Only these two columns scroll, and folded sections are remembered.
- Projects default to millimetres and mm/min.

**Safety and maintenance**

- SVG files and settings files are treated as untrusted. SVGs are parsed in an inert document and stripped of scripts, `foreignObject`, event handlers and `javascript:` links.
- The app needs no network at runtime. Google Drive, Dropbox and Gist integrations and the Bower/App Engine leftovers are removed.
- The optional V Pocket C++ module builds with current Emscripten (3.1.x) and Boost 1.86, with or without Docker.
- Node tests run the real view models, CAM code and G-code generator. A headless Chrome smoke test covers the app (see [Development](#development)).

See [docs/USAGE.md](docs/USAGE.md) for the full guide.

## Quick start

Serve the directory over HTTP and open `jscut.html`:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/jscut.html>. Opening the file directly (`file://`) is not supported: fonts, the material drawing and shaders are loaded with HTTP requests.

1. **Open SVG** and click the shapes to cut (or use **Rectangle select**).
2. In **Operations**, click **Create Operation**, choose the operation type and its settings, then **Generate**.
3. Check the **Simulate G-code** tab and the **G-code** section (units, origin, offsets).
4. **Save G-code…** and choose where to save it.

New projects use millimetres and mm/min. See [docs/USAGE.md](docs/USAGE.md) for the full guide.

## Safety

G-code from this fork has been checked by automated tests and by reading the output, not by running it on a machine. Review every file before running it, start with a dry run, and keep a hand near the emergency stop.

Laser output targets GRBL 1.1 with laser mode already enabled on the controller (`$32=1`). Set **Laser Maximum S** in the G-code section to the controller's `$30`. Laser jobs contain no Z moves: set focus on the machine. Each contour arms with `M4 S0`, applies power only on `G1` XY moves and ends with `M5 S0`. Other firmware needs a different post-processor.

SVG files and settings files are untrusted input: SVGs are parsed inertly and stripped of scripts, animations, event and data attributes, links and external references before they are shown.

## V Pocket module (optional)

V Pocket uses a C++ module compiled to JavaScript with Emscripten. Every other operation, including tabs and laser output, runs without it. Build `js/cam-cpp.js` with Emscripten 3.1.x and the Boost 1.86 headers (only Boost.Polygon is used):

```sh
make BOOST_DIR=/path/to/boost_1_86_0
```

Or with Docker, without installing Emscripten:

```sh
docker run --rm -u $(id -u):$(id -g) -v "$PWD":/src -v /path/to/boost_1_86_0:/boost \
    -w /src emscripten/emsdk:3.1.74 make BOOST_DIR=/boost
```

The output is a single file (WebAssembly embedded). It is rebuilt only when a C++ source changes; `make standalone` reuses it and packages the app as `jscam-standalone.tar.gz`.

## Development

```sh
make test
```

runs the Node tests in `tests/*.js` (no packages needed). They use the real Knockout view models, CAM code and G-code generator.

A browser smoke test loads the app in headless Chrome, generates laser and milling G-code, round-trips settings and checks that hostile SVGs stay inert. It needs Node 22 or later and Chrome or Chromium:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 &
node tests/browser/smoke.mjs http://127.0.0.1:8765
```

Set `CHROME=/path/to/chromium` to use another browser binary, and `SMOKE_VPOCKET=1` to include V Pocket once `js/cam-cpp.js` is built.

## JavaScript API

`api/js` (with `js/path.js`, `js/Cam.js` and the Clipper library) exposes the CAM functions without the UI; `tests/laser.js` shows how to load them in Node. Operations use the settings field names: `camOp` is one of `Pocket`, `Inside`, `Outside`, `Engrave`, `Hole`, `Laser Cut`, `Laser Engrave` or `V Pocket`. For laser operations, `laserRate` is in operation units per minute, `laserPower` in percent, `laserPasses` defaults to 1 and `laserSpacing` (Laser Engrave) is in operation units. Pass `{ laser: true, laserMaxS: 1000 }` to both `getGcodeHeader` and `getOperationGcode`, and finish the job with `M5 S0` and `M2`.

## Credits and license

jsCAM is a revival of [jscut](https://github.com/tbfleming/jscut) by Todd Fleming, forked from its `gh-pages` branch at commit `e22fb34`. The jscut author lists [LaserWeb4](https://github.com/LaserWeb/LaserWeb4) as its successor; jscut itself is no longer developed.

jsCAM is free software under the GNU General Public License, version 3 or (at your option) any later version; see [COPYING](COPYING). Bundled libraries and fonts keep their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
