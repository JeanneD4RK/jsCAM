// Run with node tests/laser-engrave.js. No C++ module or extra packages required.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
vm.runInContext('var self = this; var navigator = { userAgent: "node" };', context);
['lib/knockout-3.1.0.js', 'lib/clipper_unminified-6.1.3.2.js', 'js/path.js', 'js/Cam.js', 'api/js/data.js', 'api/js/geometry.js', 'api/js/cam.js', 'js/UnitConverter.js', 'js/SvgViewModel.js', 'js/MaterialViewModel.js', 'js/OperationsViewModel.js', 'js/GcodeConversionViewModel.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function run(code) { return vm.runInContext(code, context); }
run(`
function rectangle(x0, y0, x1, y1) { return [{X:x0,Y:y0},{X:x1,Y:y0},{X:x1,Y:y1},{X:x0,Y:y1}]; }
var square = [rectangle(0, 0, 1000, 1000)];
var fill = jscut.priv.cam.laserEngrave(square, 100);
var cut = jscut.priv.cam.laser(square);
`);
assert.equal(run('cut.length'), 1);
assert.equal(run('fill.length'), 5);
assert.equal(run('jscut.priv.cam.laserEngrave(square, 200).length'), 3);
assert.equal(run('jscut.priv.cam.laserEngrave([], 100).length'), 0);
assert.equal(run('jscut.priv.cam.laserEngrave([rectangle(0, 0, 20, 20)], 100).length'), 1);
assert.equal(run('JSON.stringify(square)'), '[[' + '{"X":0,"Y":0},{"X":1000,"Y":0},{"X":1000,"Y":1000},{"X":0,"Y":1000}' + ']]');
[0, -1, NaN, Infinity, .01].forEach(function (value) {
    context.spacing = value;
    assert.throws(function () { run('jscut.priv.cam.laserEngrave(square, spacing)'); }, /spacing/);
});
run(`
var hole = rectangle(350, 350, 650, 650).reverse();
var donut = jscut.priv.cam.laserEngrave([square[0], hole], 50);
var protectedHole = true;
for (var i = 0; i < donut.length; ++i) {
    var path = donut[i].path;
    for (var j = 1; j < path.length; ++j) {
        var point = { X: (path[j-1].X + path[j].X) / 2, Y: (path[j-1].Y + path[j].Y) / 2 };
        if (ClipperLib.Clipper.PointInPolygon(point, hole) == 1 || ClipperLib.Clipper.PointInPolygon(point, square[0]) == 0)
            protectedHole = false;
    }
}
var separated = jscut.priv.cam.laserEngrave([square[0], rectangle(2000, 0, 3000, 1000)], 100);
var code = jscut.priv.cam.getLaserGcode({ paths: separated, scale: 1, decimal: 4, offsetX: 0, offsetY: 0, cutFeed: 120, laserPower: 35, laserPasses: 2, laserMaxS: 1000 });
`);
assert.equal(run('protectedHole'), true);
assert.equal(run('separated.length'), 10);
// Islands are filled one after the other: the contours of one island are
// never interleaved with the other's (a single switch between islands).
var islandOrder = JSON.parse(run('JSON.stringify(separated.map(function (c) { return c.path[0].X >= 2000 ? 1 : 0; }))'));
assert.equal(islandOrder.filter(function (v, i) { return i > 0 && v != islandOrder[i - 1]; }).length, 1);
assert.equal((run('code').match(/M4 S0/g) || []).length, 20);
assert.match(run('code'), /M5 S0\r\nG0/);
assert.doesNotMatch(run('code'), /G1 Z|NaN|Infinity/);
assert.equal(run('jscut.data.cleanOperation({ camOp: "Laser" }).camOp'), 'Laser Cut');
assert.equal(run('jscut.data.cleanOperation({ camOp: "Laser Engrave" }).laserSpacing'), .1);
assert.equal(run('jscut.data.cleanOperation({ units: "inch" }).laserSpacing'), .1 / 25.4);
assert.equal(run('jscut.cam.getCamPaths({ camOp: "Laser Cut", geometries: [square] }, {}).length'), 1);
assert.ok(run('jscut.cam.getCamPaths({ camOp: "Laser Engrave", units: "mm", laserSpacing: .0254, geometries: [square] }, {}).length') > 1);
run(`
var alerts = [];
function showAlert(message) { alerts.push(message); }
function tutorial() {}
var renderPath = null;
var svg = new SvgViewModel();
var material = new MaterialViewModel();
var tool = new ToolModel();
var group = { path: function () { return { attr: function () { return this; }, remove: function () {} }; } };
var ops = new OperationsViewModel({}, {}, svg, material, {}, tool, group, group, function () {});
var tabs = { tabs: ko.observableArray([]), maxCutDepth: { toInch: function () { return 0; } } };
var g = new GcodeConversionViewModel({}, {}, material, tool, ops, tabs);
function makeOperation(type) {
    var op = new Operation({}, {}, svg, material, ops, tool, group, group, [], function () { g.generateGcode(); }, true);
    op.fromJson({ rawPaths: [{ path: [['M',0,0],['L',96,0,96,48,0,48,0,0]], nonzero: true }], camOp: type, units: 'mm' });
    return op;
}
var cutOp = makeOperation('Laser');
var engraveOp = makeOperation('Laser Engrave');
ops.operations.push(cutOp);
ops.operations.push(engraveOp);
cutOp.generateToolPath();
engraveOp.laserSpacing(1);
engraveOp.generateToolPath();
g.generateGcode();
`);
assert.equal(run('cutOp.camOp()'), 'Laser Cut');
assert.equal(run('ops.needsToolSettings()'), false);
assert.equal(run('engraveOp.isLaser()'), true);
assert.ok(run('engraveOp.toolPaths().length') > run('cutOp.toolPaths().length'));
assert.match(run('g.gcode()'), /Type: Laser Cut/);
assert.match(run('g.gcode()'), /Type: Laser Engrave/);
assert.doesNotMatch(run('g.gcode()'), /G1 Z/);
run('var saved = engraveOp.toJson(); var restored = makeOperation("Laser Engrave"); restored.fromJson(saved);');
assert.equal(run('restored.laserSpacing()'), 1);
run('restored.units("inch");');
assert.ok(Math.abs(run('restored.laserSpacing()') - 1 / 25.4) < 1e-9);
run('engraveOp.laserSpacing(2);');
assert.equal(run('engraveOp.toolPaths().length'), 0);
run('engraveOp.laserSpacing(0); engraveOp.generateToolPath();');
assert.equal(run('engraveOp.toolPaths().length'), 0);
assert.match(run('alerts[alerts.length-1]'), /spacing/);
run('engraveOp.laserSpacing(1); engraveOp.generateToolPath();');
assert.ok(run('engraveOp.toolPaths().length') > 1);
assert.equal(run('typeof Module'), 'undefined');
// Stroke-only shapes (single-line text) are followed as drawn, never closed
// into areas; filled shapes in the same operation are still filled.
run(`
var mixed = new Operation({}, {}, svg, material, ops, tool, group, group, [], function () {}, true);
mixed.fromJson({ rawPaths: [
    { path: [['M',0,0],['L',96,0,96,48,0,48,0,0]], nonzero: true },
    { path: [['M',200,0],['L',200,40,230,40]], nonzero: true, strokeOnly: true },
    { path: [['M',300,0],['L',340,0,340,40,300,40,300,0]], nonzero: true, strokeOnly: true }
], camOp: 'Laser Engrave', units: 'mm' });
mixed.laserSpacing(1);
mixed.generateToolPath();
var mixedPaths = mixed.toolPaths();
var stroke = mixedPaths[mixedPaths.length - 2].path, ring = mixedPaths[mixedPaths.length - 1].path;
`);
assert.equal(run('mixed.toJson().rawPaths[1].strokeOnly'), true);
assert.equal(run('stroke.length'), 3); // No invented closing segment.
assert.equal(run('ring.length'), 5); // A closed stroke is one line, not a filled square.
assert.ok(run('mixedPaths.length') > 3); // The filled rectangle is still filled.
console.log('Laser modes: contour cutting, pocket fill, spacing, holes, disconnected shapes, power-off travel, units, persistence, legacy settings, and mixed laser jobs passed.');
