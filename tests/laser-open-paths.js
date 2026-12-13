// Run with node tests/laser-open-paths.js [optional-raw-paths.json].
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
vm.runInContext('var self = this; var navigator = { userAgent: "node" };', context);
['lib/knockout-3.1.0.js', 'lib/clipper_unminified-6.1.3.2.js', 'js/path.js', 'js/Cam.js', 'js/UnitConverter.js', 'js/SvgViewModel.js', 'js/MaterialViewModel.js', 'js/OperationsViewModel.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function run(code) { return vm.runInContext(code, context); }
run(`
function showAlert(message) { throw new Error(message); }
function tutorial() {}
var svg = new SvgViewModel();
var material = new MaterialViewModel();
var tool = new ToolModel();
var group = { path: function () { return { attr: function () { return this; }, remove: function () {} }; } };
function makeOperation(rawPaths) {
    var op = new Operation({}, {}, svg, material, {}, tool, group, group, [], function () {}, true);
    op.fromJson({ rawPaths: rawPaths, camOp: 'Laser Cut', units: 'mm', combineOp: 'Union' });
    op.generateToolPath();
    return op;
}
var raw = [
    { path: [['M',0,0],['L',96,0]], nonzero: true },
    { path: [['M',0,10],['L',10,20,20,10]], nonzero: true },
    { path: [['M',20,20],['L',30,20,25,30,20,20]], nonzero: true },
    { path: [['M',50,50],['L',60,50],['M',70,50],['L',80,50]], nonzero: true },
    { path: [['M',20,20],['L',30,20,25,30,20,20]], nonzero: true }
];
var op = makeOperation(raw);
var paths = op.toolPaths();
`);
assert.equal(run('op.isLaserCut()'), true);
assert.equal(run('paths.length'), 6);
assert.equal(run('paths[0].path.length'), 2);
assert.equal(run('paths[1].path.length'), 3); // No invented closing line.
assert.equal(run('paths[2].path.length'), 4); // Explicit closure is kept.
assert.equal(run('paths[3].path.length'), 2);
assert.equal(run('paths[4].path.length'), 2); // Separate M commands do not connect.
assert.equal(run('JSON.stringify(paths[2])'), run('JSON.stringify(paths[5])')); // No boolean union drops a stroke.
run('var code = jscut.priv.cam.getLaserGcode({ paths: paths, scale: 25.4 / 100000, offsetX: 0, offsetY: 0, decimal: 4, cutFeed: 120, laserPower: 10, laserMaxS: 1000 });');
assert.equal((run('code').match(/M4 S0/g) || []).length, 6);
assert.equal((run('code').match(/G1 /g) || []).length, 11);
assert.match(run('code'), /M5 S0\r\nG0/);
run('var restored = makeOperation(op.toJson().rawPaths);');
assert.equal(run('JSON.stringify(restored.toolPaths())'), run('JSON.stringify(paths)'));
run('svg.svgScale({ x: 2, y: 3 }); op.recombine(); op.generateToolPath();');
assert.equal(run('op.toolPaths().length'), 6);
assert.equal(run('op.toolPaths()[0].path[1].X'), 200000);
assert.equal(run('op.toolPaths()[0].path[1].Y'), 0);
// Closed polygon callers (including Laser Engrave) retain automatic closure.
assert.equal(run('jscut.priv.cam.laser([[{X:0,Y:0},{X:10,Y:0},{X:5,Y:10}]]).map(function (p) { return p.path.length; })[0]'), 4);
// Optional: pass a JSON file of raw paths exported from a real drawing to check it too.
if (process.argv[2]) {
    context.fixtureText = fs.readFileSync(process.argv[2], 'utf8');
    run('svg.resetSize(); var fixture = JSON.parse(fixtureText); var fromFile = makeOperation(fixture); var expected = []; fixture.forEach(function (raw) { expected = expected.concat(jscut.priv.path.getClipperPathsFromSnapPath(raw.path, svg.pxPerInch(), showAlert)); });');
    assert.equal(run('fromFile.toolPaths().length'), run('expected.filter(function (p) { return p.length >= 2; }).length'));
    assert.equal(run('JSON.stringify(fromFile.toolPaths().map(function (p) { return p.path; }))'), run('JSON.stringify(expected.filter(function (p) { return p.length >= 2; }))'));
    console.log('Actual SVG regression: ' + run('fromFile.toolPaths().length') + ' linear paths preserved with exact endpoints.');
}
console.log('Laser Cut: open lines, open polylines, closed loops, overlapping strokes, separate subpaths, saved settings, scaling, and power-off travel passed.');
