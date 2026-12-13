// Run with node tests/tabs.js. Exercises tab splitting without cam-cpp.js.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console });
vm.runInContext('var self = this; var navigator = { userAgent: "node" };', context);
['lib/clipper_unminified-6.1.3.2.js', 'js/path.js', 'js/Cam.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function point(x, y) { return { X: x, Y: y }; }
function rectangle(x0, y0, x1, y1) {
    return [point(x0, y0), point(x1, y0), point(x1, y1), point(x0, y1)];
}
function split(path, tabs) {
    context.cutterPath = path;
    context.tabGeometry = tabs;
    return JSON.parse(vm.runInContext('JSON.stringify(jscut.priv.cam.separateTabs(cutterPath, tabGeometry))', context));
}
var tab = rectangle(40, -10, 60, 10);
var line = [point(0, 0), point(100, 0)];
assert.deepEqual(split(line, [tab]), [
    [point(0, 0), point(40, 0)], [point(40, 0), point(60, 0)], [point(60, 0), point(100, 0)]
]);
assert.deepEqual(split(line.slice().reverse(), [tab]), [
    [point(100, 0), point(60, 0)], [point(60, 0), point(40, 0)], [point(40, 0), point(0, 0)]
]);
assert.deepEqual(split([point(50, 0), point(100, 0)], [tab]), [
    [], [point(50, 0), point(60, 0)], [point(60, 0), point(100, 0)]
]);
assert.deepEqual(split([point(45, 0), point(55, 0)], [tab]), [[], [point(45, 0), point(55, 0)]]);
assert.deepEqual(split(line, []), [line]);
assert.deepEqual(split(line, [rectangle(20, 20, 30, 30)]), [line]);
assert.deepEqual(split([point(0, 0), point(0, 0), point(100, 0)], [tab]), split(line, [tab]));
assert.equal(split([point(0, 0), point(100, 100)], [rectangle(40, 40, 60, 60)]).length, 3);
// A tangential vertex must not create a tab span.
assert.deepEqual(split(line, [[point(50, 0), point(60, 10), point(40, 10)]]), [[point(0, 0), point(50, 0), point(100, 0)]]);
// Following a tab boundary must keep the cutter at tab height.
assert.equal(split([point(0, 10), point(100, 10)], [tab]).length, 3);
var hole = rectangle(40, -5, 60, 5).reverse();
var spans = split(line, [rectangle(10, -10, 90, 10), hole]);
assert.equal(spans.length, 5);
assert.deepEqual(spans[2], [point(40, 0), point(60, 0)]);
assert.equal(split(line, [rectangle(10, -10, 20, 10), rectangle(70, -10, 80, 10)]).length, 5);
context.cutterPath = line;
context.tabGeometry = [tab];
var code = vm.runInContext(`jscut.priv.cam.getGcode({
    paths: [{ path: cutterPath, safeToClose: false }], ramp: false,
    scale: 1, offsetX: 0, offsetY: 0, decimal: 4,
    topZ: 0, botZ: -2, safeZ: 5, passDepth: 2,
    plungeFeed: 50, retractFeed: 200, cutFeed: 120, rapidFeed: 200,
    tabGeometry: tabGeometry, tabZ: -.5
})`, context);
assert.match(code, /G1 X40\.0000 Y0\.0000/);
assert.match(code, /; Retract for tab\r\nG1 Z-0\.5000.*\r\n; cut\r\nG1 X60\.0000/);
assert.match(code, /G1 X60\.0000[^\r]*\r\n; plunge\r\nG1 Z-2\.0000/);
assert.doesNotMatch(code, /NaN|Infinity|undefined/);
assert.equal(vm.runInContext('typeof Module', context), 'undefined');
console.log('Tabs: crossings, traversal order, inside starts, holes, tangencies, boundaries, and G-code tab height passed without C++.');
