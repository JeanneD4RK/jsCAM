// Modified 2026 by the jsCAM contributors; see git history.
// Copyright 2014 Todd Fleming
//
// This file is part of jscut.
//
// jscut is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// jscut is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with jscut.  If not, see <http://www.gnu.org/licenses/>.

function SelectionViewModel(svgViewModel, materialViewModel, selectionGroup, hitGroup, hoverGroup) {
    "use strict";
    var self = this;

    self.selMinNumSegments = ko.observable("1");
    self.selMinSegmentLength = ko.observable("0.01");
    self.selNumSelected = ko.observable(0);
    // While on, a primary-button drag on the drawing selects with a rectangle
    // instead of panning.
    self.rectMode = ko.observable(false);
    self.toggleRectMode = function () {
        self.rectMode(!self.rectMode());
    };
    // Rectangle filter: undefined takes filled shapes only, RECT_ALL every
    // shape, a color only the shapes painted with it. rectColors lists
    // RECT_ALL and the colors of the visible shapes.
    var RECT_ALL = self.RECT_ALL = "all";
    self.rectColors = ko.observableArray([RECT_ALL]);
    self.rectColor = ko.observable();

    materialViewModel.unitConverter.add(self.selMinSegmentLength);
    self.selMinSegmentLength.fromInch(.01);

    var hoveredElement = null;

    function getPath(elem, alertFn) {
        return jscut.priv.path.getLinearSnapPathFromElement(elem, self.selMinNumSegments(), self.selMinSegmentLength.toInch() * svgViewModel.pxPerInch(), alertFn, selectionGroup);
    }

    function getSource(elem) {
        return elem.data("selectionSource") || elem;
    }

    self.clearHover = function () {
        if (hoverGroup)
            hoverGroup.selectAll("path").remove();
        hoveredElement = null;
    };

    self.hoverOnSvg = function (elem) {
        if (!hoverGroup)
            return;
        var source = elem ? getSource(elem) : null;
        var hit = source ? source.data("selectionHitArea") : null;
        if (!hit) {
            self.clearHover();
            return;
        }
        if (hoveredElement === source)
            return;
        self.clearHover();
        hoveredElement = source;
        hoverGroup.path(hit.attr("d")).attr({ "class": "hoverPath", "fill": "none" });
    };

    self.updateHitAreas = function (contentGroup) {
        if (!hitGroup)
            return;
        self.clearHover();
        hitGroup.selectAll("path").forEach(function (hit) {
            getSource(hit).removeData("selectionHitArea");
            hit.remove();
        });
        contentGroup.selectAll("path, rect, circle, ellipse, line, polyline, polygon").forEach(function (elem) {
            // Definitions are not rendered items and must not become selectable.
            var node = elem.node.parentNode;
            while (node && node !== contentGroup.node) {
                if (/^(defs|clipPath|mask|pattern|marker|symbol)$/i.test(node.nodeName) || window.getComputedStyle(node).display == "none" || Number(window.getComputedStyle(node).opacity) == 0)
                    return;
                node = node.parentNode;
            }
            var style = window.getComputedStyle(elem.node);
            if (style.display == "none" || style.visibility == "hidden" || style.visibility == "collapse" || Number(style.opacity) == 0)
                return;
            if (sourceColors(elem, style).length == 0 && String(style.fill).indexOf("url(") != 0 && String(style.stroke).indexOf("url(") != 0)
                return;
            var path = getPath(elem, function () {});
            if (path == null)
                return;
            var hit = hitGroup.path(path);
            hit.attr({
                "class": "selectionHitArea",
                "fill": "none",
                "fill-rule": elem.attr("fill-rule"),
            });
            hit.data("selectionSource", elem);
            elem.data("selectionHitArea", hit);
        });
        var colors = [];
        hitGroup.selectAll("path").forEach(function (hit) {
            sourceColors(getSource(hit)).forEach(function (color) {
                if (colors.indexOf(color) < 0)
                    colors.push(color);
            });
        });
        self.rectColors([RECT_ALL].concat(colors.sort()));
    };

    function normalizeColor(color) {
        color = String(color || "").trim().toLowerCase();
        if (!color || color == "none" || color == "transparent" || color.indexOf("url(") == 0)
            return null;
        var rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(color);
        if (rgb) {
            var alpha = typeof rgb[4] == "undefined" ? 1 : Number(rgb[4]);
            if (alpha == 0)
                return null;
            if (alpha == 1)
                return "#" + rgb.slice(1, 4).map(function (value) {
                    return ("0" + Math.max(0, Math.min(255, Math.round(Number(value)))).toString(16)).slice(-2);
                }).join("");
        }
        return color;
    }

    // Visible colors of a source; paints limits them to ["fill"] or ["stroke"].
    function sourceColors(source, style, paints) {
        style = style || window.getComputedStyle(source.node);
        var colors = [];
        if (Number(style.opacity) == 0)
            return colors;
        (paints || ["fill", "stroke"]).forEach(function (paint) {
            if (Number(style[paint + "Opacity"]) == 0 || (paint == "stroke" && parseFloat(style.strokeWidth) == 0))
                return;
            var color = normalizeColor(String(style[paint]).toLowerCase() == "currentcolor" ? style.color : style[paint]);
            if (color && colors.indexOf(color) < 0)
                colors.push(color);
        });
        return colors;
    }

    // Whether the rectangle filter takes a source: by default only filled
    // shapes, since a stroke-only outline (board edge, pad ring) would turn
    // into an area covering everything inside it; RECT_ALL takes every shape.
    function rectTakes(source) {
        var filter = self.rectColor();
        if (filter == RECT_ALL)
            return true;
        if (!filter)
            return sourceColors(source, null, ["fill"]).length > 0;
        return sourceColors(source).indexOf(filter) >= 0;
    }

    function sourcesInGroup(group) {
        var sources = [];
        if (hitGroup)
            hitGroup.selectAll("path").forEach(function (hit) {
                var source = getSource(hit);
                if (group.node.contains(source.node))
                    sources.push(source);
            });
        return sources;
    }

    self.getColorsForGroup = function (group) {
        var colors = [];
        sourcesInGroup(group).forEach(function (source) {
            sourceColors(source).forEach(function (color) {
                if (colors.indexOf(color) < 0)
                    colors.push(color);
            });
        });
        return colors.sort();
    };

    function selectionOf(source) {
        var selected = null;
        selectionGroup.selectAll("path").forEach(function (path) {
            if (path.data("selectionSource") === source)
                selected = path;
        });
        return selected;
    }

    // Select a source, or only its part inside rect (selection coordinates).
    // A shape crossing the rectangle edge becomes the closed area it shares
    // with the rectangle, ready to pocket; a stroke-only shape keeps only
    // its lines inside the rectangle. Stroke-only shapes are marked so Laser
    // Engrave follows them as lines instead of filling them as areas.
    function addSource(source, rect) {
        var alertFn = function (msg) { showAlert(msg, "alert-warning"); };
        var path = getPath(source, alertFn);
        var evenodd = source.attr("fill-rule") == "evenodd";
        var strokeOnly = sourceColors(source, null, ["fill"]).length == 0 && sourceColors(source, null, ["stroke"]).length > 0;
        if (path != null && rect)
            path = jscut.priv.path.intersectSnapPathWithRect(path, !evenodd, rect, svgViewModel.pxPerInch(), alertFn, strokeOnly);
        if (path == null)
            return false;
        var newPath = selectionGroup.path(path);
        newPath.attr({ "class": "selectedPath", "fill": "none" });
        newPath.data("selectionSource", source);
        if (evenodd)
            newPath.attr("fill-rule", "evenodd");
        if (strokeOnly)
            newPath.data("strokeOnly", true);
        self.selNumSelected(self.selNumSelected() + 1);
        return true;
    }

    // Add every visible shape touching rect (selection coordinates) and taken
    // by the rectangle filter to the selection; shapes crossing its
    // edge contribute only their inside part. Shapes that are already selected
    // are left as they are.
    self.selectInRect = function (rect) {
        if (!hitGroup || !(rect.width > 0 && rect.height > 0))
            return 0;
        var added = 0;
        hitGroup.selectAll("path").forEach(function (hit) {
            var source = getSource(hit);
            if (selectionOf(source) || !rectTakes(source))
                return;
            if (hit.node.getBBox) {
                var box = hit.node.getBBox();
                if (box.x > rect.x + rect.width || box.y > rect.y + rect.height || box.x + box.width < rect.x || box.y + box.height < rect.y)
                    return;
            }
            if (addSource(source, rect))
                ++added;
        });
        self.clearHover();
        return added;
    };

    // Bulk actions replace the selection, rather than toggling already selected items.
    self.selectAllInGroup = function (group, color) {
        self.clearSelection();
        sourcesInGroup(group).forEach(function (source) {
            if (typeof color == "undefined" || sourceColors(source).indexOf(color) >= 0)
                addSource(source);
        });
    };

    self.clickOnSvg = function (elem) {
        if (elem.attr("class") == "selectedPath") {
            elem.remove();
            self.clearHover();
            self.selNumSelected(self.selNumSelected() - 1);
            return true;
        }

        elem = getSource(elem);
        var selected = selectionOf(elem);
        if (selected) {
            selected.remove();
            self.selNumSelected(self.selNumSelected() - 1);
            self.clearHover();
            return true;
        }

        addSource(elem);

        return true;
    }

    self.getSelection = function () {
        return selectionGroup.selectAll("path");
    }

    // Selected paths as operation/tab raw paths. transform maps a snap.svg
    // path from selection coordinates to stored coordinates.
    self.getRawPaths = function (transform) {
        var rawPaths = [];
        self.getSelection().forEach(function (element) {
            var rawPath = {
                'path': transform(Snap.parsePathString(element.attr('d'))),
                'nonzero': element.attr("fill-rule") != "evenodd",
            };
            if (element.data("strokeOnly"))
                rawPath.strokeOnly = true;
            rawPaths.push(rawPath);
        });
        return rawPaths;
    };

    self.removeSelectionForGroup = function (group) {
        selectionGroup.selectAll("path").forEach(function (path) {
            var source = path.data("selectionSource");
            if (source && group.node.contains(source.node))
                path.remove();
        });
        self.selNumSelected(selectionGroup.selectAll("path").length);
        self.clearHover();
    };

    self.clearSelection = function () {
        selectionGroup.selectAll("path").remove();
        self.selNumSelected(0);
        self.clearHover();
    }

    self.toJson = function () {
        return {
            'minNumSegments': self.selMinNumSegments(),
            'minSegmentLength': self.selMinSegmentLength(),
        };
    }

    self.fromJson = function (json) {
        function f(j, o) {
            if (typeof j !== "undefined")
                o(j);
        }

        if (json) {
            f(json.minNumSegments, self.selMinNumSegments);
            f(json.minSegmentLength, self.selMinSegmentLength);
        }
    }
}
