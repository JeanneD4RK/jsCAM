// Run with node tests/scale.js. Tests physical sizing and CAM geometry without a browser.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
vm.runInContext('var self = this; var navigator = { userAgent: "node" };', context);
['lib/knockout-3.1.0.js', 'lib/clipper_unminified-6.1.3.2.js', 'js/path.js', 'js/Cam.js', 'js/UnitConverter.js', 'js/SvgViewModel.js', 'js/MaterialViewModel.js', 'js/OperationsViewModel.js', 'js/TabsViewModel.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function run(code) { return vm.runInContext(code, context); }
function close(a, b) { assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b); }
run('var svg = new SvgViewModel(); svg.setSourceBounds({ width: 96, height: 48 });');
close(run('svg.finalWidth()'), 25.4);
close(run('svg.finalHeight()'), 12.7);
run('svg.finalWidth(50.8);');
close(run('svg.finalHeight()'), 25.4);
run('svg.applySize();');
close(run('svg.svgScale().x'), 2);
close(run('svg.svgScale().y'), 2);
run('svg.linkDimensions(false); svg.finalHeight(38.1); svg.applySize();');
close(run('svg.svgScale().x'), 2);
close(run('svg.svgScale().y'), 3);
run('svg.applySize();');
close(run('svg.svgScale().y'), 3); // Applying the same dimensions is idempotent.
run('svg.linkDimensions(true); svg.finalWidth(101.6);');
close(run('svg.finalHeight()'), 76.2); // Keep the current proportions when relinking.
run('svg.finalHeight(38.1);');
close(run('svg.finalWidth()'), 50.8);
run('svg.applySize(); var saved = svg.toJson(); var restored = new SvgViewModel(); restored.fromJson(saved); restored.setSourceBounds({ width: 96, height: 48 });');
close(run('restored.finalWidth()'), 50.8);
close(run('restored.finalHeight()'), 38.1);
run('var old = new SvgViewModel(); old.fromJson({ pxPerInch: 96 });');
close(run('old.svgScale().x'), 1);
close(run('old.svgScale().y'), 1);
[0, -1, NaN, Infinity, ''].forEach(function (value) {
    context.bad = value;
    run('svg.linkDimensions(false); svg.finalWidth(bad); svg.applySize();');
    assert.equal(run('svg.canApplySize()'), false);
    close(run('svg.svgScale().x'), 2);
});
run(`
svg.finalWidth(50.8); svg.finalHeight(38.1); svg.applySize();
var original = [['M', 0, 0], ['L', 96, 0, 96, 48, 0, 48, 0, 0]];
var originalText = JSON.stringify(original);
var scaled = svg.scalePath(original);
var unscaled = svg.scalePath(scaled, true);
function showAlert(message) { throw new Error(message); }
function tutorial() {}
var group = { path: function () { return { attr: function () { return this; }, remove: function () {} }; } };
var material = new MaterialViewModel();
var tool = new ToolModel();
var op = new Operation({}, {}, svg, material, {}, tool, group, group, [], function () {}, true);
op.fromJson({ rawPaths: [{ path: original, nonzero: true }], camOp: 'Laser', units: 'mm' });
op.generateToolPath();
var code = jscut.priv.cam.getLaserGcode({ paths: op.toolPaths(), scale: 25.4 / 100000, offsetX: 0, offsetY: 0, decimal: 4, cutFeed: 120, laserPower: 25, laserMaxS: 1000 });
`);
assert.equal(run('JSON.stringify(unscaled)'), run('originalText'));
assert.equal(run('JSON.stringify(original)'), run('originalText'));
assert.match(run('code'), /X50\.8000/);
assert.match(run('code'), /Y-38\.1000/);
close(run('tool.diameter()'), 1);
close(run('op.cutDepth()'), .25);
run('var opSaved = op.toJson(); var opRestored = new Operation({}, {}, restored, material, {}, tool, group, group, [], function () {}, true); opRestored.fromJson(opSaved); opRestored.generateToolPath();');
assert.equal(run('JSON.stringify(opRestored.toolPaths())'), run('JSON.stringify(op.toolPaths())'));
// Tabs use exactly the same coordinate scaling as operation selections.
run('var tabs = new TabsViewModel({}, {}, svg, material, {}, group, function () {}); var tab = new Tab({}, svg, tabs, group, [], function () {}, true); tab.fromJson({ rawPaths: [{ path: original, nonzero: true }], margin: 0 });');
close(run('Math.max.apply(null, tab.combinedGeometry[0].map(function (p) { return p.X; }))'), 200000);
close(run('Math.max.apply(null, tab.combinedGeometry[0].map(function (p) { return p.Y; }))'), 150000);
run('svg.resetSize();');
close(run('svg.finalWidth()'), 25.4);
close(run('svg.finalHeight()'), 12.7);
run('svg.pxPerInch(48);');
close(run('svg.finalWidth()'), 50.8);
close(run('svg.finalHeight()'), 25.4);
console.log('Scaling: linked/independent dimensions, validation, reset, units, persistence, CAM output, tabs, and no double scaling passed.');
