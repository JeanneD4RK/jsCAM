// Run with node tests/hole.js. Exercises the Hole straight-drilling operation.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');

var alerts = [];
var context = vm.createContext({
    console: console,
    alerts: alerts,
    showAlert: function (msg) { alerts.push(msg); },
    tutorial: function () {},
    renderPath: null,
});
vm.runInContext('var self = this; var navigator = { userAgent: "node" };', context);
[
    'lib/knockout-3.1.0.js',
    'lib/clipper_unminified-6.1.3.2.js',
    'js/UnitConverter.js',
    'js/path.js',
    'js/Cam.js',
    'js/OperationsViewModel.js',
    'js/GcodeConversionViewModel.js',
    'api/js/data.js',
    'api/js/geometry.js',
    'api/js/cam.js',
    'api/js/parseGcode.js',
].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});

function pt(x, y) { return { X: x, Y: y }; }
function rect(x0, y0, x1, y1) {
    return [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)];
}
function run(expr) {
    return JSON.parse(vm.runInContext('JSON.stringify(' + expr + ')', context));
}

// 1. Center computation, disjoint islands, holes inside shapes, and nearest-neighbor ordering.
context.testGeom = [
    rect(0, 0, 1000, 1000),       // center (500, 500)
    rect(10000, 0, 11000, 1000),  // center (10500, 500)
    rect(2000, 0, 3000, 1000),    // center (2500, 500)
];
var holes = run('jscut.priv.cam.hole(testGeom)');
assert.equal(holes.length, 3);
assert.deepEqual(holes.map(function (h) { return h.path; }), [
    [pt(500, 500)],
    [pt(2500, 500)],
    [pt(10500, 500)],
]);
assert.ok(holes.every(function (h) { return h.safeToClose === false; }));

// Ring shape (outer + inner cutout) still produces one drill point at the outer center.
context.ringGeom = [
    rect(0, 0, 1000, 1000),
    rect(250, 250, 750, 750).reverse(),
];
var ringHoles = run('jscut.priv.cam.hole(ringGeom)');
assert.equal(ringHoles.length, 1);
assert.deepEqual(ringHoles[0].path, [pt(500, 500)]);

// Empty geometry returns empty list.
assert.deepEqual(run('jscut.priv.cam.hole([])'), []);

// 2. Preview circles match cutter diameter centered at each hole.
var preview = run('jscut.priv.cam.holePreview(ringGeom, 400)');
assert.equal(preview.length, 1);
var xs = preview[0].map(function (p) { return p.X; });
var ys = preview[0].map(function (p) { return p.Y; });
assert.equal(Math.min.apply(null, xs), 300);
assert.equal(Math.max.apply(null, xs), 700);
assert.equal(Math.min.apply(null, ys), 300);
assert.equal(Math.max.apply(null, ys), 700);

// 3. Single-point paths produce valid Snap SVG paths (no dangling 'L').
context.singlePath = [[pt(500, 500)]];
var snapPath = run('jscut.priv.path.getSnapPathFromClipperPaths(singlePath, 96)');
assert.equal(snapPath.length, 1);
assert.equal(snapPath[0][0], 'M');

// 4. Multi-pass peck drilling G-code: straight Z plunges, retract to safeZ between passes, no horizontal cuts.
var gcode = vm.runInContext(`jscut.priv.cam.getGcode({
    paths: jscut.priv.cam.hole(ringGeom),
    ramp: true,
    scale: 25.4 / jscut.priv.path.inchToClipperScale,
    offsetX: 0, offsetY: 0, decimal: 4,
    topZ: 0, botZ: -3, safeZ: 5, passDepth: 1,
    plungeFeed: 100, retractFeed: 2000, cutFeed: 500, rapidFeed: 2000,
    tabGeometry: [], tabZ: -0.5
})`, context);
assert.doesNotMatch(gcode, /; ramp/);
assert.doesNotMatch(gcode, /; cut/);
assert.doesNotMatch(gcode, /NaN|Infinity|undefined/);
// Three plunge passes: -1, -2, -3, with retracts to Z5 between passes and at end.
assert.match(gcode, /; plunge\r\nG1 Z-1\.0000 F100/);
assert.match(gcode, /; plunge\r\nG1 Z-2\.0000 F100/);
assert.match(gcode, /; plunge\r\nG1 Z-3\.0000 F100/);
var retracts = gcode.match(/; Retract\r\nG1 Z5\.0000 F2000/g) || [];
assert.equal(retracts.length, 3);

// 5. Public API parity (jscut.cam.getCamPaths, getPreviewGeometry, getOperationGcode).
var apiGcode = vm.runInContext(`(function () {
    var op = {
        name: 'Mount holes',
        units: 'mm',
        camOp: 'Hole',
        cutDepth: 2,
        ramp: true,
        margin: 5,
        geometries: [[[{X: 0, Y: 0}, {X: 10000, Y: 0}, {X: 10000, Y: 10000}, {X: 0, Y: 10000}]]]
    };
    var tool = { units: 'mm', diameter: 3, passDepth: 1, plungeRate: 100, rapidRate: 1000, cutRate: 300 };
    var material = { units: 'mm', thickness: 5, zOrigin: 'Top', clearance: 2 };
    var gcodeOptions = { units: 'mm', offsetX: 0, offsetY: 0 };
    var paths = jscut.cam.getCamPaths(op, tool);
    if (paths.length !== 1 || paths[0].path.length !== 1 || paths[0].path[0].X !== 5000 || paths[0].path[0].Y !== 5000)
        throw new Error('Unexpected API hole path');
    var prev = jscut.cam.getPreviewGeometry(op, tool);
    if (prev.length !== 1)
        throw new Error('Unexpected API hole preview');
    return jscut.cam.getOperationGcode(0, op, tool, material, gcodeOptions, paths);
})()`, context);
assert.match(apiGcode, /Type:\s+Hole/);
assert.match(apiGcode, /G1 Z-1\.0000/);
assert.match(apiGcode, /G1 Z-2\.0000/);
assert.doesNotMatch(apiGcode, /; ramp|; cut|NaN|Infinity|undefined/);

