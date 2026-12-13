// Run with node tests/svg-files.js. Tests source lifecycle and shared coordinates.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var context = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
['lib/knockout-3.1.0.js', 'js/SvgViewModel.js', 'js/SvgFilesViewModel.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function run(code) { return vm.runInContext(code, context); }
run(`
var svg = new SvgViewModel();
var changes = 0;
var removals = 0;
var files = new SvgFilesViewModel({
    added: function (file) {
        var values = /viewBox="([^"]+)"/.exec(file.content)[1].split(' ').map(Number);
        file.bounds = { x: values[0], y: values[1], width: values[2], height: values[3] };
        file.originalBounds = JSON.stringify(file.bounds);
    },
    removed: function () { ++removals; },
    changed: function (items) {
        ++changes;
        svg.setSourceBounds(files.getBounds());
        // Stand-in for the rendered scene bounds, which only includes visible sources.
        var visible = items.filter(function (file) { return file.visible(); });
        var scene = visible.length ? visible[0].bounds : { x: 0, y: 0, width: 0, height: 0 };
        svg.fitViewport(scene, 800, 400, true);
    },
});
var first = files.addFile('holes.svg', '<svg viewBox="10 20 100 50"><path d="M10 20L110 70"/></svg>');
var second = files.addFile('outline.svg', '<svg viewBox="-20 10 200 100"><path d="M-20 10L180 110"/></svg>');
`);
assert.equal(run('files.files().length'), 2);
assert.equal(run('files.getBounds().x'), -20);
assert.equal(run('files.getBounds().y'), 10);
assert.equal(run('files.getBounds().width'), 200);
assert.equal(run('files.getBounds().height'), 100);
run('svg.zoomBy(3); first.visible(false);');
assert.equal(run('svg.zoom()'), 1);
assert.equal(run('files.getBounds().width'), 200);
assert.equal(run('first.originalBounds == JSON.stringify(first.bounds)'), true);
assert.equal(run('second.originalBounds == JSON.stringify(second.bounds)'), true);
run('var before = changes; files.showOnly(first);');
assert.equal(run('first.visible()'), true);
assert.equal(run('second.visible()'), false);
assert.equal(run('changes - before'), 1);
assert.equal(run('svg.viewport().centerX'), 60);
assert.equal(run('svg.viewport().centerY'), 45);
assert.equal(run('files.getBounds().x'), -20); // Hidden sources keep their shared placement.
run('files.showAll();');
assert.equal(run('files.files().every(function (file) { return file.visible(); })'), true);
run('second.visible(false); var saved = files.toJson(); var json = JSON.stringify(saved); files.fromJson(JSON.parse(json));');
assert.equal(run('files.files().length'), 2);
assert.equal(run('files.files()[0].name'), 'holes.svg');
assert.equal(run('files.files()[1].visible()'), false);
assert.equal(run('JSON.stringify(files.toJson())'), run('json'));
assert.equal(run('removals'), 2);
run('var oldFile = files.files()[1]; files.removeFile(oldFile); var removedChanges = changes; oldFile.visible(true);');
assert.equal(run('files.files().length'), 1);
assert.equal(run('changes'), run('removedChanges')); // Removed subscriptions cannot refresh the scene.
assert.equal(run('files.getBounds().x'), 10);
assert.equal(run('files.getBounds().width'), 100);
run('var stable = JSON.stringify(files.toJson());');
assert.throws(function () { run('files.fromJson([{ name: "invalid.svg" }]);'); }, /Invalid SVG/);
assert.equal(run('JSON.stringify(files.toJson())'), run('stable'));
run('files.fromJson(undefined);');
assert.equal(run('files.files().length'), 1); // Legacy settings keep sources already loaded.
run('files.files()[0].visible(false);');
assert.equal(run('svg.zoom()'), 1);
assert.doesNotMatch(run('svg.viewBox()'), /NaN|Infinity/);
run('files.fromJson([]);');
assert.equal(run('files.files().length'), 0);
assert.equal(run('files.getBounds().width'), 0);
assert.equal(run('svg.finalWidth()'), 0);
// Untrusted SVG content: script-capable elements, event handlers and
// javascript: links are removed before insertion. Minimal DOM stand-in.
run(`
function fakeElement(name, attrs, children) {
    var el = { nodeType: 1, localName: name, childNodes: children || [], attributes: [] };
    Object.keys(attrs || {}).forEach(function (key) { el.attributes.push({ name: key, localName: key.replace(/^(xlink|xml):/, ""), value: attrs[key] }); });
    el.removeChild = function (child) { el.childNodes.splice(el.childNodes.indexOf(child), 1); };
    el.removeAttribute = function (name) { el.attributes = el.attributes.filter(function (a) { return a.name != name; }); };
    el.setAttribute = function (name, value) {
        var attr = el.attributes.filter(function (a) { return a.name == name; })[0];
        if (attr) attr.value = value; else el.attributes.push({ name: name, localName: name, value: value });
    };
    return el;
}
function attr(el, name) {
    var a = el.attributes.filter(function (a) { return a.name == name; })[0];
    return a ? a.value : null;
}
var link = fakeElement("a", { "xlink:href": "javascript:alert(1)" }, [fakeElement("circle", { r: "2", onmouseover: "x()" })]);
var safeLink = fakeElement("a", { href: "#part" });
var untrusted = fakeElement("svg", { onload: "x()", width: "10" }, [
    fakeElement("script"), fakeElement("foreignObject"), fakeElement("rect", { ONCLICK: "x()", fill: "red" }), link, safeLink, { nodeType: 3 }]);
sanitizeSvgElement(untrusted);
`);
assert.equal(run('untrusted.childNodes.map(function (c) { return c.localName || "#text"; }).join()'), 'rect,a,a,#text');
assert.equal(run('untrusted.attributes.map(function (a) { return a.name; }).join()'), 'width');
assert.equal(run('untrusted.childNodes[0].attributes.map(function (a) { return a.name; }).join()'), 'fill');
assert.equal(run('link.attributes.length + link.childNodes[0].attributes.length'), 1);
assert.equal(run('safeLink.attributes[0].value'), '#part');
// Obfuscated links, animations, Bootstrap data-API triggers and external references.
run(`
var tabLink = fakeElement("a", { href: "jav\tascript:x" });
var dataApi = fakeElement("rect", { "data-toggle": "collapse", "data-target": "<img src=x>", width: "1" });
var remoteImage = fakeElement("image", { href: "http://x/y.png" });
var remoteUse = fakeElement("use", { "xlink:href": "http://x#a" });
var localUse = fakeElement("use", { href: "#a" });
var inlineImage = fakeElement("image", { href: "data:image/png;base64,AA==" });
var based = fakeElement("g", { "xml:base": "http://x/" });
var remoteFill = fakeElement("rect", { fill: "url(http://x)" });
var localFill = fakeElement("rect", { fill: "url(#g)" });
var styled = fakeElement("rect", { style: "fill:url(http://x)" });
var sheet = fakeElement("style");
sheet.textContent = "@import url(http://x); .a{fill:url(http://y)}";
var hostile = fakeElement("svg", {}, [tabLink, fakeElement("set"), fakeElement("animate"), dataApi, remoteImage, remoteUse,
    localUse, inlineImage, based, remoteFill, localFill, styled, sheet]);
sanitizeSvgElement(hostile);
`);
assert.equal(run('hostile.childNodes.some(function (c) { return c.localName == "set" || c.localName == "animate"; })'), false);
assert.equal(run('attr(tabLink, "href")'), null);
assert.equal(run('dataApi.attributes.map(function (a) { return a.name; }).join()'), 'width');
assert.equal(run('attr(remoteImage, "href")'), null);
assert.equal(run('attr(remoteUse, "xlink:href")'), null);
assert.equal(run('attr(based, "xml:base")'), null);
assert.equal(run('attr(remoteFill, "fill")'), null);
assert.equal(run('attr(localUse, "href")'), '#a');
assert.equal(run('attr(inlineImage, "href")'), 'data:image/png;base64,AA==');
assert.equal(run('attr(localFill, "fill")'), 'url(#g)');
assert.equal(run('attr(styled, "style")'), 'fill:none');
// <style> would apply page-wide: removed (its rules are inlined first in browsers, see tests/browser/smoke.mjs).
assert.equal(run('hostile.childNodes.indexOf(sheet)'), -1);
// Bypasses of the plain url()/@import filters: CSS escapes, comments, image-set(),
// HTML parsed inside <desc>, processing instructions and Knockout comment bindings.
run(`
var escaped = fakeElement("style");
escaped.textContent = "@\\\\69mport 'http://x'; .a{fill:\\\\75rl(http://y)} .b{fill:u/**/rl(http://z)} .c{background:image-set('http://w' 1x)}";
var escapedStyle = fakeElement("rect", { style: "fill:\\\\75rl(http://x)" });
var escapedFill = fakeElement("rect", { fill: "\\\\75rl(http://x)" });
var htmlImage = fakeElement("img", { src: "http://x/y.png" });
htmlImage.namespaceURI = "http://www.w3.org/1999/xhtml";
var desc = fakeElement("desc", {}, [htmlImage]);
desc.namespaceURI = "http://www.w3.org/2000/svg";
var nested = fakeElement("svg", {}, [escaped, escapedStyle, escapedFill, desc, { nodeType: 7 }, { nodeType: 8 }, { nodeType: 3 }]);
sanitizeSvgElement(nested);
`);
assert.doesNotMatch(run('attr(escapedStyle, "style")'), /url\(|\\/i);
assert.equal(run('attr(escapedFill, "fill")'), null);
assert.equal(run('desc.childNodes.length'), 0);
assert.equal(run('nested.childNodes.map(function (c) { return c.localName || c.nodeType; }).join()'), 'rect,rect,desc,3');
console.log('SVG files: independent visibility, solo/all, deletion, shared coordinates, refit, bounds, persistence, legacy settings and SVG sanitizing passed.');
