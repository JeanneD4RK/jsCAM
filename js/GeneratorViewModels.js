// Copyright 2026 jsCAM contributors
// SPDX-License-Identifier: GPL-3.0-or-later
function GeneratorPreview(self, build, actions) {
    "use strict";
    var token = 0, timer;
    self.result = ko.observable(null);
    self.loading = ko.observable(false);
    self.error = ko.observable("");
    self.previewSrc = ko.computed(function () {
        var result = self.result();
        return result ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(result.previewSvg || result.svg) : null;
    });
    self.dimensions = ko.computed(function () {
        var result = self.result();
        return result ? result.width.toFixed(3) + " × " + result.height.toFixed(3) + " mm" : "";
    });
    self.refresh = function () {
        clearTimeout(timer);
        var request = ++token;
        self.result(null);
        self.error("");
        self.loading(true);
        var options = self.options();
        return jscut.generators.loadFont(self.fontId()).then(function (font) {
            if (request != token) return;
            var result = build(font, options);
            if (request == token) self.result(result);
        }).catch(function (error) {
            if (request == token) self.error(error.message || String(error));
        }).then(function () { if (request == token) self.loading(false); });
    };
    function schedule() {
        ++token;
        clearTimeout(timer);
        self.result(null);
        self.loading(true);
        timer = setTimeout(self.refresh, 180);
    }
    self.options.subscribe(schedule);
    self.fontId.subscribe(schedule);
    self.downloadSvg = function () { if (self.result()) actions.downloadSvg(self.result()); };
    self.addSvg = function () { if (self.result()) actions.addSvg(self.result()); };
    self.refresh();
}

function TextGeneratorViewModel(actions) {
    "use strict";
    var self = this;
    self.text = ko.observable("jsCAM");
    self.height = ko.observable(8);
    self.fontId = ko.observable(jscamFonts[0].id);
    self.fontSearch = ko.observable("");
    self.fonts = jscamFonts;
    self.filteredFonts = ko.computed(function () {
        var search = self.fontSearch().toLowerCase();
        return jscamFonts.filter(function (font) { return font.name.toLowerCase().indexOf(search) >= 0; });
    });
    self.chooseFont = function (font) { self.fontId(font.id); };
    self.options = ko.computed(function () { return { text: self.text(), height: self.height() }; });
    GeneratorPreview(self, function (font, options) { return jscut.generators.outlineText(font, options.text, options.height); }, actions);
    self.toJson = function () { return { text: self.text(), height: self.height(), fontId: self.fontId() }; };
    self.fromJson = function (json) {
        if (!json) return;
        if (typeof json.text == "string") self.text(json.text);
        if (typeof json.height != "undefined") self.height(json.height);
        if (jscamFonts.some(function (font) { return font.id == json.fontId; })) self.fontId(json.fontId);
    };
}

function MaterialTestViewModel(actions, maxS) {
    "use strict";
    var self = this;
    function entry(value) { return { value: ko.observable(value) }; }
    self.rows = ko.observableArray([5, 10, 25].map(entry));
    self.columns = ko.observableArray([100, 250, 500, 750, 1000].map(entry));
    self.width = ko.observable(40);
    self.height = ko.observable(24);
    self.spacing = ko.observable(.1);
    self.textHeight = ko.observable(1.6);
    self.labelSpeed = ko.observable(500);
    self.labelPower = ko.observable(10);
    self.passes = ko.observable(1);
    self.margin = ko.observable(.6);
    self.gap = ko.observable(.6);
    self.maxS = maxS;
    self.fontId = ko.observable(jscamFonts[0].id);
    self.fonts = jscamFonts;
    var maxGrid = self.maxGrid = jscut.generators.MAX_GRID;
    // An empty or invalid last value restarts from a sensible default.
    function next(list, step, fallback, max) {
        var last = Number(list[list.length - 1].value());
        var value = isFinite(last) && String(list[list.length - 1].value()).trim() !== "" ? last + step : fallback;
        return typeof max == "undefined" ? value : Math.min(max, value);
    }
    self.addLine = function () { if (self.rows().length < maxGrid) self.rows.push(entry(next(self.rows(), 10, 10, 100))); };
    self.addColumn = function () { if (self.columns().length < maxGrid) self.columns.push(entry(next(self.columns(), 250, 500))); };
    self.removeLine = function (row) { if (self.rows().length > 1) self.rows.remove(row); };
    self.removeColumn = function (column) { if (self.columns().length > 1) self.columns.remove(column); };
    self.lowPower = function () { self.rows([5, 10, 25].map(entry)); };
    self.highPower = function () { self.rows([50, 75, 100].map(entry)); };
    self.options = ko.computed(function () {
        return {
            width: self.width(), height: self.height(), spacing: self.spacing(), textHeight: self.textHeight(),
            labelSpeed: self.labelSpeed(), labelPower: self.labelPower(), passes: self.passes(), maxS: self.maxS(),
            margin: self.margin(), gap: self.gap(),
            powers: self.rows().map(function (row) { return row.value(); }),
            speeds: self.columns().map(function (column) { return column.value(); }),
        };
    });
    GeneratorPreview(self, jscut.generators.materialTest, actions);
    self.downloadGcode = function () { if (self.result()) actions.downloadGcode(self.result()); };
    self.toJson = function () {
        var result = self.options();
        delete result.maxS;
        result.fontId = self.fontId();
        return result;
    };
    self.fromJson = function (json) {
        if (!json) return;
        ["width", "height", "spacing", "textHeight", "labelSpeed", "labelPower", "passes", "margin", "gap"].forEach(function (key) {
            if (typeof json[key] != "undefined") self[key](json[key]);
        });
        if (Array.isArray(json.powers) && json.powers.length > 0 && json.powers.length <= maxGrid) self.rows(json.powers.map(entry));
        if (Array.isArray(json.speeds) && json.speeds.length > 0 && json.speeds.length <= maxGrid) self.columns(json.speeds.map(entry));
        if (jscamFonts.some(function (font) { return font.id == json.fontId; })) self.fontId(json.fontId);
    };
}