// 6. Operation + GcodeConversionViewModel UI integration, crosshairs, tabs ignored, persistence, and G-code parsing.
var uiResult = vm.runInContext(`(function () {
    function makeGroup() {
        var items = [];
        return {
            items: items,
            path: function (d) {
                var item = { d: d, attrs: {}, removed: false };
                item.attr = function (k, v) { item.attrs[k] = v; return item; };
                item.remove = function () { item.removed = true; };
                items.push(item);
                return item;
            }
        };
    }
    var combinedGroup = makeGroup();
    var toolPathsGroup = makeGroup();
    var svgViewModel = {
        pxPerInch: ko.observable(25.4),
        scalePath: function (p) { return p; }
    };
    var materialViewModel = {
        matUnits: ko.observable('mm'),
        matZSafeMove: ko.observable(5),
        matTopZ: ko.observable(0),
    };
    materialViewModel.matZSafeMove.toInch = function () { return 5 / 25.4; };
    materialViewModel.matTopZ.toInch = function () { return 0; };
    var toolModel = new ToolModel();
    toolModel.diameter(3);
    toolModel.passDepth(1);
    var rawPaths = [
        { path: [['M', 0, 0], ['L', 10, 0, 10, 10, 0, 10, 0, 0]], nonzero: true },
        { path: [['M', 20, 0], ['L', 30, 0, 30, 10, 20, 10, 20, 0]], nonzero: true }
    ];
    var changedCount = 0;
    var op = new Operation({}, {}, svgViewModel, materialViewModel, null, toolModel, combinedGroup, toolPathsGroup, rawPaths, function () { changedCount++; }, false);
    op.camOp('Hole');
    op.cutDepth(2);
    op.ramp(true);
    op.generateToolPath();

    var saved = op.toJson();
    var restored = new Operation({}, {}, svgViewModel, materialViewModel, null, toolModel, makeGroup(), makeGroup(), [], function () {}, true);
    restored.fromJson(saved);

    var opsVm = {
        operations: ko.observableArray([op]),
        minX: ko.observable(0), maxX: ko.observable(0), minY: ko.observable(0), maxY: ko.observable(0)
    };
    var tab = {
        enabled: ko.observable(true),
        combinedGeometry: [[{X: 0, Y: 0}, {X: 100000, Y: 0}, {X: 100000, Y: 100000}, {X: 0, Y: 100000}]]
    };
    var tabsVm = {
        tabs: ko.observableArray([tab]),
        maxCutDepth: ko.observable(0.5)
    };
    tabsVm.maxCutDepth.toInch = function () { return 0.5 / 25.4; };

    var gcodeVm = new GcodeConversionViewModel({}, {}, materialViewModel, toolModel, opsVm, tabsVm);
    gcodeVm.generateGcode();
    var parsed = jscut.parseGcode({}, gcodeVm.gcode());
    return {
        toolPathCount: op.toolPaths().length,
        crosshairSegments: op.toolPathSvg ? op.toolPathSvg.d.length : 0,
        savedCamOp: saved.camOp,
        savedHasRamp: 'ramp' in saved,
        savedHasMargin: 'margin' in saved,
        savedCutDepth: saved.cutDepth,
        restoredCamOp: restored.camOp(),
        gcode: gcodeVm.gcode(),
        parsedLen: parsed.length
    };
})()`, context);

assert.equal(alerts.length, 0, 'Unexpected alerts: ' + alerts.join('; '));
assert.equal(uiResult.toolPathCount, 2);
// 2 holes * 2 crosshair lines * 2 SVG commands (M, L) = 8 commands.
assert.equal(uiResult.crosshairSegments, 8);
assert.equal(uiResult.savedCamOp, 'Hole');
assert.equal(uiResult.savedHasRamp, false);
assert.equal(uiResult.savedHasMargin, false);
assert.equal(uiResult.savedCutDepth, 2);
assert.equal(uiResult.restoredCamOp, 'Hole');
assert.match(uiResult.gcode, /X5\.0000 Y-5\.0000/);
assert.match(uiResult.gcode, /X2(?:4\.9999|5\.0000) Y-5\.0000/);
assert.doesNotMatch(uiResult.gcode, /Retract for tab/);
assert.doesNotMatch(uiResult.gcode, /Direction:|Cut rate:/);
assert.ok(uiResult.parsedLen > 0);

console.log('Hole: centers, nearest-neighbor order, peck drilling, preview circles, crosshairs, API, tabs, persistence, and G-code parsing passed.');
