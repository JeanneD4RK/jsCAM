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

function ToolModel() {
    var self = this;
    self.units = ko.observable("mm");
    self.unitConverter = new UnitConverter(self.units);
    self.diameter = ko.observable(1);
    self.angle = ko.observable(180);
    self.passDepth = ko.observable(.25);
    self.stepover = ko.observable(.4);
    self.rapidRate = ko.observable(2540);
    self.plungeRate = ko.observable(127);
    self.cutRate = ko.observable(120);

    self.unitConverter.add(self.diameter);
    self.unitConverter.add(self.passDepth);
    self.unitConverter.add(self.rapidRate);
    self.unitConverter.add(self.plungeRate);
    self.unitConverter.add(self.cutRate);

    self.angle.subscribe(function (newValue) {
        if (newValue <= 0 || newValue > 180)
            self.angle(180);
    });

    self.getCamArgs = function () {
        var result = {
            diameterClipper: self.diameter.toInch() * jscut.priv.path.inchToClipperScale,
            passDepthClipper: self.passDepth.toInch() * jscut.priv.path.inchToClipperScale,
            stepover: Number(self.stepover()),
        };
        if (result.diameterClipper <= 0) {
            showAlert("Tool diameter must be greater than 0", "alert-danger");
            return null;
        }
        if (result.stepover <= 0) {
            showAlert("Tool stepover must be greater than 0", "alert-danger");
            return null;
        }
        if (result.stepover > 1) {
            showAlert("Tool stepover must be less than or equal to 1", "alert-danger");
            return null;
        }
        return result;
    }

    self.toJson = function () {
        return {
            'units': self.units(),
            'diameter': self.diameter(),
            'angle': self.angle(),
            'passDepth': self.passDepth(),
            'stepover': self.stepover(),
            'rapidRate': self.rapidRate(),
            'plungeRate': self.plungeRate(),
            'cutRate': self.cutRate(),
        };
    }

    self.fromJson = function (json) {
        // Values outside "allowed" are ignored and the current value kept.
        function f(j, o, allowed) {
            if (typeof j !== "undefined" && (!allowed || allowed.indexOf(j) >= 0))
                o(j);
        }

        if (json) {
            f(json.units, self.units, ["inch", "mm"]);
            f(json.diameter, self.diameter);
            f(json.angle, self.angle);
            f(json.passDepth, self.passDepth);
            if (typeof json.overlap !== "undefined") // backwards compat
                self.stepover(1 - json.overlap);
            f(json.stepover, self.stepover);
            f(json.rapidRate, self.rapidRate);
            f(json.plungeRate, self.plungeRate);
            f(json.cutRate, self.cutRate);
        }
    }
}

