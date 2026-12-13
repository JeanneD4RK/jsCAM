// Run with node tests/generators.js. Uses actual bundled fonts and CAM code.
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var opentype = require('../lib/opentype/opentype.min.js');
var context = vm.createContext({ console: console, opentype: opentype, setTimeout: setTimeout, clearTimeout: clearTimeout, Promise: Promise });
vm.runInContext('var self=this; var navigator={userAgent:"node"};', context);
['lib/knockout-3.1.0.js','lib/clipper_unminified-6.1.3.2.js','js/FontCatalog.js','js/path.js','js/Cam.js','js/Generators.js','js/GeneratorViewModels.js'].forEach(function (file) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
});
function run(code) { return vm.runInContext(code, context); }
function load(entry) {
    var data = fs.readFileSync(entry.url);
    return opentype.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
}
function close(a, b, tolerance) { assert.ok(Math.abs(a-b) < (tolerance || .0001), a + ' != ' + b); }
async function main() {
    assert.equal(context.jscamFonts.length, 30);
    for (var entry of context.jscamFonts) {
        context.font = load(entry);
        var result = run('jscut.generators.outlineText(font,"Été B8 123",8)');
        assert.ok(result.width > 0);
        close(result.height, 8);
        var open = false;
        for (var cmd of result.commands) {
            if (cmd.type == 'M') { assert.equal(open, false, entry.name); open = true; }
            else if (cmd.type == 'Z') { assert.equal(open, true); open = false; }
        }
        assert.equal(open, false, entry.name);
        assert.doesNotMatch(result.svg, /<text|font-family|NaN|Infinity/);
        assert.ok(fs.existsSync(entry.preview));
    }
    context.font = load(context.jscamFonts[0]);
    var text = run('jscut.generators.outlineText(font,"B8\\nÉté Ω",12)');
    var p = new opentype.Path(); p.commands = text.commands;
    var bounds = p.getBoundingBox();
    close(bounds.x1, 0); close(bounds.y1, 0); close(bounds.y2, 12); close(bounds.x2, text.width);
    context.textCommands = text.commands;
    assert.equal(run('jscut.generators.flatten(textCommands).every(function (p) { return p[0].X == p[p.length-1].X && p[0].Y == p[p.length-1].Y; })'), true);
    assert.throws(function () { run('jscut.generators.outlineText(font,"🙂",8)'); }, /glyph/);
    assert.throws(function () { run('jscut.generators.outlineText(font,"   ",8)'); }, /text/);
    assert.throws(function () { run('jscut.generators.outlineText(font,"PCB",0)'); }, /positive/);
    var safe = run('jscut.generators.outlineText(font,"<script>",8)');
    assert.doesNotMatch(safe.svg, /<script>/);
    run('var options={width:40,height:24,powers:[5,10,25],speeds:[100,250,500,750,1000],spacing:.1,textHeight:1.6,labelSpeed:500,labelPower:10,maxS:255,passes:1}; var test=jscut.generators.materialTest(font,options);');
    assert.equal(run('test.jobs.length'), 16);
    assert.equal(run('new Set(test.jobs.map(function (job) { return job.color; })).size'), 16);
    assert.equal(run('test.jobs[test.jobs.length-1].name'), 'Legends');
    assert.equal(run('test.jobs[test.jobs.length-1].passes'), 1);
    assert.match(run('test.svg'), /width="40mm" height="24mm"/);
    assert.doesNotMatch(run('test.svg'), /<text/);
    assert.match(run('test.gcode'), / S12\.75\r\n/);
    assert.match(run('test.gcode'), /F1000/);
    assert.doesNotMatch(run('test.gcode'), /\bM3\b|\bG92\b|\bZ[-\d]|NaN|Infinity/);
    var armed=false, xy=null, actual=[];
    for (var line of run('test.gcode').split(/\r?\n/)) {
        if (/^M5/.test(line)) armed=false;
        if (/^M4/.test(line)) { assert.match(line,/S0$/); armed=true; }
        if (/^G0 /.test(line)) assert.equal(armed,false);
        var point=/^G[01] X([\d.-]+) Y([\d.-]+)/.exec(line);
        if (point) {
            var x=+point[1],y=+point[2];
            assert.ok(x>=0 && x<=40 && y>=0 && y<=24);
            if (/^G1 /.test(line)) { assert.equal(armed,true); assert.notDeepEqual([x,y],xy); actual.push([x,y]); }
            xy=[x,y];
        }
    }
    assert.deepEqual(xy,[0,0]); assert.equal(armed,false);
    // Preview path coordinates are derived from the exact same CAM paths as G-code.
    var expected = run('test.jobs.reduce(function (points, job) { job.paths.forEach(function (path) { path.path.slice(1).forEach(function (p) { points.push([Number((p.X*25.4/100000).toFixed(4)),Number((24-p.Y*25.4/100000).toFixed(4))]); }); }); return points; },[])');
    assert.equal(expected.length, actual.length);
    expected.forEach(function (point, index) { close(point[0], actual[index][0], .0002); close(point[1], actual[index][1], .0002); });
    // Margin and gap are configurable; cells honour them exactly.
    run('var spaced=jscut.generators.materialTest(font,{width:40,height:24,powers:[5,10],speeds:[100,250],spacing:.2,textHeight:1.6,labelSpeed:500,labelPower:10,maxS:1000,passes:1,margin:2,gap:1.5});');
    var c0 = run('spaced.jobs[0].geometry[0]'), c1 = run('spaced.jobs[1].geometry[0]');
    close(c1[0].X - c0[1].X, 1.5);
    close(run('spaced.jobs[0].geometry[0][2].Y'), 24 - 2);
    // The "mm/min" unit stays within 80% of the row-label column, even when
    // that column is narrow (a single short power label).
    run('var narrow=jscut.generators.materialTest(font,{width:40,height:24,powers:[5],speeds:[100,250],spacing:.2,textHeight:1.6,labelSpeed:500,labelPower:10,maxS:1000,passes:1});');
    var firstCellX = run('narrow.jobs[0].geometry[0][0].X'), headerBottom = .6 + 1.6;
    var left = firstCellX - .6;
    var legends = JSON.parse(run('JSON.stringify(narrow.jobs[narrow.jobs.length-1].geometry)'));
    var unitRight = Math.max.apply(null, legends.reduce(function (xs, path) {
        path.forEach(function (p) { if (p.Y < headerBottom && p.X < firstCellX) xs.push(p.X); }); return xs; }, []));
    assert.ok(unitRight <= .6 + .8 * left + .001, 'mm/min ends at ' + unitRight + ', column is ' + left);
    for (var invalid of ['options.powers=[101]','options.speeds=[0]','options.width=1','options.labelPower=0','options.spacing=0','options.passes=1.5','options.maxS=0','options.margin=-1','options.gap=""']) {
        run('var options={width:40,height:24,powers:[5,10,25],speeds:[100,250,500,750,1000],spacing:.1,textHeight:1.6,labelSpeed:500,labelPower:10,maxS:1000,passes:1}');
        run(invalid);
        assert.throws(function () { run('jscut.generators.materialTest(font,options)'); });
    }
    // View-model actions: dynamic rows/columns, saved settings and stale async previews.
    run('jscut.generators.loadFont=function () { return Promise.resolve(font); }; var actions={addSvg:function(){},downloadSvg:function(){},downloadGcode:function(){}}; var model=new MaterialTestViewModel(actions,ko.observable(1000));');
    await run('model.refresh()');
    assert.ok(run('model.result()'));
    run('model.width(60); model.height(32); model.addLine(); model.addColumn(); model.rows()[3].value(75); model.columns()[5].value(1500);');
    await run('model.refresh()');
    assert.equal(run('model.result().jobs.length'),25);
    run('var saved=model.toJson(); model.lowPower(); model.fromJson(saved);');
    run('model.margin(1); var savedMargin=model.toJson().margin;');
    assert.equal(run('savedMargin'),1);
    run('model.margin(.6);');
    await run('model.refresh()');
    assert.equal(run('model.rows()[3].value()'),75);
    assert.equal(run('model.columns()[5].value()'),1500);
    // Adding after an empty value starts from a default instead of NaN.
    run('var blank=new MaterialTestViewModel(actions,ko.observable(1000)); blank.rows()[2].value(""); blank.addLine(); blank.columns()[4].value(""); blank.addColumn();');
    assert.equal(run('blank.rows()[3].value()'),10);
    assert.equal(run('blank.columns()[5].value()'),500);
    run('model.rows()[0].value(101);');
    assert.equal(run('model.result()'),null);
    await run('model.refresh()');
    assert.match(run('model.error()'),/Power/);
    run('var waiting=[]; jscut.generators.loadFont=function(){return new Promise(function(resolve){waiting.push(resolve);});}; var tm=new TextGeneratorViewModel(actions); tm.text("OLD"); var old=tm.refresh(); tm.text("NEW"); var latest=tm.refresh();');
    run('waiting[2](font);'); await run('latest');
    var newest=run('tm.result().svg');
    run('waiting[1](font); waiting[0](font);'); await run('old');
    assert.equal(run('tm.result().svg'),newest);
    assert.match(newest,/NEW/);
    console.log('Generators: 30 fonts, closed contours, mm dimensions, accents/holes, dynamic test matrix, preview/G-code parity, validation, saved settings and async ordering passed.');
}
main().catch(function (error) { console.error(error); process.exitCode=1; });
