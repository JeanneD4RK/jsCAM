// Run with node tests/viewport.js. Viewport calculations require no browser.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
['lib/knockout-3.1.0.js', 'js/SvgViewModel.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function run(code) { return vm.runInContext(code, context); }
function viewport() { return JSON.parse(run('JSON.stringify(svg.viewport())')); }
function close(a, b) { assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b); }
function centered() {
    var view = viewport();
    close(view.zoom, 1);
    close(view.centerX, view.bounds.x + view.bounds.width / 2);
    close(view.centerY, view.bounds.y + view.bounds.height / 2);
}
function contained() {
    var view = viewport();
    var width = view.bounds.width / view.zoom;
    var height = view.bounds.height / view.zoom;
    assert.ok(view.centerX - width / 2 >= view.bounds.x - 1e-8);
    assert.ok(view.centerY - height / 2 >= view.bounds.y - 1e-8);
    assert.ok(view.centerX + width / 2 <= view.bounds.x + view.bounds.width + 1e-8);
    assert.ok(view.centerY + height / 2 <= view.bounds.y + view.bounds.height + 1e-8);
}
run('var svg = new SvgViewModel(); svg.fitViewport({ x: 10, y: 20, width: 100, height: 50 }, 800, 400);');
centered();
var initial = viewport();
close(initial.bounds.width / initial.bounds.height, 2);
close(initial.centerX, 60);
close(initial.centerY, 45);
run('svg.zoomOut(); svg.zoomBy(.001, { X: 10, Y: 20 });');
assert.deepEqual(viewport(), initial);
run('svg.zoomBy(2, { X: 80, Y: 55 });');
var anchored = viewport();
close(anchored.centerX, 70);
close(anchored.centerY, 50);
run('svg.zoomOut();');
var receding = viewport();
assert.ok(Math.abs(receding.centerX - 60) < Math.abs(anchored.centerX - 60));
assert.ok(Math.abs(receding.centerY - 45) < Math.abs(anchored.centerY - 45));
contained();
run('svg.zoomBy(.001, { X: 999, Y: -999 });');
centered();
assert.deepEqual(viewport(), initial);
// Repeated cursor zooms near every edge must always recover the exact full view.
for (var i = 0; i < 20; ++i) {
    context.anchor = { X: i % 2 ? 100 : 20, Y: i % 3 ? 65 : 25 };
    run('svg.zoomBy(1.8, anchor); svg.zoomBy(1.7, anchor);');
    contained();
    run('for (var step = 0; step < 30; ++step) svg.zoomOut();');
    centered();
    assert.deepEqual(viewport(), initial);
}
// Dragging at 100% cannot leave the global scene off-center.
run('svg.panBy(1000, -1000);');
assert.deepEqual(viewport(), initial);
run('svg.zoomBy(4);');
var beforePan = viewport();
run('svg.panBy(5, -3);');
close(viewport().centerX, beforePan.centerX - 5);
close(viewport().centerY, beforePan.centerY + 3);
contained();
run('svg.panBy(100000, -100000);');
contained();
run('svg.zoomBy(.001);');
centered();
assert.deepEqual(viewport(), initial);
run('svg.zoomBy(100000, { X: -999, Y: 999 });');
close(viewport().zoom, 64);
contained();
run('svg.resetZoom();');
centered();
run('svg.zoomBy(2, { X: 80, Y: 55 }); svg.fitViewport({ x: 10, y: 20, width: 100, height: 50 }, 400, 800, false);');
close(viewport().zoom, 2);
close(viewport().bounds.width / viewport().bounds.height, .5);
contained();
run('svg.resetZoom();');
centered();
run('svg.fitViewport({ x: -30, y: -40, width: 300, height: 200 }, 800, 400);');
centered();
close(viewport().centerX, 120);
close(viewport().centerY, 60);
run('svg.fitViewport({ x: 0, y: 0, width: 0, height: 0 }, 0, 0);');
assert.doesNotMatch(run('svg.viewBox()'), /NaN|Infinity/);
assert.deepEqual(JSON.parse(run('JSON.stringify(svg.toJson())')), { pxPerInch: '96', scaleX: 1, scaleY: 1, linkDimensions: true });
console.log('Viewport: cursor anchoring, centered zoom-out, 100% minimum, repeated cycles, bounded panning, resize, and empty scene passed.');