function Operation(miscViewModel, options, svgViewModel, materialViewModel, operationsViewModel, toolModel, combinedGeometryGroup, toolPathsGroup, rawPaths, toolPathsChanged, loading) {
    var self = this;
    self.miscViewModel = miscViewModel;
    self.materialViewModel = materialViewModel;
    self.rawPaths = rawPaths;
    self.showDetail = ko.observable(false);
    self.name = ko.observable("");
    self.units = ko.observable(materialViewModel.matUnits());
    self.unitConverter = new UnitConverter(self.units);
    self.enabled = ko.observable(true);
    self.ramp = ko.observable(false);
    self.combineOp = ko.observable("Union");
    self.camOp = ko.observable("Pocket");
    self.isLaser = ko.computed(function () { return jscut.priv.cam.isLaserOperation(self.camOp()); });
    self.isLaserCut = ko.computed(function () { return self.isLaser() && self.camOp() != "Laser Engrave"; });
    self.direction = ko.observable("Conventional");
    self.cutDepth = ko.observable(0);
    self.laserRate = ko.observable(0);
    self.laserPower = ko.observable(10);
    self.laserPasses = ko.observable(1);
    self.laserSpacing = ko.observable(0);
    self.margin = ko.observable("0.0");
    self.width = ko.observable("0.0");
    self.combinedGeometry = [];
    self.engraveLines = [];
    self.combinedGeometrySvg = null;
    self.engraveLinesSvg = null;
    self.toolPaths = ko.observable([]);
    self.toolPathSvg = null;

    self.unitConverter.add(self.cutDepth);
    self.unitConverter.add(self.laserRate);
    self.unitConverter.add(self.laserSpacing);
    self.laserSpacing.fromInch(.1 / 25.4);
    self.laserRate.fromInch(toolModel.cutRate.toInch());
    self.unitConverter.add(self.margin);
    self.unitConverter.add(self.width);

    self.cutDepth.fromInch(toolModel.passDepth.toInch());

    self.toggleDetail = function () {
        self.showDetail(!self.showDetail());
    }

    self.removeCombinedGeometrySvg = function() {
        if (self.engraveLinesSvg) {
            self.engraveLinesSvg.remove();
            self.engraveLinesSvg = null;
        }
        if (self.combinedGeometrySvg) {
            self.combinedGeometrySvg.remove();
            self.combinedGeometrySvg = null;
        }
    }

    self.removeToolPaths = function() {
        if (self.toolPathSvg) {
            self.toolPathSvg.remove();
            self.toolPathSvg = null;
            self.toolPaths([]);
        }
    }

    self.direction.subscribe(self.removeToolPaths);

    self.enabled.subscribe(function (newValue) {
        var v;
        if (newValue)
            v = "visible";
        else
            v = "hidden";
        if (self.combinedGeometrySvg)
            self.combinedGeometrySvg.attr("visibility", v);
        if (self.engraveLinesSvg)
            self.engraveLinesSvg.attr("visibility", v);
        if (self.toolPathSvg)
            self.toolPathSvg.attr("visibility", v);
    });

    // Apply the operation margin: inward for pockets and inside profiles,
    // outward otherwise. Engrave, hole, and laser operations follow the geometry.
    function applyMargin(geometry) {
        var camOp = self.camOp();
        if (camOp == "Engrave" || camOp == "Hole" || self.isLaser())
            return geometry;
        var offset = self.margin.toInch() * jscut.priv.path.inchToClipperScale;
        if (camOp == "Pocket" || camOp == "V Pocket" || camOp == "Inside")
            offset = -offset;
        return offset != 0 ? jscut.priv.path.offset(geometry, offset) : geometry;
    }

    // Profile width in Clipper units, never narrower than the tool.
    function profileWidth(toolCamArgs) {
        return Math.max(self.width.toInch() * jscut.priv.path.inchToClipperScale, toolCamArgs.diameterClipper);
    }

    self.recombine = function () {
        if (loading)
            return;

        var startTime = Date.now();
        if (options.profile)
            console.log("recombine...");

        self.removeCombinedGeometrySvg();
        self.removeToolPaths();

        var all = [];
        var lines = [];
        for (var i = 0; i < self.rawPaths.length; ++i) {
            // Cutting follows the selected strokes, not their filled area.
            // Polygon simplification discards open two-point lines and can
            // remove internal strokes when shapes are unioned. Laser Engrave
            // fills areas but follows stroke-only shapes (single-line text)
            // as drawn: closing them would engrave invented polygons.
            var asLines = self.isLaserCut() || (self.camOp() == "Laser Engrave" && self.rawPaths[i].strokeOnly);
            var geometry = jscut.priv.path.getClipperPathsFromRawPath(self.rawPaths[i], svgViewModel.scalePath, svgViewModel.pxPerInch(), asLines, function (msg) {
                showAlert(msg, "alert-warning");
            });
            if (geometry != null)
                (asLines && !self.isLaserCut() ? lines : all).push(geometry);
        }
        self.engraveLines = [].concat.apply([], lines);

        if (self.isLaserCut())
            self.combinedGeometry = [].concat.apply([], all);
        else if (all.length == 0)
            self.combinedGeometry = [];
        else {
            self.combinedGeometry = all[0];
            var clipType = ClipperLib.ClipType.ctUnion;
            if (self.combineOp() == "Intersect")
                clipType = ClipperLib.ClipType.ctIntersection;
            else if (self.combineOp() == "Diff")
                clipType = ClipperLib.ClipType.ctDifference;
            else if (self.combineOp() == "Xor")
                clipType = ClipperLib.ClipType.ctXor;
            for (var i = 1; i < all.length; ++i)
                self.combinedGeometry = jscut.priv.path.clip(self.combinedGeometry, all[i], clipType);
        }

        var previewGeometry = self.combinedGeometry;

        if (previewGeometry.length != 0) {
            previewGeometry = applyMargin(previewGeometry);

            if (self.camOp() == "Inside" || self.camOp() == "Outside") {
                var toolCamArgs = toolModel.getCamArgs();
                if (toolCamArgs != null) {
                    var width = profileWidth(toolCamArgs);
                    if (self.camOp() == "Inside")
                        previewGeometry = jscut.priv.path.diff(previewGeometry, jscut.priv.path.offset(previewGeometry, -width));
                    else
                        previewGeometry = jscut.priv.path.diff(jscut.priv.path.offset(previewGeometry, width), previewGeometry);
                }
            }
            else if (self.camOp() == "Hole") {
                var toolCamArgs = toolModel.getCamArgs();
                if (toolCamArgs != null)
                    previewGeometry = jscut.priv.cam.holePreview(previewGeometry, toolCamArgs.diameterClipper);
            }
        }

        if (previewGeometry.length != 0) {
            var path = jscut.priv.path.getSnapPathFromClipperPaths(previewGeometry, svgViewModel.pxPerInch());
            if (path != null)
                self.combinedGeometrySvg = combinedGeometryGroup.path(path).attr("class", self.isLaserCut() ? "laserCutGeometry" : "combinedGeometry");
        }
        if (self.engraveLines.length != 0) {
            var linePath = jscut.priv.path.getSnapPathFromClipperPaths(self.engraveLines, svgViewModel.pxPerInch());
            self.engraveLinesSvg = combinedGeometryGroup.path(linePath).attr("class", "laserCutGeometry");
        }

        if (options.profile)
            console.log("recombine: " + (Date.now() - startTime));

        self.enabled(true);
    }

    self.combineOp.subscribe(self.recombine);
    self.camOp.subscribe(self.recombine);
    self.margin.subscribe(self.recombine);
    self.width.subscribe(self.recombine);
    self.recombine();

    var generatingToolpath = false;
    self.generateToolPath = function () {
        var toolCamArgs = self.isLaser() ? {} : toolModel.getCamArgs();
        if (toolCamArgs == null)
            return;

        var startTime = Date.now();
        if (options.profile)
            console.log("generateToolPath...");

        generatingToolpath = true;
        self.removeToolPaths();

        var geometry = applyMargin(self.combinedGeometry);

        if (self.camOp() == "Pocket")
            self.toolPaths(jscut.priv.cam.pocket(geometry, toolCamArgs.diameterClipper, 1 - toolCamArgs.stepover, self.direction() == "Climb"));
        else if (self.camOp() == "V Pocket")
            self.toolPaths(jscut.priv.cam.vPocket(geometry, toolModel.angle(), toolCamArgs.passDepthClipper, self.cutDepth.toInch() * jscut.priv.path.inchToClipperScale, toolCamArgs.stepover, self.direction() == "Climb"));
        else if (self.camOp() == "Inside" || self.camOp() == "Outside") {
            self.toolPaths(jscut.priv.cam.outline(geometry, toolCamArgs.diameterClipper, self.camOp() == "Inside", profileWidth(toolCamArgs), 1 - toolCamArgs.stepover, self.direction() == "Climb"));
        }
        else if (self.camOp() == "Laser Engrave") {
            try {
                self.toolPaths(jscut.priv.cam.laserEngrave(geometry, self.laserSpacing.toInch() * jscut.priv.path.inchToClipperScale).concat(jscut.priv.cam.laser(self.engraveLines, false)));
            }
            catch (e) {
                generatingToolpath = false;
                toolPathsChanged();
                showAlert(e.message, "alert-danger");
                return;
            }
        }
        else if (self.isLaser())
            self.toolPaths(jscut.priv.cam.laser(geometry, false));
        else if (self.camOp() == "Engrave")
            self.toolPaths(jscut.priv.cam.engrave(geometry, self.direction() == "Climb"));
        else if (self.camOp() == "Hole")
            self.toolPaths(jscut.priv.cam.hole(geometry));

        var toolPathClipper = jscut.priv.cam.getClipperPathsFromCamPaths(self.toolPaths());
        if (self.camOp() == "Hole") {
            var crossRadius = Math.max(1, Math.round(toolCamArgs.diameterClipper * 0.4));
            var crossPaths = [];
            for (var i = 0; i < toolPathClipper.length; ++i) {
                var center = toolPathClipper[i][0];
                if (!center)
                    continue;
                crossPaths.push([{ X: center.X - crossRadius, Y: center.Y }, { X: center.X + crossRadius, Y: center.Y }]);
                crossPaths.push([{ X: center.X, Y: center.Y - crossRadius }, { X: center.X, Y: center.Y + crossRadius }]);
            }
            toolPathClipper = crossPaths;
        }
        var path = jscut.priv.path.getSnapPathFromClipperPaths(toolPathClipper, svgViewModel.pxPerInch());
        if (path != null && path.length > 0)
            self.toolPathSvg = toolPathsGroup.path(path).attr("class", "toolPath");

        if (options.profile)
            console.log("generateToolPath: " + (Date.now() - startTime));

        self.enabled(true);
        generatingToolpath = false;
        toolPathsChanged();
    }

    self.toolPaths.subscribe(function () {
        if (!generatingToolpath)
            toolPathsChanged();
    });

    self.enabled.subscribe(function () {
        if (!generatingToolpath)
            toolPathsChanged();
    });

    self.name.subscribe(function () {
        if (!generatingToolpath)
            toolPathsChanged();
    });

    self.laserRate.subscribe(toolPathsChanged);
    self.laserPower.subscribe(toolPathsChanged);
    self.laserPasses.subscribe(toolPathsChanged);
    self.laserSpacing.subscribe(self.removeToolPaths);

    self.toJson = function () {
        var result = {
            'rawPaths': self.rawPaths,
            'name': self.name(),
            'units': self.units(),
            'enabled': self.enabled(),
            'combineOp': self.combineOp(),
            'camOp': self.camOp(),
            'laserRate': self.laserRate(),
            'laserPower': self.laserPower(),
            'laserPasses': self.laserPasses(),
            'laserSpacing': self.laserSpacing(),
        };
        if (self.camOp() != 'V Pocket') {
            result.cutDepth = self.cutDepth();
            if (self.camOp() != 'Hole') {
                result.direction = self.direction();
                result.ramp = self.ramp();
            }
        }
        if (self.camOp() != 'Engrave' && self.camOp() != 'Hole')
            result.margin = self.margin();
        if (self.camOp() == 'Inside' || self.camOp() == 'Outside')
            result.width = self.width();
        return result;
    }

    self.fromJson = function (json) {
        // Values outside "allowed" are ignored and the current value kept.
        function f(j, o, allowed) {
            if (typeof j !== "undefined" && (!allowed || allowed.indexOf(j) >= 0))
                o(j);
        }

        if (json) {
            loading = true;
            self.rawPaths = json.rawPaths;
            f(json.name, self.name);
            self.units(materialViewModel.matUnits()); // backwards compat: operation used to use materialViewModel's units !!!!! future hazard when switching to jscut.model.cleanOperation
            f(json.units, self.units, ["inch", "mm"]);
            f(json.ramp, self.ramp);
            f(json.combineOp, self.combineOp, ["Union", "Intersect", "Diff", "Xor"]);
            var camOp = json.camOp == "Laser" ? "Laser Cut" : json.camOp == "Outline" ? "Outside" : json.camOp;
            f(camOp, self.camOp, ["Pocket", "Inside", "Outside", "Engrave", "Hole", "Laser Cut", "Laser Engrave", "V Pocket"]);
            f(json.direction, self.direction, ["Conventional", "Climb"]);
            f(json.cutDepth, self.cutDepth);
            f(json.laserRate, self.laserRate);
            f(json.laserPower, self.laserPower);
            f(json.laserPasses, self.laserPasses);
            f(json.laserSpacing, self.laserSpacing);
            f(json.margin, self.margin);
            f(json.width, self.width);

            // backwards compat: each rawPaths[i] used to be an array instead of an object
            for (var i = 0; i < self.rawPaths.length; ++i)
                if (self.rawPaths[i] instanceof Array)
                    self.rawPaths[i] = {
                        'path': self.rawPaths[i],
                        'nonzero': false,
                    };

            loading = false;
            self.recombine();

            f(json.enabled, self.enabled);
        }
    }
}

