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

var jscut = jscut || {};
jscut.priv = jscut.priv || {};
jscut.priv.cam = jscut.priv.cam || {};

(function () {
    "use strict";

    function dist(x1, y1, x2, y2) {
        return Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1));
    }

    // Does the line from p1 to p2 cross outside of bounds?
    function crosses(bounds, p1, p2) {
        if (bounds == null)
            return true;
        if (p1.X == p2.X && p1.Y == p2.Y)
            return false;
        var clipper = new ClipperLib.Clipper();
        clipper.AddPath([p1, p2], ClipperLib.PolyType.ptSubject, false);
        clipper.AddPaths(bounds, ClipperLib.PolyType.ptClip, true);
        var result = new ClipperLib.PolyTree();
        clipper.Execute(ClipperLib.ClipType.ctIntersection, result, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftEvenOdd);
        if (result.ChildCount() == 1) {
            var child = result.Childs()[0];
            var points = child.Contour();
            if (points.length == 2) {
                if (points[0].X == p1.X && points[1].X == p2.X && points[0].Y == p1.Y && points[1].Y == p2.Y)
                    return false;
                if (points[0].X == p2.X && points[1].X == p1.X && points[0].Y == p2.Y && points[1].Y == p1.Y)
                    return false;
            }
        }
        return true;
    }

    // CamPath has this format: {
    //      path:               Clipper path
    //      safeToClose:        Is it safe to close the path without retracting?
    // }

    // Try to merge paths. A merged path doesn't cross outside of bounds. Returns array of CamPath.
    function mergePaths(bounds, paths) {
        if (paths.length == 0)
            return null;

        var currentPath = paths[0];
        currentPath.push(currentPath[0]);
        var currentPoint = currentPath[currentPath.length - 1];
        paths[0] = [];

        var mergedPaths = [];
        var numLeft = paths.length - 1;
        while (numLeft > 0) {
            var closestPathIndex = null;
            var closestPointIndex = null;
            var closestPointDist = null;
            for (var pathIndex = 0; pathIndex < paths.length; ++pathIndex) {
                path = paths[pathIndex];
                for (var pointIndex = 0; pointIndex < path.length; ++pointIndex) {
                    var point = path[pointIndex];
                    var dist = (currentPoint.X - point.X) * (currentPoint.X - point.X) + (currentPoint.Y - point.Y) * (currentPoint.Y - point.Y);
                    if (closestPointDist == null || dist < closestPointDist) {
                        closestPathIndex = pathIndex;
                        closestPointIndex = pointIndex;
                        closestPointDist = dist;
                    }
                }
            }

            path = paths[closestPathIndex];
            paths[closestPathIndex] = [];
            numLeft -= 1;
            var needNew = crosses(bounds, currentPoint, path[closestPointIndex]);
            path = path.slice(closestPointIndex, path.length).concat(path.slice(0, closestPointIndex));
            path.push(path[0]);
            if (needNew) {
                mergedPaths.push(currentPath);
                currentPath = path;
                currentPoint = currentPath[currentPath.length - 1];
            }
            else {
                currentPath = currentPath.concat(path);
                currentPoint = currentPath[currentPath.length - 1];
            }
        }
        mergedPaths.push(currentPath);

        var camPaths = [];
        for (var i = 0; i < mergedPaths.length; ++i) {
            var path = mergedPaths[i];
            camPaths.push({
                path: path,
                safeToClose: !crosses(bounds, path[0], path[path.length - 1])
            });
        }

        return camPaths;
    }

    // Compute paths for pocket operation on Clipper geometry. Returns array
    // of CamPath. cutterDia is in Clipper units. overlap is in the range [0, 1).
    jscut.priv.cam.pocket = function (geometry, cutterDia, overlap, climb) {
        var current = jscut.priv.path.offset(geometry, -cutterDia / 2);
        var bounds = current.slice(0);
        var allPaths = [];
        while (current.length != 0) {
            if (climb)
                for (var i = 0; i < current.length; ++i)
                    current[i].reverse();
            allPaths = current.concat(allPaths);
            current = jscut.priv.path.offset(current, -cutterDia * (1 - overlap));
        }
        return mergePaths(bounds, allPaths);
    };

    // Compute paths for outline operation on Clipper geometry. Returns array
    // of CamPath. cutterDia and width are in Clipper units. overlap is in the 
    // range [0, 1).
    jscut.priv.cam.outline = function (geometry, cutterDia, isInside, width, overlap, climb) {
        var currentWidth = cutterDia;
        var allPaths = [];
        var eachWidth = cutterDia * (1 - overlap);

        var current;
        var bounds;
        var eachOffset;
        var needReverse;

        if (isInside) {
            current = jscut.priv.path.offset(geometry, -cutterDia / 2);
            bounds = jscut.priv.path.diff(current, jscut.priv.path.offset(geometry, -(width - cutterDia / 2)));
            eachOffset = -eachWidth;
            needReverse = climb;
        } else {
            current = jscut.priv.path.offset(geometry, cutterDia / 2);
            bounds = jscut.priv.path.diff(jscut.priv.path.offset(geometry, width - cutterDia / 2), current);
            eachOffset = eachWidth;
            needReverse = !climb;
        }

        while (currentWidth <= width) {
            if (needReverse)
                for (var i = 0; i < current.length; ++i)
                    current[i].reverse();
            allPaths = current.concat(allPaths);
            var nextWidth = currentWidth + eachWidth;
            if (nextWidth > width && width - currentWidth > 0) {
                current = jscut.priv.path.offset(current, width - currentWidth);
                if (needReverse)
                    for (var i = 0; i < current.length; ++i)
                        current[i].reverse();
                allPaths = current.concat(allPaths);
                break;
            }
            currentWidth = nextWidth;
            current = jscut.priv.path.offset(current, eachOffset);
        }
        return mergePaths(bounds, allPaths);
    };

    // Compute paths for engrave operation on Clipper geometry. Returns array
    // of CamPath.
    jscut.priv.cam.engrave = function (geometry, climb) {
        var allPaths = [];
        for (var i = 0; i < geometry.length; ++i) {
            var path = geometry[i].slice(0);
            if (!climb)
                path.reverse();
            path.push(path[0]);
            allPaths.push(path);
        }
        var result = mergePaths(null, allPaths);
        for (var i = 0; i < result.length; ++i)
            result[i].safeToClose = true;
        return result;
    };

    // Compute straight drill paths at the bounding-box center of each island in
    // Clipper geometry, ordered by nearest neighbor. Returns array of CamPath.
    jscut.priv.cam.hole = function (geometry) {
        var islands = jscut.priv.path.islands(geometry);
        var centers = [];
        for (var i = 0; i < islands.length; ++i) {
            var outer = islands[i][0];
            if (!outer || outer.length == 0)
                continue;
            var minX = outer[0].X;
            var maxX = outer[0].X;
            var minY = outer[0].Y;
            var maxY = outer[0].Y;
            for (var j = 1; j < outer.length; ++j) {
                if (outer[j].X < minX) minX = outer[j].X;
                if (outer[j].X > maxX) maxX = outer[j].X;
                if (outer[j].Y < minY) minY = outer[j].Y;
                if (outer[j].Y > maxY) maxY = outer[j].Y;
            }
            centers.push({
                X: Math.round((minX + maxX) / 2),
                Y: Math.round((minY + maxY) / 2)
            });
        }
        if (centers.length == 0)
            return [];

        var startIndex = 0;
        for (var i = 1; i < centers.length; ++i) {
            if (centers[i].X < centers[startIndex].X ||
                (centers[i].X == centers[startIndex].X && centers[i].Y < centers[startIndex].Y))
                startIndex = i;
        }
        var remaining = centers.slice(0);
        var ordered = [remaining.splice(startIndex, 1)[0]];
        while (remaining.length > 0) {
            var current = ordered[ordered.length - 1];
            var bestIndex = 0;
            var bestDist = Infinity;
            for (var i = 0; i < remaining.length; ++i) {
                var dx = current.X - remaining[i].X;
                var dy = current.Y - remaining[i].Y;
                var d = dx * dx + dy * dy;
                if (d < bestDist) {
                    bestDist = d;
                    bestIndex = i;
                }
            }
            ordered.push(remaining.splice(bestIndex, 1)[0]);
        }

        var result = [];
        for (var i = 0; i < ordered.length; ++i)
            result.push({ path: [ordered[i]], safeToClose: false });
        return result;
    };

    // Compute circular preview polygons of diameter cutterDia centered at each
    // drill point. cutterDia is in Clipper units.
    jscut.priv.cam.holePreview = function (geometry, cutterDia) {
        var radius = cutterDia / 2;
        if (!isFinite(radius) || radius <= 0)
            return [];
        var holes = jscut.priv.cam.hole(geometry);
        var segments = 32;
        var result = [];
        for (var i = 0; i < holes.length; ++i) {
            var center = holes[i].path[0];
            var circle = [];
            for (var s = 0; s < segments; ++s) {
                var angle = 2 * Math.PI * s / segments;
                circle.push({
                    X: Math.round(center.X + radius * Math.cos(angle)),
                    Y: Math.round(center.Y + radius * Math.sin(angle))
                });
            }
            result.push(circle);
        }
        return result;
    };

    jscut.priv.cam.MAX_LASER_PASSES = 1000;
    jscut.priv.cam.MAX_LASER_MOVES = 2000000;

    // One-line printable ASCII for ';' G-code comments.
    jscut.priv.cam.gcodeComment = function (text) {
        return String(text).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, " ").replace(/\s+/g, " ").trim().slice(0, 64);
    };

    // Shortest decimal form with at most 4 places, for G-code words and SVG.
    jscut.priv.cam.formatNumber = function (value) {
        var text = Number(value).toFixed(4).replace(/\.?0+$/, "");
        return text == "-0" ? "0" : text;
    };
    jscut.priv.cam.isPositive = function (value) {
        return String(value).trim() !== "" && isFinite(Number(value)) && Number(value) > 0;
    };
    jscut.priv.cam.isPercent = function (value) {
        return String(value).trim() !== "" && isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100;
    };
    jscut.priv.cam.isValidPasses = function (value) {
        value = Number(value);
        return isFinite(value) && Math.floor(value) == value && value >= 1 && value <= jscut.priv.cam.MAX_LASER_PASSES;
    };

    jscut.priv.cam.isLaserOperation = function (type) {
        return type == "Laser" || type == "Laser Cut" || type == "Laser Engrave";
    };

    // Fill an area with successive inward contours, like pocketing, without
    // joining contours with powered moves. Spacing is in Clipper coordinates.
    // Each island is filled completely before the next one (depth first), so
    // the head does not travel back and forth between islands on every ring.
    jscut.priv.cam.laserEngrave = function (geometry, spacing) {
        spacing = Number(spacing);
        if (!isFinite(spacing) || spacing < 1)
            throw new Error("Laser line spacing must be positive and at least 0.000254 mm.");
        var tooDense = "Laser engraving is too dense. Increase line spacing.";
        var result = [];
        var pointCount = 0;
        var rounds = 0;
        var stack = jscut.priv.path.islands(geometry).reverse();
        while (stack.length > 0) {
            if (++rounds > 100000)
                throw new Error(tooDense);
            var island = stack.pop();
            var contours = jscut.priv.cam.laser(island);
            for (var i = 0; i < contours.length; ++i) {
                pointCount += contours[i].path.length;
                if (pointCount > 1000000)
                    throw new Error(tooDense);
                result.push(contours[i]);
            }
            var inner = jscut.priv.path.offset(island, -spacing);
            if (inner.length > 0)
                stack = stack.concat(jscut.priv.path.islands(inner).reverse());
        }
        return result;
    };

    // Polygon callers close contours by default. Raw SVG cutting paths retain
    // their own endpoints, including explicit closure, when closePaths is false.
    jscut.priv.cam.laser = function (geometry, closePaths) {
        var result = [];
        for (var i = 0; i < geometry.length; ++i) {
            var path = geometry[i].slice(0);
            if (path.length < 2)
                continue;
            var first = path[0];
            var last = path[path.length - 1];
            if (closePaths !== false && (first.X != last.X || first.Y != last.Y))
                path.push(first);
            result.push({ path: path, safeToClose: false });
        }
        return result;
    };

    jscut.priv.cam.vPocket = function (geometry, cutterAngle, passDepth, maxDepth) {
        "use strict";

        if (cutterAngle <= 0 || cutterAngle >= 180)
            return [];

        var memoryBlocks = [];

        var cGeometry = jscut.priv.path.convertPathsToCpp(memoryBlocks, geometry);

        var resultPathsRef = Module._malloc(4);
        var resultNumPathsRef = Module._malloc(4);
        var resultPathSizesRef = Module._malloc(4);
        memoryBlocks.push(resultPathsRef);
        memoryBlocks.push(resultNumPathsRef);
        memoryBlocks.push(resultPathSizesRef);

        //extern "C" void vPocket(
        //    int debugArg0, int debugArg1,
        //    double** paths, int numPaths, int* pathSizes,
        //    double cutterAngle, double passDepth, double maxDepth,
        //    double**& resultPaths, int& resultNumPaths, int*& resultPathSizes)
        Module.ccall(
            'vPocket',
            'void', ['number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number'],
            [0, 0, cGeometry[0], cGeometry[1], cGeometry[2], cutterAngle, passDepth, maxDepth, resultPathsRef, resultNumPathsRef, resultPathSizesRef]);

        var result = jscut.priv.path.convertPathsFromCppToCamPath(memoryBlocks, resultPathsRef, resultNumPathsRef, resultPathSizesRef);

        for (var i = 0; i < memoryBlocks.length; ++i)
            Module._free(memoryBlocks[i]);

        return result;
    };

    // Convert array of CamPath to array of Clipper path
    jscut.priv.cam.getClipperPathsFromCamPaths = function (paths) {
        var result = [];
        if (paths != null)
            for (var i = 0; i < paths.length; ++i)
                result.push(paths[i].path);
        return result;
    }

    // Split in original travel order, alternating cutting and tab spans.
    // The first span is always outside tabs (possibly empty).
    // Tabs must not depend on the optional C++ module used by V Pocket.
    jscut.priv.cam.separateTabs = function (cutterPath, tabGeometry) {
        if (tabGeometry.length == 0 || cutterPath.length < 2)
            return [cutterPath];

        var epsilon = 1e-9;
        var result = [[]];
        var overTab = false;

        function cross(x1, y1, x2, y2) {
            return x1 * y2 - y1 * x2;
        }

        function inside(point) {
            var winding = 0;
            for (var i = 0; i < tabGeometry.length; ++i) {
                var contains = ClipperLib.Clipper.PointInPolygon(point, tabGeometry[i]);
                // Keeping boundary moves at tab height avoids shaving a tab edge.
                if (contains == -1)
                    return true;
                if (contains == 1)
                    winding += ClipperLib.Clipper.Orientation(tabGeometry[i]) ? 1 : -1;
            }
            return winding != 0;
        }

        for (var i = 1; i < cutterPath.length; ++i) {
            var a = cutterPath[i - 1];
            var b = cutterPath[i];
            var dx = b.X - a.X;
            var dy = b.Y - a.Y;
            var lengthSquared = dx * dx + dy * dy;
            if (lengthSquared == 0)
                continue;
            var cuts = [0, 1];
            for (var j = 0; j < tabGeometry.length; ++j) {
                var polygon = tabGeometry[j];
                for (var k = 0; k < polygon.length; ++k) {
                    var c = polygon[k];
                    var d = polygon[(k + 1) % polygon.length];
                    var ex = d.X - c.X;
                    var ey = d.Y - c.Y;
                    var denominator = cross(dx, dy, ex, ey);
                    var cx = c.X - a.X;
                    var cy = c.Y - a.Y;
                    if (Math.abs(denominator) > epsilon) {
                        var t = cross(cx, cy, ex, ey) / denominator;
                        var u = cross(cx, cy, dx, dy) / denominator;
                        if (t >= -epsilon && t <= 1 + epsilon && u >= -epsilon && u <= 1 + epsilon)
                            cuts.push(Math.max(0, Math.min(1, t)));
                    }
                    else if (Math.abs(cross(cx, cy, dx, dy)) <= epsilon) {
                        // Include both ends of an edge collinear with the cutter.
                        cuts.push(Math.max(0, Math.min(1, (cx * dx + cy * dy) / lengthSquared)));
                        cuts.push(Math.max(0, Math.min(1, ((d.X - a.X) * dx + (d.Y - a.Y) * dy) / lengthSquared)));
                    }
                }
            }
            cuts.sort(function (a, b) { return a - b; });
            for (var j = 1; j < cuts.length; ++j) {
                var t0 = cuts[j - 1];
                var t1 = cuts[j];
                if (t1 - t0 <= epsilon)
                    continue;
                var middle = (t0 + t1) / 2;
                var nextOverTab = inside({ X: a.X + middle * dx, Y: a.Y + middle * dy });
                var first = { X: a.X + t0 * dx, Y: a.Y + t0 * dy };
                var last = { X: a.X + t1 * dx, Y: a.Y + t1 * dy };
                if (nextOverTab != overTab) {
                    result.push([]);
                    overTab = nextOverTab;
                }
                var span = result[result.length - 1];
                if (span.length == 0)
                    span.push(first);
                span.push(last);
            }
        }
        return result;
    };

    // GRBL 1.1 laser mode ($32=1). Power is applied only on XY cutting moves.
    // Each path is independent: never burn a connector between contours.
    jscut.priv.cam.getLaserGcode = function (args) {
        var feed = Number(args.cutFeed);
        var power = Number(args.laserPower);
        var maxS = Number(args.laserMaxS);
        var passes = typeof args.laserPasses == "undefined" ? 1 : Number(args.laserPasses);
        if (!jscut.priv.cam.isValidPasses(passes))
            throw new Error("Laser passes must be a whole number from 1 to " + jscut.priv.cam.MAX_LASER_PASSES + ".");
        if (!isFinite(feed) || feed <= 0 || !isFinite(power) || power < 0 || power > 100 || !isFinite(maxS) || maxS <= 0)
            throw new Error("Laser speed must be positive, power must be 0 to 100%, and maximum S must be positive.");
        if (!isFinite(args.scale) || !isFinite(args.offsetX) || !isFinite(args.offsetY))
            throw new Error("Laser coordinates must be finite.");

        var gcode = "";
        var moves = 0;
        // F and S are modal: state them on the first cut of each contour only,
        // since every contour is armed again with M4 S0.
        var cutWords = " F" + jscut.priv.cam.formatNumber(feed) + " S" + jscut.priv.cam.formatNumber(power * maxS / 100);
        for (var i = 0; i < args.paths.length; ++i) {
            var path = args.paths[i].path;
            var points = [];
            for (var j = 0; j < path.length; ++j) {
                var x = path[j].X * args.scale + args.offsetX;
                var y = -path[j].Y * args.scale + args.offsetY;
                if (!isFinite(x) || !isFinite(y))
                    throw new Error("Laser coordinates must be finite.");
                var point = " X" + x.toFixed(args.decimal) + " Y" + y.toFixed(args.decimal);
                if (points.length == 0 || point != points[points.length - 1])
                    points.push(point);
            }
            if (points.length < 2)
                continue;
            moves += points.length - 1;
            if (moves * passes > jscut.priv.cam.MAX_LASER_MOVES)
                throw new Error("Laser G-code would exceed 2,000,000 moves. Reduce passes or increase line spacing.");
            gcode += "G0" + points[0] + "\r\nM4 S0\r\n";
            for (var j = 1; j < points.length; ++j)
                gcode += "G1" + points[j] + (j == 1 ? cutWords : "") + "\r\n";
            gcode += "M5 S0\r\n";
        }
        var result = "M5 S0\r\n";
        for (var pass = 1; pass <= passes; ++pass)
            result += "; Laser pass " + pass + " of " + passes + "\r\n" + gcode;
        return result;
    };

    // Convert paths to gcode. getGcode() assumes that the current Z position is at safeZ.
    // getGcode()'s gcode returns Z to this position at the end.
    // namedArgs must have:
    //      paths:          Array of CamPath
    //      ramp:           Ramp these paths?
    //      scale:          Factor to convert Clipper units to gcode units
    //      useZ:           Use Z coordinates in paths? (optional, defaults to false)
    //      offsetX:        Offset X (gcode units)
    //      offsetY:        Offset Y (gcode units)
    //      decimal:        Number of decimal places to keep in gcode
    //      topZ:           Top of area to cut (gcode units)
    //      botZ:           Bottom of area to cut (gcode units)
    //      safeZ:          Z position to safely move over uncut areas (gcode units)
    //      passDepth:      Cut depth for each pass (gcode units)
    //      plungeFeed:     Feedrate to plunge cutter (gcode units)
    //      retractFeed:    Feedrate to retract cutter (gcode units)
    //      cutFeed:        Feedrate for horizontal cuts (gcode units)
    //      rapidFeed:      Feedrate for rapid moves (gcode units)
    //      tabGeometry:    Tab geometry (optional)
    //      tabZ:           Z position over tabs (required if tabGeometry is not empty) (gcode units)
    jscut.priv.cam.getGcode = function (namedArgs) {
        var paths = namedArgs.paths;
        var ramp = namedArgs.ramp;
        var scale = namedArgs.scale;
        var useZ = namedArgs.useZ;
        var offsetX = namedArgs.offsetX;
        var offsetY = namedArgs.offsetY;
        var decimal = namedArgs.decimal;
        var topZ = namedArgs.topZ;
        var botZ = namedArgs.botZ;
        var safeZ = namedArgs.safeZ;
        var passDepth = namedArgs.passDepth;
        var plungeFeedGcode = ' F' + Number(namedArgs.plungeFeed);
        var retractFeedGcode = ' F' + Number(namedArgs.retractFeed);
        var cutFeedGcode = ' F' + Number(namedArgs.cutFeed);
        var rapidFeedGcode = ' F' + Number(namedArgs.rapidFeed);
        var tabGeometry = namedArgs.tabGeometry;
        var tabZ = namedArgs.tabZ;

        if (typeof useZ == 'undefined')
            useZ = false;

        if (typeof tabGeometry == 'undefined' || tabZ <= botZ) {
            tabGeometry = [];
            tabZ = botZ;
        }

        var gcode = "";

        var retractGcode =
            '; Retract\r\n' +
            'G1 Z' + safeZ.toFixed(decimal) + rapidFeedGcode + '\r\n';

        var retractForTabGcode =
            '; Retract for tab\r\n' +
            'G1 Z' + tabZ.toFixed(decimal) + rapidFeedGcode + '\r\n';

        function getX(p) {
            return p.X * scale + offsetX;
        }

        function getY(p) {
            return -p.Y * scale + offsetY;
        }

        function convertPoint(p, useZ) {
            var result = ' X' + (p.X * scale + offsetX).toFixed(decimal) + ' Y' + (-p.Y * scale + offsetY).toFixed(decimal);
            if (useZ)
                result += ' Z' + (p.Z * scale + topZ).toFixed(decimal);
            return result;
        }

        for (var pathIndex = 0; pathIndex < paths.length; ++pathIndex) {
            var path = paths[pathIndex];
            var origPath = path.path;
            if (origPath.length == 0)
                continue;
            var separatedPaths = jscut.priv.cam.separateTabs(origPath, tabGeometry);

            gcode +=
                '\r\n' +
                '; Path ' + pathIndex + '\r\n';

            var currentZ = safeZ;
            var finishedZ = topZ;
            while (finishedZ > botZ) {
                var nextZ = Math.max(finishedZ - passDepth, botZ);
                if (currentZ < safeZ && (!path.safeToClose || tabGeometry.length > 0)) {
                    gcode += retractGcode;
                    currentZ = safeZ;
                }

                if (tabGeometry.length == 0)
                    currentZ = finishedZ;
                else
                    currentZ = Math.max(finishedZ, tabZ);
                gcode +=
                    '; Rapid to initial position\r\n' +
                    'G1' + convertPoint(origPath[0], false) + rapidFeedGcode + '\r\n' +
                    'G1 Z' + currentZ.toFixed(decimal) + '\r\n';

                var selectedPaths;
                if (nextZ >= tabZ || useZ)
                    selectedPaths = [origPath];
                else
                    selectedPaths = separatedPaths;

                for (var selectedIndex = 0; selectedIndex < selectedPaths.length; ++selectedIndex) {
                    var selectedPath = selectedPaths[selectedIndex];
                    if (selectedPath.length == 0)
                        continue;

                    if (!useZ) {
                        var selectedZ;
                        if (selectedIndex & 1)
                            selectedZ = tabZ;
                        else
                            selectedZ = nextZ;

                        if (selectedZ < currentZ) {
                            var executedRamp = false;
                            if (ramp) {
                                var minPlungeTime = (currentZ - selectedZ) / namedArgs.plungeFeed;
                                var idealDist = namedArgs.cutFeed * minPlungeTime;
                                var end;
                                var totalDist = 0;
                                for (end = 1; end < selectedPath.length; ++end) {
                                    if (totalDist > idealDist)
                                        break;
                                    totalDist += 2 * dist(getX(selectedPath[end - 1]), getY(selectedPath[end - 1]), getX(selectedPath[end]), getY(selectedPath[end]));
                                }
                                if (totalDist > 0) {
                                    gcode += '; ramp\r\n'
                                    executedRamp = true;
                                    var rampPath = selectedPath.slice(0, end).concat(selectedPath.slice(0, end - 1).reverse());
                                    var distTravelled = 0;
                                    for (var i = 1; i < rampPath.length; ++i) {
                                        distTravelled += dist(getX(rampPath[i - 1]), getY(rampPath[i - 1]), getX(rampPath[i]), getY(rampPath[i]));
                                        var newZ = currentZ + distTravelled / totalDist * (selectedZ - currentZ);
                                        gcode += 'G1' + convertPoint(rampPath[i], false) + ' Z' + newZ.toFixed(decimal);
                                        if (i == 1)
                                            gcode += ' F' + Math.min(totalDist / minPlungeTime, namedArgs.cutFeed).toFixed(decimal) + '\r\n';
                                        else
                                            gcode += '\r\n';
                                    }
                                }
                            }
                            if (!executedRamp)
                                gcode +=
                                    '; plunge\r\n' +
                                    'G1 Z' + selectedZ.toFixed(decimal) + plungeFeedGcode + '\r\n';
                        } else if (selectedZ > currentZ) {
                            gcode += retractForTabGcode;
                        }
                        currentZ = selectedZ;
                    } // !useZ

                    if (selectedPath.length > 1) {
                        gcode += '; cut\r\n';

                        for (var i = 1; i < selectedPath.length; ++i) {
                            gcode += 'G1' + convertPoint(selectedPath[i], useZ);
                            if (i == 1)
                                gcode += cutFeedGcode + '\r\n';
                            else
                                gcode += '\r\n';
                        }
                    }
                } // selectedIndex
                finishedZ = nextZ;
                if (useZ)
                    break;
            } // while (finishedZ > botZ)
            gcode += retractGcode;
        } // pathIndex

        return gcode;
    };
})();
