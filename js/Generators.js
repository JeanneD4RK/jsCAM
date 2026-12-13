// Copyright 2026 jsCAM contributors
// SPDX-License-Identifier: GPL-3.0-or-later
var jscut = jscut || {};
jscut.generators = jscut.generators || {};
(function (g) {
    "use strict";
    var fonts = {};
    g.loadFont = function (id) {
        var entry = jscamFonts.filter(function (font) { return font.id == id; })[0];
        if (!entry)
            return Promise.reject(new Error("Choose an available font."));
        if (!fonts[id])
            fonts[id] = fetch(entry.url).then(function (response) {
                if (!response.ok)
                    throw new Error("Unable to load font. Serve the app over HTTP and retry.");
                return response.arrayBuffer();
            }).then(function (buffer) { return opentype.parse(buffer); }).catch(function (error) {
                delete fonts[id];
                throw error;
            });
        return fonts[id];
    };
    g.MAX_GRID = 12;
    g.number = jscut.priv.cam.formatNumber;
    g.positive = jscut.priv.cam.isPositive;
    g.percent = jscut.priv.cam.isPercent;
    function escape(text) { return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/>/g, "&gt;"); }
    function copyCommand(command, scale, dx, dy) {
        var result = { type: command.type };
        ["x", "x1", "x2"].forEach(function (key) { if (typeof command[key] != "undefined") result[key] = command[key] * scale + dx; });
        ["y", "y1", "y2"].forEach(function (key) { if (typeof command[key] != "undefined") result[key] = command[key] * scale + dy; });
        return result;
    }
    function pathData(commands) {
        var path = new opentype.Path();
        path.commands = commands;
        return path.toPathData(4);
    }
    g.svgDocument = function (width, height, body, title) {
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + g.number(width) + 'mm" height="' + g.number(height) + 'mm" viewBox="0 0 ' + g.number(width) + ' ' + g.number(height) + '"><title>' + escape(title || "jsCAM") + '</title>' + body + '</svg>';
    };
    g.outlineText = function (font, text, height) {
        if (!g.positive(height) || !String(text).trim())
            throw new Error("Enter text and a positive height in mm.");
        text = String(text).normalize("NFC").replace(/\r/g, "");
        if (text.length > 1000)
            throw new Error("Limit text to 1000 characters.");
        Array.from(text.replace(/\n/g, "")).forEach(function (char) {
            if (font.charToGlyphIndex(char) == 0)
                throw new Error('This font has no glyph for "' + char + '". Choose another font.');
        });
        var path = new opentype.Path();
        text.split("\n").forEach(function (line, index) {
            path.extend(font.getPath(line, 0, index * font.unitsPerEm * 1.3, font.unitsPerEm, { kerning: true }));
        });
        var box = path.getBoundingBox();
        if (!path.commands.length || box.y2 <= box.y1 || box.x2 <= box.x1)
            throw new Error("The text has no drawable contours.");
        var scale = Number(height) / (box.y2 - box.y1);
        var commands = [];
        var open = false;
        path.commands.forEach(function (command) {
            if (command.type == "M" && open)
                commands.push({ type: "Z" });
            commands.push(copyCommand(command, scale, -box.x1 * scale, -box.y1 * scale));
            open = command.type != "Z";
        });
        if (open)
            commands.push({ type: "Z" });
        var width = (box.x2 - box.x1) * scale;
        var d = pathData(commands);
        var svg = g.svgDocument(width, Number(height), '<path fill="#111111" fill-rule="nonzero" d="' + d + '"/>', text);
        return { width: width, height: Number(height), commands: commands, d: d, svg: svg };
    };
    // Flatten Beziers in physical mm for CAM. SVG exports retain their curves.
    g.flatten = function (commands) {
        var paths = [], path = [], current, start;
        function midpoint(a, b) { return { X: (a.X + b.X) / 2, Y: (a.Y + b.Y) / 2 }; }
        function distance(p, a, b) {
            var dx = b.X - a.X, dy = b.Y - a.Y;
            var length = Math.sqrt(dx * dx + dy * dy);
            return length ? Math.abs(dy * p.X - dx * p.Y + b.X * a.Y - b.Y * a.X) / length : Math.hypot(p.X - a.X, p.Y - a.Y);
        }
        function curve(a, b, c, d, depth) {
            if (depth >= 12 || Math.max(distance(b, a, d), distance(c, a, d)) <= .01) {
                path.push(d);
                return;
            }
            var ab = midpoint(a, b), bc = midpoint(b, c), cd = midpoint(c, d);
            var abc = midpoint(ab, bc), bcd = midpoint(bc, cd), middle = midpoint(abc, bcd);
            curve(a, ab, abc, middle, depth + 1);
            curve(middle, bcd, cd, d, depth + 1);
        }
        function finish() { if (path.length > 1) paths.push(path); path = []; }
        commands.forEach(function (cmd) {
            var point = { X: cmd.x, Y: cmd.y };
            if (cmd.type == "M") { finish(); current = start = point; path = [point]; }
            else if (cmd.type == "L") { path.push(point); current = point; }
            else if (cmd.type == "C") { curve(current, { X: cmd.x1, Y: cmd.y1 }, { X: cmd.x2, Y: cmd.y2 }, point, 0); current = point; }
            else if (cmd.type == "Q") {
                curve(current, { X: current.X + 2 / 3 * (cmd.x1 - current.X), Y: current.Y + 2 / 3 * (cmd.y1 - current.Y) },
                    { X: point.X + 2 / 3 * (cmd.x1 - point.X), Y: point.Y + 2 / 3 * (cmd.y1 - point.Y) }, point, 0);
                current = point;
            }
            else if (cmd.type == "Z") { path.push(start); current = start; finish(); }
        });
        finish();
        return paths;
    };
    function shiftedText(font, text, height, x, y) {
        var result = g.outlineText(font, text, height);
        result.commands = result.commands.map(function (cmd) { return copyCommand(cmd, 1, x, y); });
        result.d = pathData(result.commands);
        return result;
    }
    g.materialTest = function (font, options) {
        ["width", "height", "spacing", "textHeight", "labelSpeed", "maxS"].forEach(function (key) {
            if (!g.positive(options[key])) throw new Error(key + " must be positive.");
        });
        if (!g.percent(options.labelPower) || Number(options.labelPower) == 0)
            throw new Error("Legend power must be above 0 and at most 100%.");
        if (!options.powers.length || !options.speeds.length || options.powers.length > g.MAX_GRID || options.speeds.length > g.MAX_GRID)
            throw new Error("Choose 1 to " + g.MAX_GRID + " power lines and 1 to " + g.MAX_GRID + " speed columns.");
        options.powers.forEach(function (power) { if (!g.percent(power)) throw new Error("Power must be 0 to 100%."); });
        options.speeds.forEach(function (speed) { if (!g.positive(speed)) throw new Error("Speed must be positive in mm/min."); });
        var passes = Number(options.passes);
        if (!jscut.priv.cam.isValidPasses(passes))
            throw new Error("Passes must be a whole number from 1 to " + jscut.priv.cam.MAX_LASER_PASSES + ".");
        var width = Number(options.width), height = Number(options.height), textHeight = Number(options.textHeight);
        var margin = typeof options.margin == "undefined" ? .6 : Number(options.margin);
        var gap = typeof options.gap == "undefined" ? .6 : Number(options.gap);
        if (!isFinite(margin) || margin < 0 || String(options.margin).trim() === "" || !isFinite(gap) || gap < 0 || String(options.gap).trim() === "")
            throw new Error("Margin and gap must be zero or positive in mm.");
        var rowLabels = options.powers.map(function (power) { return g.outlineText(font, g.number(power) + "%", textHeight); });
        var colLabels = options.speeds.map(function (speed) { return g.outlineText(font, g.number(speed), textHeight); });
        var left = Math.max.apply(null, rowLabels.map(function (label) { return label.width; })) + .5;
        var top = textHeight + .8;
        var cellWidth = (width - 2 * margin - left - gap * (options.speeds.length - 1)) / options.speeds.length;
        var cellHeight = (height - 2 * margin - top - gap * (options.powers.length - 1)) / options.powers.length;
        if (cellWidth < Math.max(2, Math.max.apply(null, colLabels.map(function (label) { return label.width; })) + .4) || cellHeight < Math.max(2, textHeight + .4))
            throw new Error("The area is too small for the cells and labels. Increase width/height or reduce legend height.");
        var body = [], jobs = [], labelPaths = [];
        function label(text, h, x, y) {
            var outline = shiftedText(font, text, h, x, y);
            body.push('<path fill="#111111" fill-rule="nonzero" d="' + outline.d + '"/>');
            labelPaths = labelPaths.concat(g.flatten(outline.commands));
        }
        // Fit the unit within 80% of the row-label column, never above 0.8 mm.
        var unitHeight = Math.min(.8, textHeight);
        var unit = g.outlineText(font, "mm/min", unitHeight);
        label("mm/min", unitHeight * Math.min(1, .8 * left / unit.width), margin, margin);
        options.speeds.forEach(function (speed, col) {
            var x = margin + left + col * (cellWidth + gap);
            label(g.number(speed), textHeight, x + (cellWidth - colLabels[col].width) / 2, margin);
        });
        options.powers.forEach(function (power, row) {
            var y = height - margin - cellHeight - row * (cellHeight + gap);
            label(g.number(power) + "%", textHeight, margin + left - .5 - rowLabels[row].width, y + (cellHeight - textHeight) / 2);
            options.speeds.forEach(function (speed, col) {
                var x = margin + left + col * (cellWidth + gap);
                var color = "#" + ("000000" + (((jobs.length + 1) * 2654435761 >>> 0) & 16777215).toString(16)).slice(-6);
                body.push('<rect x="' + g.number(x) + '" y="' + g.number(y) + '" width="' + g.number(cellWidth) + '" height="' + g.number(cellHeight) + '" fill="' + color + '"><title>' + g.number(speed) + ' mm/min, ' + g.number(power) + '%</title></rect>');
                jobs.push({ name: g.number(speed) + " mm/min, " + g.number(power) + "%", speed: Number(speed), power: Number(power), passes: passes, color: color,
                    geometry: [[{ X: x, Y: y }, { X: x + cellWidth, Y: y }, { X: x + cellWidth, Y: y + cellHeight }, { X: x, Y: y + cellHeight }]] });
            });
        });
        jobs.push({ name: "Legends", speed: Number(options.labelSpeed), power: Number(options.labelPower), passes: 1, color: "#111111", geometry: labelPaths });
        var toClipper = jscut.priv.path.inchToClipperScale / 25.4;
        var total = 0;
        jobs.forEach(function (job) {
            var geometry = job.geometry.map(function (path) { return path.map(function (point) { return { X: Math.round(point.X * toClipper), Y: Math.round(point.Y * toClipper) }; }); });
            geometry = jscut.priv.path.simplifyAndClean(geometry, ClipperLib.PolyFillType.pftNonZero);
            job.paths = jscut.priv.cam.laserEngrave(geometry, Number(options.spacing) * toClipper);
            job.paths.forEach(function (path) { total += path.path.length * job.passes; });
            if (total > 300000)
                throw new Error("Test is too dense. Increase line spacing or reduce size/passes.");
        });
        var preview = [];
        var code = ["M5 S0", "G21", "G90", "G94", "; jsCAM material test; zero is bottom-left; no Z moves", "; GRBL laser mode required; max S = " + g.number(options.maxS)];
        jobs.forEach(function (job) {
            code.push("; " + job.name);
            code.push(jscut.priv.cam.getLaserGcode({ paths: job.paths, scale: 1 / toClipper, offsetX: 0, offsetY: height, decimal: 4, cutFeed: job.speed, laserPower: job.power, laserPasses: job.passes, laserMaxS: Number(options.maxS) }));
            job.paths.forEach(function (path) {
                var points = path.path.map(function (p) { return g.number(p.X / toClipper) + "," + g.number(p.Y / toClipper); }).join(" ");
                preview.push('<polyline fill="none" stroke="' + job.color + '" stroke-width="0.08" points="' + points + '"/>');
            });
        });
        code.push("M5 S0", "G0 X0 Y0", "M2");
        return { width: width, height: height, jobs: jobs, svg: g.svgDocument(width, height, body.join(""), "Laser material test"),
            previewSvg: g.svgDocument(width, height, preview.join(""), "Actual engraving paths"), gcode: code.join("\r\n") + "\r\n" };
    };
})(jscut.generators);
