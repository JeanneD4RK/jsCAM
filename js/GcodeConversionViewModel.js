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

function GcodeConversionViewModel(options, miscViewModel, materialViewModel, toolModel, operationsViewModel, tabsViewModel) {
    "use strict";
    var self = this;
    var allowGen = true;
    self.miscViewModel = miscViewModel;
    self.units = ko.observable("mm");
    self.unitConverter = new UnitConverter(self.units);
    self.gcode = ko.observable("");
    self.gcodeFilename = ko.observable("gcode.gcode");
    self.offsetX = ko.observable(0);
    self.offsetY = ko.observable(0);
    self.returnTo00 = ko.observable(false);
    self.laserMaxS = ko.observable(1000);
    self.hasLaserOperations = ko.computed(function () {
        return operationsViewModel.operations().some(function (op) { return jscut.priv.cam.isLaserOperation(op.camOp()); });
    });

    self.unitConverter.add(self.offsetX);
    self.unitConverter.add(self.offsetY);

    self.minX = ko.computed(function () {
        return (self.unitConverter.fromInch(operationsViewModel.minX() / jscut.priv.path.inchToClipperScale) + Number(self.offsetX())).toFixed(4);
    });
    self.maxX = ko.computed(function () {
        return (self.unitConverter.fromInch(operationsViewModel.maxX() / jscut.priv.path.inchToClipperScale) + Number(self.offsetX())).toFixed(4);
    });
    self.minY = ko.computed(function () {
        return (-self.unitConverter.fromInch(operationsViewModel.maxY() / jscut.priv.path.inchToClipperScale) + Number(self.offsetY())).toFixed(4);
    });
    self.maxY = ko.computed(function () {
        return (-self.unitConverter.fromInch(operationsViewModel.minY() / jscut.priv.path.inchToClipperScale) + Number(self.offsetY())).toFixed(4);
    });

    self.zeroLowerLeft = function () {
        allowGen = false;
        self.offsetX(-self.unitConverter.fromInch(operationsViewModel.minX() / jscut.priv.path.inchToClipperScale));
        self.offsetY(-self.unitConverter.fromInch(-operationsViewModel.maxY() / jscut.priv.path.inchToClipperScale));
        allowGen = true;
        self.generateGcode();
    }

    self.zeroCenter = function () {
        allowGen = false;
        self.offsetX(-self.unitConverter.fromInch((operationsViewModel.minX() + operationsViewModel.maxX()) / 2 / jscut.priv.path.inchToClipperScale));
        self.offsetY(-self.unitConverter.fromInch(-(operationsViewModel.minY() + operationsViewModel.maxY()) / 2 / jscut.priv.path.inchToClipperScale));
        allowGen = true;
        self.generateGcode();
    }

    self.generateGcode = function () {
        if (!allowGen)
            return;

        self.gcode("");
        var startTime = Date.now();
        if (options.profile)
            console.log("generateGcode...");

        var ops = [];
        for (var i = 0; i < operationsViewModel.operations().length; ++i) {
            var op = operationsViewModel.operations()[i];
            if (op.enabled()) {
                if (op.toolPaths() != null && op.toolPaths().length > 0)
                    ops.push(op);
            }
        }
        if (ops.length == 0)
            return;

        var hasLaser = ops.some(function (op) { return jscut.priv.cam.isLaserOperation(op.camOp()); });
        var hasMill = ops.some(function (op) { return !jscut.priv.cam.isLaserOperation(op.camOp()); });
        if (hasLaser && hasMill) {
            showAlert("Export laser and milling operations as separate jobs. Disable the other operation type first.", "alert-danger");
            return;
        }
        // Inch values pass through as typed: coerce so only numbers reach the G-code.
        var safeZ = Number(self.unitConverter.fromInch(materialViewModel.matZSafeMove.toInch()));
        var rapidRate = Number(self.unitConverter.fromInch(toolModel.rapidRate.toInch()));
        var plungeRate = Number(self.unitConverter.fromInch(toolModel.plungeRate.toInch()));
        var cutRate = Number(self.unitConverter.fromInch(toolModel.cutRate.toInch()));
        var passDepth = Number(self.unitConverter.fromInch(toolModel.passDepth.toInch()));
        var topZ = Number(self.unitConverter.fromInch(materialViewModel.matTopZ.toInch()));
        var tabCutDepth = Number(self.unitConverter.fromInch(tabsViewModel.maxCutDepth.toInch()));
        var tabZ = topZ - tabCutDepth;
        var offsetX = Number(self.offsetX());
        var offsetY = Number(self.offsetY());

        if(hasMill && (!isFinite(passDepth) || passDepth <= 0)) {
            showAlert("Pass Depth is not greater than 0.", "alert-danger");
            return;
        }
        // Rates are written as String(rate): exponent notation (1e-7) is not valid G-code.
        function validRate(rate) { return isFinite(rate) && rate > 0 && String(rate).indexOf("e") < 0; }
        if (hasMill && (![rapidRate, plungeRate, cutRate].every(validRate) ||
                ![safeZ, topZ, tabZ, offsetX, offsetY].every(isFinite))) {
            showAlert("Tool rates must be positive numbers and positions must be finite.", "alert-danger");
            return;
        }
        if (self.returnTo00() && !validRate(rapidRate)) {
            showAlert("Rapid rate must be a positive number to return to 0,0.", "alert-danger");
            return;
        }

        var scale;
        if(self.units() == "inch")
            scale = 1 / jscut.priv.path.inchToClipperScale;
        else
            scale = 25.4 / jscut.priv.path.inchToClipperScale;

        var tabGeometry = [];
        for (var i = 0; hasMill && i < tabsViewModel.tabs().length; ++i) {
            var tab = tabsViewModel.tabs()[i];
            if (tab.enabled()) {
                var offset = toolModel.diameter.toInch() / 2 * jscut.priv.path.inchToClipperScale;
                var geometry = jscut.priv.path.offset(tab.combinedGeometry, offset);
                tabGeometry = jscut.priv.path.clip(tabGeometry, geometry, ClipperLib.ClipType.ctUnion);
            }
        }

        var gcode = hasLaser ? "M5 S0      ; Laser off before any motion\r\nG94         ; Feed per minute\r\n" : "";
        if (self.units() == "inch")
            gcode += "G20         ; Set units to inches\r\n";
        else
            gcode += "G21         ; Set units to mm\r\n";
        gcode += "G90         ; Absolute positioning\r\n";
        if (hasMill)
            gcode += "G1 Z" + safeZ + " F" + rapidRate + "      ; Move to clearance level\r\n"

        for (var opIndex = 0; opIndex < ops.length; ++opIndex) {
            var op = ops[opIndex];
            if (jscut.priv.cam.isLaserOperation(op.camOp())) {
                try {
                    gcode += "\r\n; Laser operation: " + opIndex +
                        "\r\n; Name: " + jscut.priv.cam.gcodeComment(op.name()) +
                        "\r\n; Type: " + jscut.priv.cam.gcodeComment(op.camOp()) +
                        "\r\n; Power (%): " + Number(op.laserPower()) + "\r\n";
                    gcode += jscut.priv.cam.getLaserGcode({
                        paths: op.toolPaths(),
                        scale: scale,
                        offsetX: offsetX,
                        offsetY: offsetY,
                        decimal: 4,
                        cutFeed: self.unitConverter.fromInch(op.laserRate.toInch()),
                        laserPower: op.laserPower(),
                        laserPasses: op.laserPasses(),
                        laserMaxS: self.laserMaxS(),
                    });
                }
                catch (e) {
                    showAlert(e.message, "alert-danger");
                    return;
                }
                continue;
            }
            var cutDepth = Number(self.unitConverter.fromInch(op.cutDepth.toInch()));
            if(!isFinite(cutDepth) || cutDepth <= 0) {
                showAlert("An operation has a cut depth which is not greater than 0.", "alert-danger");
                return;
            }

            var isHole = op.camOp() == "Hole";
            gcode +=
                "\r\n;" +
                "\r\n; Operation:    " + opIndex +
                "\r\n; Name:         " + jscut.priv.cam.gcodeComment(op.name()) +
                "\r\n; Type:         " + jscut.priv.cam.gcodeComment(op.camOp()) +
                "\r\n; Paths:        " + op.toolPaths().length +
                (isHole ? "" : "\r\n; Direction:    " + jscut.priv.cam.gcodeComment(op.direction())) +
                "\r\n; Cut Depth:    " + cutDepth +
                "\r\n; Pass Depth:   " + passDepth +
                "\r\n; Plunge rate:  " + plungeRate +
                (isHole ? "" : "\r\n; Cut rate:     " + cutRate) +
                "\r\n;\r\n";

            gcode += jscut.priv.cam.getGcode({
                paths:          op.toolPaths(),
                ramp:           isHole ? false : op.ramp(),
                scale:          scale,
                useZ:           op.camOp() == "V Pocket",
                offsetX:        offsetX,
                offsetY:        offsetY,
                decimal:        4,
                topZ:           topZ,
                botZ:           topZ - cutDepth,
                safeZ:          safeZ,
                passDepth:      passDepth,
                plungeFeed:     plungeRate,
                retractFeed:    rapidRate,
                cutFeed:        cutRate,
                rapidFeed:      rapidRate,
                tabGeometry:    isHole ? [] : tabGeometry,
                tabZ:           tabZ,
            });
        }

        if (hasLaser)
            gcode += "M5 S0\r\n";

        if (self.returnTo00())
            gcode +=
                "\r\n; Return to 0,0\r\n" +
                "G0 X0 Y0 F" + rapidRate + "\r\n";

        gcode += "M2\r\n";
        self.gcode(gcode);

        if (options.profile)
            console.log("generateGcode: " + (Date.now() - startTime));

        if (renderPath) {
            renderPath.fillPathBuffer(
                jscut.parseGcode(options, gcode),
                self.unitConverter.fromInch(materialViewModel.matTopZ.toInch()),
                self.unitConverter.fromInch(toolModel.diameter.toInch()),
                toolModel.angle(),
                self.unitConverter.fromInch(1));
            renderPath.setStopAtTime(renderPath.totalTime);
        }

        tutorial(5, 'Done. Check the "Simulate G-code" tab, then save the G-code.');
    }

    self.laserMaxS.subscribe(self.generateGcode);
    self.units.subscribe(self.generateGcode);
    self.offsetX.subscribe(self.generateGcode);
    self.offsetY.subscribe(self.generateGcode);
    self.returnTo00.subscribe(self.generateGcode);
    toolModel.angle.subscribe(self.generateGcode);

    self.toJson = function () {
        return {
            'units': self.units(),
            'gcodeFilename': self.gcodeFilename(),
            'offsetX': self.offsetX(),
            'offsetY': self.offsetY(),
            'laserMaxS': self.laserMaxS(),
            'returnTo00': self.returnTo00(),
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
            f(json.gcodeFilename, self.gcodeFilename);
            f(json.offsetX, self.offsetX);
            f(json.offsetY, self.offsetY);
            f(json.laserMaxS, self.laserMaxS);
            f(json.returnTo00, self.returnTo00);
        }
    }
}