function OperationsViewModel(miscViewModel, options, svgViewModel, materialViewModel, selectionViewModel, toolModel, combinedGeometryGroup, toolPathsGroup, toolPathsChanged) {
    var self = this;
    self.svgViewModel = svgViewModel;
    self.operations = ko.observableArray();
    self.needsToolSettings = ko.computed(function () {
        var ops = self.operations();
        for (var i = 0; i < ops.length; ++i)
            if (ops[i].enabled() && !jscut.priv.cam.isLaserOperation(ops[i].camOp()))
                return true;
        return false;
    });
    self.minX = ko.observable(0);
    self.minY = ko.observable(0);
    self.maxX = ko.observable(0);
    self.maxY = ko.observable(0);

    svgViewModel.pxPerInch.subscribe(function () {
        var ops = self.operations();
        for (var i = 0; i < ops.length; ++i)
            ops[i].recombine();
    });

    toolModel.stepover.subscribe(function () {
        var ops = self.operations();
        for (var i = 0; i < ops.length; ++i)
            ops[i].removeToolPaths();
    });

    toolModel.diameter.subscribe(function () {
        var ops = self.operations();
        for (var i = 0; i < ops.length; ++i)
            ops[i].recombine();
    });

    function findMinMax() {
        var minX = 0, maxX = 0, minY = 0, maxY = 0;
        var foundFirst = false;
        var ops = self.operations();
        for (var i = 0; i < ops.length; ++i) {
            if (ops[i].enabled() && ops[i].toolPaths() != null) {
                var toolPaths = ops[i].toolPaths();
                for (var j = 0; j < toolPaths.length; ++j) {
                    var toolPath = toolPaths[j].path;
                    for (var k = 0; k < toolPath.length; ++k) {
                        var point = toolPath[k];
                        if (!foundFirst) {
                            minX = point.X;
                            maxX = point.X;
                            minY = point.Y;
                            maxY = point.Y;
                            foundFirst = true;
                        }
                        else {
                            minX = Math.min(minX, point.X);
                            minY = Math.min(minY, point.Y);
                            maxX = Math.max(maxX, point.X);
                            maxY = Math.max(maxY, point.Y);
                        }
                    }
                }
            }
        }
        self.minX(minX);
        self.maxX(maxX);
        self.minY(minY);
        self.maxY(maxY);
    }

    self.tutorialGenerateToolpath = function () {
        if (self.operations().length > 0)
            tutorial(4, 'Click "Generate".');
    }

    self.addOperation = function () {
        var rawPaths = selectionViewModel.getRawPaths(function (path) { return svgViewModel.scalePath(path, true); });
        selectionViewModel.clearSelection();
        var op = new Operation(miscViewModel, options, svgViewModel, materialViewModel, self, toolModel, combinedGeometryGroup, toolPathsGroup, rawPaths, toolPathsChanged, false);
        self.operations.push(op);
        op.enabled.subscribe(findMinMax);
        op.toolPaths.subscribe(findMinMax);
        self.tutorialGenerateToolpath();
    }

    self.removeOperation = function (operation) {
        operation.removeCombinedGeometrySvg();
        operation.removeToolPaths();
        var i = self.operations.indexOf(operation);
        self.operations.remove(operation);
    }

    // Clicks on operation overlays must not select the artwork underneath.
    var overlayClasses = ["combinedGeometry", "laserCutGeometry", "toolPath"];
    self.clickOnSvg = function (elem) {
        return overlayClasses.indexOf(elem.attr("class")) >= 0;
    }

    self.toJson = function () {
        var ops = self.operations();
        var jsonOps = [];
        for (var i = 0; i < ops.length; ++i)
            jsonOps.push(ops[i].toJson());
        return {
            'operations': jsonOps,
        };
    }

    self.fromJson = function (json) {
        if (json && (typeof json.operations !== "undefined")) {
            var oldOps = self.operations();
            for (var i = 0; i < oldOps.length; ++i) {
                oldOps[i].removeCombinedGeometrySvg();
                oldOps[i].removeToolPaths();
            }

            self.operations.removeAll();

            for (var i = 0; i < json.operations.length; ++i) {
                var op = new Operation(miscViewModel, options, svgViewModel, materialViewModel, self, toolModel, combinedGeometryGroup, toolPathsGroup, [], toolPathsChanged, true);
                self.operations.push(op);
                op.fromJson(json.operations[i]);
                op.enabled.subscribe(findMinMax);
                op.toolPaths.subscribe(findMinMax);
            }

            findMinMax();
        }
    }
}
