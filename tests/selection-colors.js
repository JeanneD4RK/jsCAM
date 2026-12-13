// Run with node tests/selection-colors.js. Tests bulk selection without a browser.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
['lib/knockout-3.1.0.js', 'js/UnitConverter.js', 'js/SelectionViewModel.js', 'js/SvgFilesViewModel.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function run(code) { return vm.runInContext(code, context); }
run(`
var window = { getComputedStyle: function (node) { return node.style; } };
var jscut = { priv: { path: { getLinearSnapPathFromElement: function (source) { return source.path; } } } };
function showAlert(message) { throw new Error(message); }
function element(path) {
    var attrs = { d: path }, data = {};
    return {
        attr: function (key, value) {
            if (typeof key == 'object') { Object.keys(key).forEach(function (k) { attrs[k] = key[k]; }); return this; }
            if (arguments.length == 1) return attrs[key];
            attrs[key] = value; return this;
        },
        data: function (key, value) { if (arguments.length == 1) return data[key]; data[key] = value; return this; },
        node: {}, path: path
    };
}
var selected = [];
var selectionGroup = {
    path: function (path) { var item = element(path); item.remove = function () { selected.splice(selected.indexOf(item), 1); }; selected.push(item); return item; },
    selectAll: function () { var items = selected.slice(); items.remove = function () { items.forEach(function (item) { item.remove(); }); }; return items; }
};
function source(file, fill, stroke, extra) {
    var item = element([['M', 0, 0], ['L', 10, 10]]);
    item.node.file = file;
    item.node.style = { fill: fill, stroke: stroke, fillOpacity: '1', strokeOpacity: '1', opacity: '1', strokeWidth: '1' };
    Object.keys(extra || {}).forEach(function (key) { item.node.style[key] = extra[key]; });
    return item;
}
var red = source('a', 'rgb(255, 0, 0)', 'none');
var blue = source('a', 'none', 'rgb(0, 0, 255)');
var both = source('a', 'rgb(255, 0, 0)', 'rgb(0, 0, 255)');
var clear = source('a', 'rgba(0, 255, 0, 0)', 'none');
var transparentFill = source('a', 'rgb(0, 255, 0)', 'none', { fillOpacity: '0' });
var other = source('b', 'rgb(0, 255, 0)', 'none');
var hits = [red, blue, both, clear, transparentFill, other].map(function (item) { var hit = element(); hit.data('selectionSource', item); return hit; });
var hitGroup = { selectAll: function () { return hits; } };
var groupA = { node: { contains: function (node) { return node.file == 'a'; } } };
var groupB = { node: { contains: function (node) { return node.file == 'b'; } } };
var units = ko.observable('mm');
var selection = new SelectionViewModel({ pxPerInch: function () { return 96; } }, { unitConverter: new UnitConverter(units) }, selectionGroup, hitGroup);
`);
assert.equal(run('JSON.stringify(selection.getColorsForGroup(groupA))'), '["#0000ff","#ff0000"]');
assert.equal(run('JSON.stringify(selection.getColorsForGroup(groupB))'), '["#00ff00"]');
run('selection.selectAllInGroup(groupA, "#ff0000");');
assert.equal(run('selection.selNumSelected()'), 2);
assert.equal(run('selected.every(function (item) { return item.attr("fill") == "none"; })'), true);
run('selection.selectAllInGroup(groupA, "#0000ff");');
assert.equal(run('selection.selNumSelected()'), 2);
assert.equal(run('selected.some(function (item) { return item.data("selectionSource") === red; })'), false);
run('selection.selectAllInGroup(groupA, "#0000ff");');
assert.equal(run('selection.selNumSelected()'), 2); // Repeating never deselects or duplicates.
run('selection.selectAllInGroup(groupB);');
assert.equal(run('selection.selNumSelected()'), 1);
assert.equal(run('selected[0].data("selectionSource") === other'), true);
run(`
var calls = [];
var files = new SvgFilesViewModel({ selected: function (file, color) { calls.push({ name: file.name, color: color }); } });
var a = files.addFile('a.svg', '<svg/>'); a.colors(['#ff0000']);
var b = files.addFile('b.svg', '<svg/>', false); b.colors(['#00ff00']);
files.selectAll(a); files.selectColor(a, '#ff0000'); files.selectColor(a, '#00ff00'); files.selectAll(b); files.selectColor(b, '#00ff00');
`);
assert.equal(run('calls.length'), 2);
assert.equal(run('calls[1].color'), '#ff0000');
run('files.removeFile(a); files.selectAll(a);');
assert.equal(run('calls.length'), 2);
console.log('Color selection: per-file palette, fill/stroke colors, transparent paint, replacement, repeat clicks, outlines, and hidden/deleted file guards passed.');
