// Run with node tests/gcode-safety.js. Hostile settings must not inject G-code.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
vm.runInContext('var self = this; var navigator = { userAgent: "node" };', context);
['lib/knockout-3.1.0.js', 'lib/clipper_unminified-6.1.3.2.js', 'js/path.js', 'js/Cam.js', 'api/js/data.js', 'api/js/geometry.js', 'api/js/cam.js', 'js/UnitConverter.js', 'js/SvgViewModel.js', 'js/MaterialViewModel.js', 'js/OperationsViewModel.js', 'js/GcodeConversionViewModel.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function read(expression) { return vm.runInContext(expression, context); }
read(`
var alerts = [];
function showAlert(message) { alerts.push(message); }
function tutorial() {}
var renderPath = null;
var tool = new ToolModel();
var svg = new SvgViewModel();
var material = { matUnits: ko.observable('mm'), matZSafeMove: { toInch: function () { return .1; } }, matTopZ: { toInch: function () { return 0; } } };
var tabs = { tabs: ko.observableArray([]), maxCutDepth: { toInch: function () { return 0; } } };
var ops = { operations: ko.observableArray([]), minX: ko.observable(0), maxX: ko.observable(0), minY: ko.observable(0), maxY: ko.observable(0) };
var group = { path: function () { return { attr: function () { return { remove: function () {} }; } }; } };
var g = new GcodeConversionViewModel({}, {}, material, tool, ops, tabs);
function makeOperation() {
    return new Operation({}, {}, svg, material, ops, tool, group, group, [], function () { g.generateGcode(); }, true);
}
var square = [{ path: [{ X: 0, Y: 0 }, { X: 100000, Y: 0 }, { X: 100000, Y: 100000 }, { X: 0, Y: 0 }], safeToClose: true }];
var op = makeOperation();
op.direction('Conventional');
op.fromJson({
    rawPaths: [],
    name: 'part\\r\\nM3 S1000\\r\\nG0 Z-9',
    camOp: 'Pocket\\r\\nM3',
    direction: 'Climb\\nG0 Z-9',
    units: 'mm\\r\\nM3',
    combineOp: 'Union\\nM3',
    cutDepth: 1,
});
ops.operations.push(op);
op.toolPaths(square);
g.generateGcode();
`);
assert.equal(read('op.camOp()'), 'Pocket');
assert.equal(read('op.direction()'), 'Conventional');
assert.equal(read('op.units()'), 'mm');
assert.equal(read('op.combineOp()'), 'Union');
var gcode = read('g.gcode()');
assert.notEqual(gcode, '');
assert.doesNotMatch(gcode, /^\s*(M3|G0 Z-9)/m);
assert.match(gcode, /^; Name: +part M3 S1000 G0 Z-9\r$/m);
assert.equal(read('jscut.priv.cam.gcodeComment("Caf\\u00e9\\t\\u2603 " + "x".repeat(100)).length'), 64);
assert.equal(read('jscut.priv.cam.gcodeComment("Caf\\u00e9\\r\\n2")'), 'Cafe 2');

// Material, tool, tabs and G-code units outside the allowed values are ignored.
read(`
var hostileMaterial = new MaterialViewModel();
hostileMaterial.fromJson({ units: 'mm;M3', zOrigin: 'Top\\nM3' });
tool.fromJson({ units: 'inch\\nM3' });
g.fromJson({ units: 'mm\\r\\nM3' });
`);
assert.equal(read('hostileMaterial.matUnits()'), 'mm');
assert.equal(read('hostileMaterial.matZOrigin()'), 'Top');
assert.equal(read('tool.units()'), 'mm');
assert.equal(read('g.units()'), 'mm');

// Inch values reach the G-code as typed unless they are numbers.
read(`
alerts = [];
g.units('inch');
tool.units('inch');
tool.cutRate('40\\r\\nM3');
g.generateGcode();
`);
assert.equal(read('g.gcode()'), '');
assert.match(read('alerts.join()'), /Tool rates must be positive numbers/);
read('tool.cutRate(40); g.generateGcode();');
assert.match(read('g.gcode()'), /^G20/m);
assert.doesNotMatch(read('g.gcode()'), /^\s*M3/m);

// Laser output is bounded: 2 paths x 1100 points x 1000 passes is over the limit.
read(`
var big = [0, 1].map(function (row) {
    var path = [];
    for (var i = 0; i < 1100; ++i)
        path.push({ X: i * 100, Y: row * 100000 + (i % 2) * 100 });
    return { path: path };
});
`);
assert.throws(function () {
    read('jscut.priv.cam.getLaserGcode({ paths: big, scale: 1e-5, offsetX: 0, offsetY: 0, decimal: 4, cutFeed: 600, laserPower: 10, laserPasses: 1000, laserMaxS: 1000 })');
}, /exceed 2,000,000 moves/);
assert.match(read('jscut.priv.cam.getLaserGcode({ paths: big, scale: 1e-5, offsetX: 0, offsetY: 0, decimal: 4, cutFeed: 600, laserPower: 10, laserPasses: 1, laserMaxS: 1000 })'), /M5 S0\r\n$/);
console.log('G-code safety: comment sanitizing, settings allowlists, numeric rates and laser size limit passed.');
