// Run with node tests/selection-rect.js. Rectangle selection without a browser:
// area intersection, partial selection as closed areas, raw paths and Pocket/Laser Cut.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
vm.runInContext('var self = this; var navigator = { userAgent: "node" };', context);
['lib/knockout-3.1.0.js', 'lib/clipper_unminified-6.1.3.2.js', 'js/path.js', 'js/Cam.js', 'js/UnitConverter.js', 'js/SvgViewModel.js',
    'js/MaterialViewModel.js', 'js/SelectionViewModel.js', 'js/OperationsViewModel.js', 'js/TabsViewModel.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function run(code) { return vm.runInContext(code, context); }
function json(code) { return JSON.parse(run('JSON.stringify(' + code + ')')); }
function bounds(lines) {
    var xs = [], ys = [];
    lines.forEach(function (line) { line.forEach(function (p) { xs.push(p.X); ys.push(p.Y); }); });
    return { x: Math.min.apply(null, xs), y: Math.min.apply(null, ys), width: Math.max.apply(null, xs) - Math.min.apply(null, xs), height: Math.max.apply(null, ys) - Math.min.apply(null, ys) };
}
// Snap path to points, rounded (96 px per inch; Clipper rounding leaves tiny errors).
function points(path) {
    var result = [];
    path.forEach(function (seg) {
        if (seg[0] == 'M') result.push([]);
        for (var i = 1; i + 1 < seg.length; i += 2)
            result[result.length - 1].push({ X: Math.round(seg[i] * 1000) / 1000, Y: Math.round(seg[i + 1] * 1000) / 1000 });
    });
    return result;
}

// Area intersection with a rectangle, 96 px per inch.
run('var P = jscut.priv.path; var rect = { x: 0, y: 0, width: 48, height: 48 }; function fail(msg) { throw new Error(msg); }');
var squarePath = [['M', 24, 24], ['L', 72, 24, 72, 72, 24, 72, 24, 24]];
context.squarePath = squarePath;
// Stroke-only paths crossing the edge are cut as lines, not closed into areas.
var cutLines = points(json('P.intersectSnapPathWithRect([["M", 10, 10], ["L", 90, 10, 90, 20]], true, rect, 96, fail, true)'));
assert.equal(cutLines.length, 1);
assert.equal(cutLines[0].length, 2);
assert.deepEqual(cutLines[0].map(function (p) { return p.X; }).sort(function (a, b) { return a - b; }), [10, 48]);
assert.equal(run('P.intersectSnapPathWithRect([["M", 60, 60], ["L", 90, 90]], true, rect, 96, fail, true)'), null);
// Wholly inside: returned unchanged, even when open.
assert.deepEqual(json('P.intersectSnapPathWithRect([["M", 1, 1], ["L", 10, 10]], true, rect, 96, fail)'), [['M', 1, 1], ['L', 10, 10]]);
// Crossing the edge: a closed quarter square, closed explicitly.
var quarter = points(json('P.intersectSnapPathWithRect(squarePath, true, rect, 96, fail)'));
assert.equal(quarter.length, 1);
assert.equal(quarter[0].length, 5);
assert.deepEqual(quarter[0][0], quarter[0][4]);
assert.deepEqual(bounds(quarter), { x: 24, y: 24, width: 24, height: 24 });
// Outside, or an open line with no area: nothing.
assert.equal(run('P.intersectSnapPathWithRect([["M", 100, 100], ["L", 120, 100, 120, 120, 100, 100]], true, rect, 96, fail)'), null);
assert.equal(run('P.intersectSnapPathWithRect([["M", 10, 30], ["L", 90, 30]], true, rect, 96, fail)'), null);
// Even-odd: a square with a hole keeps the hole inside the rectangle.
var holed = points(json('P.intersectSnapPathWithRect([["M", 0, 0], ["L", 100, 0, 100, 100, 0, 100, 0, 0], ["M", 10, 10], ["L", 30, 10, 30, 30, 10, 30, 10, 10]], false, rect, 96, fail)'));
assert.equal(holed.length, 2);
assert.deepEqual(bounds([holed[1]]).width + bounds([holed[0]]).width, 68);

// Selection model with fake Snap elements: shapes come from hit areas.
run(`
var window = { getComputedStyle: function (node) { return node.style; } };
var Snap = { parsePathString: function (path) { return JSON.parse(JSON.stringify(path)); } };
function showAlert(message) { throw new Error(message); }
function tutorial() {}
function element(path) {
    var attrs = { d: path }, data = {};
    return {
        attr: function (key, value) {
            if (typeof key == 'object') { Object.keys(key).forEach(function (k) { attrs[k] = key[k]; }); return this; }
            if (arguments.length == 1) return attrs[key];
            attrs[key] = value; return this;
        },
        data: function (key, value) { if (arguments.length == 1) return data[key]; data[key] = value; return this; },
        removeData: function (key) { delete data[key]; },
        node: {}, path: path
    };
}
function group(items) {
    return {
        path: function (path) { var item = element(path); item.remove = function () { items.splice(items.indexOf(item), 1); }; items.push(item); return item; },
        selectAll: function () { var list = items.slice(); list.remove = function () { list.forEach(function (item) { item.remove(); }); }; return list; }
    };
}
var selected = [], hits = [];
var selectionGroup = group(selected), hitGroup = group(hits);
P.getLinearSnapPathFromElement = function (source) { return source.path; };
function addShape(path) {
    var source = element(path);
    var hit = hitGroup.path(path);
    hit.data('selectionSource', source);
    return source;
}
var inside = addShape([['M', 10, 10], ['L', 20, 10, 20, 20]]);
var crossing = addShape([['M', 24, 24], ['L', 72, 24, 72, 72, 24, 72, 24, 24]]);
var line = addShape([['M', 10, 30], ['L', 90, 30]]);
var outside = addShape([['M', 200, 200], ['L', 210, 210]]);
function paint(source, fill, stroke) { source.node.style = { opacity: '1', fill: fill, fillOpacity: '1', stroke: stroke, strokeOpacity: '1', strokeWidth: '1' }; }
[inside, crossing, line, outside].forEach(function (source) { paint(source, 'rgb(0, 0, 0)', 'none'); });
var material = new MaterialViewModel();
var selection = new SelectionViewModel(new SvgViewModel(), material, selectionGroup, hitGroup, null);
selection.rectColor(selection.RECT_ALL);
var count = selection.selectInRect({ x: 0, y: 0, width: 48, height: 48 });
`);
assert.equal(run('count'), 2); // The crossing line has no area inside: skipped.
assert.equal(run('selection.selNumSelected()'), 2);
assert.deepEqual(json('selected[0].attr("d")'), [['M', 10, 10], ['L', 20, 10, 20, 20]]); // Wholly inside: as it is.
assert.deepEqual(bounds(points(json('selected[1].attr("d")'))), { x: 24, y: 24, width: 24, height: 24 }); // Closed area shown.
assert.equal(run('selection.selectInRect({ x: 0, y: 0, width: 48, height: 48 })'), 0); // Already selected shapes stay as they are.
assert.equal(run('selection.selectInRect({ x: 0, y: 0, width: 0, height: 48 })'), 0);
run('var raw = selection.getRawPaths(function (path) { return path; });');
assert.equal(run('raw.length'), 2);
assert.deepEqual(json('raw[1].path'), json('selected[1].attr("d")')); // The closed area is what is stored.
// Clicking a partially selected shape deselects it.
run('selection.clickOnSvg(crossing);');
assert.equal(run('selection.selNumSelected()'), 1);
// A rectangle limited to a color skips the other shapes, like a board outline
// whose area would cover the whole rectangle.
run(`
selection.clearSelection();
paint(inside, 'none', 'rgb(0, 0, 255)'); paint(crossing, 'rgb(0, 0, 0)', 'none'); paint(line, 'none', 'rgb(0, 0, 255)'); paint(outside, 'none', 'rgb(0, 0, 255)');
selection.rectColor('#000000');
var black = selection.selectInRect({ x: 0, y: 0, width: 48, height: 48 });
`);
assert.equal(run('black'), 1);
assert.equal(run('selected[0].data("selectionSource") === crossing'), true);
// The default filter takes filled shapes only: a stroke-only board outline
// crossing the rectangle would otherwise fill it entirely.
run(`
selection.clearSelection();
var board = addShape([['M', 1, 1], ['L', 100, 1, 100, 100, 1, 100, 1, 1]]);
paint(board, 'none', 'rgb(0, 0, 255)');
selection.rectColor(undefined);
var filled = selection.selectInRect({ x: 0, y: 0, width: 48, height: 48 });
`);
assert.equal(run('filled'), 1);
assert.equal(run('selected[0].data("selectionSource") === crossing'), true);
// A stroke-only line crossing the edge is kept as its inside part, marked
// so Laser Engrave follows it instead of filling it.
run(`
selection.clearSelection();
paint(line, 'none', 'rgb(0, 0, 255)');
selection.rectColor('#0000ff');
var strokes = selection.selectInRect({ x: 0, y: 0, width: 48, height: 48 });
var strokeRaw = selection.getRawPaths(function (path) { return path; });
`);
assert.equal(run('strokes'), 3); // inside, line and the board outline; outside is out of reach.
assert.equal(run('strokeRaw.every(function (raw) { return raw.strokeOnly === true; })'), true);
run('function rawOf(source) { var i = selected.findIndex(function (p) { return p.data("selectionSource") === source; }); return strokeRaw[i].path; }');
assert.deepEqual(bounds(points(json('rawOf(line)'))), { x: 10, y: 30, width: 38, height: 0 });
// The outline stays two edge lines instead of filling the rectangle.
assert.deepEqual(bounds(points(json('rawOf(board)'))), { x: 1, y: 1, width: 47, height: 47 });
assert.equal(run('rawOf(board).filter(function (c) { return c[0] == "M"; }).length'), 2);
assert.equal(run('selection.rectColors()[0]'), 'all');
run('selection.toggleRectMode();');
assert.equal(run('selection.rectMode()'), true);

// Operations on the stored area: Pocket is the quarter, Laser Cut its closed outline.
run(`
var svg = new SvgViewModel();
var tool = new ToolModel();
var overlay = { path: function () { return { attr: function () { return this; }, remove: function () {} }; } };
function makeOperation(rawPaths, camOp) {
    var op = new Operation({}, {}, svg, material, {}, tool, overlay, overlay, [], function () {}, true);
    op.fromJson({ rawPaths: rawPaths, camOp: camOp, units: 'mm', combineOp: 'Union' });
    return op;
}
var area = P.intersectSnapPathWithRect(squarePath, true, rect, 96, fail);
var pocket = makeOperation([{ path: area, nonzero: true }], 'Pocket');
var laser = makeOperation([{ path: area, nonzero: true }], 'Laser Cut');
laser.generateToolPath();
`);
// 48 px is half an inch, 50000 Clipper units.
assert.equal(run('pocket.combinedGeometry.length'), 1);
assert.deepEqual(bounds(json('pocket.combinedGeometry')), { x: 25000, y: 25000, width: 25000, height: 25000 });
var cut = json('laser.toolPaths().map(function (p) { return p.path; })');
assert.equal(cut.length, 1);
assert.deepEqual(cut[0][0], cut[0][cut[0].length - 1]); // Closed outline.
assert.deepEqual(bounds(cut), { x: 25000, y: 25000, width: 25000, height: 25000 });
console.log('Rectangle selection: area intersection, even-odd holes, partial selection as closed areas, filled-only default, color filter, raw paths, Pocket and Laser Cut passed.');
