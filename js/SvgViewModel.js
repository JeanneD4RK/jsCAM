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

function SvgViewModel() {
    "use strict";
    var self = this;
    self.pxPerInch = ko.observable("96");

    self.svgScale = ko.observable({ x: 1, y: 1 });
    self.sourceBounds = ko.observable({ width: 0, height: 0 });
    self.finalWidth = ko.observable(0);
    self.finalHeight = ko.observable(0);
    self.linkDimensions = ko.observable(true);
    var updatingDimensions = false;
    var linkedRatio = 1;

    function positive(value) {
        return isFinite(Number(value)) && Number(value) > 0;
    }

    self.refreshDimensions = function () {
        var bounds = self.sourceBounds();
        var scale = self.svgScale();
        var conversion = 25.4 / Number(self.pxPerInch());
        updatingDimensions = true;
        self.finalWidth(Number((bounds.width * scale.x * conversion).toFixed(4)));
        self.finalHeight(Number((bounds.height * scale.y * conversion).toFixed(4)));
        updatingDimensions = false;
        if (positive(self.finalWidth()) && positive(self.finalHeight()))
            linkedRatio = self.finalWidth() / self.finalHeight();
    };
    self.setSourceBounds = function (bounds) {
        self.sourceBounds({ width: bounds.width, height: bounds.height });
        self.refreshDimensions();
    };
    self.linkDimensions.subscribe(function (linked) {
        if (linked && positive(self.finalWidth()) && positive(self.finalHeight()))
            linkedRatio = self.finalWidth() / self.finalHeight();
    });
    self.finalWidth.subscribe(function (width) {
        if (!updatingDimensions && self.linkDimensions() && positive(width)) {
            updatingDimensions = true;
            self.finalHeight(Number((Number(width) / linkedRatio).toFixed(4)));
            updatingDimensions = false;
        }
    });
    self.finalHeight.subscribe(function (height) {
        if (!updatingDimensions && self.linkDimensions() && positive(height)) {
            updatingDimensions = true;
            self.finalWidth(Number((Number(height) * linkedRatio).toFixed(4)));
            updatingDimensions = false;
        }
    });
    self.canApplySize = ko.computed(function () {
        var bounds = self.sourceBounds();
        return positive(bounds.width) && positive(bounds.height) && positive(self.pxPerInch()) &&
            positive(self.finalWidth()) && positive(self.finalHeight()) &&
            positive(self.finalWidth() * Number(self.pxPerInch()) / 25.4 / bounds.width) &&
            positive(self.finalHeight() * Number(self.pxPerInch()) / 25.4 / bounds.height);
    });
    self.applySize = function () {
        if (!self.canApplySize())
            return;
        var bounds = self.sourceBounds();
        self.svgScale({
            x: Number(self.finalWidth()) * Number(self.pxPerInch()) / 25.4 / bounds.width,
            y: Number(self.finalHeight()) * Number(self.pxPerInch()) / 25.4 / bounds.height,
        });
        self.refreshDimensions();
    };
    self.resetSize = function () {
        self.svgScale({ x: 1, y: 1 });
        self.refreshDimensions();
    };
    // Store operation selections in original SVG coordinates, applying scale once
    // before CAM offsets. Tool diameters, tab margins and Z depths stay physical.
    self.scalePath = function (path, inverse) {
        var scale = self.svgScale();
        return path.map(function (segment) {
            return segment.map(function (value, index) {
                if (index == 0)
                    return value;
                var factor = index % 2 ? scale.x : scale.y;
                return inverse ? value / factor : value * factor;
            });
        });
    };
    self.pxPerInch.subscribe(self.refreshDimensions);

    // Viewport state is independent of geometry and saved CAM settings.
    self.viewport = ko.observable({
        bounds: { x: 0, y: 0, width: 500, height: 500 },
        centerX: 250, centerY: 250, zoom: 1,
    });
    self.zoom = ko.computed(function () { return self.viewport().zoom; });
    self.zoomPercent = ko.computed(function () { return Math.round(self.zoom() * 100) + "%"; });
    self.viewBox = ko.computed(function () {
        var view = self.viewport();
        var width = view.bounds.width / view.zoom;
        var height = view.bounds.height / view.zoom;
        return (view.centerX - width / 2) + " " + (view.centerY - height / 2) + " " + width + " " + height;
    });

    function setViewport(bounds, zoom, centerX, centerY) {
        zoom = Math.max(1, Math.min(64, zoom));
        var halfWidth = bounds.width / zoom / 2;
        var halfHeight = bounds.height / zoom / 2;
        if (zoom == 1) {
            centerX = bounds.x + bounds.width / 2;
            centerY = bounds.y + bounds.height / 2;
        }
        self.viewport({
            bounds: bounds,
            zoom: zoom,
            centerX: Math.max(bounds.x + halfWidth, Math.min(bounds.x + bounds.width - halfWidth, centerX)),
            centerY: Math.max(bounds.y + halfHeight, Math.min(bounds.y + bounds.height - halfHeight, centerY)),
        });
    }

    self.fitViewport = function (bbox, width, height, resetZoom) {
        var view = self.viewport();
        var centerX = bbox.x + bbox.width / 2;
        var centerY = bbox.y + bbox.height / 2;
        var fitWidth = Math.max(4, bbox.width + 4);
        var fitHeight = Math.max(4, bbox.height + 4);
        var aspect = Math.max(1, width) / Math.max(1, height);
        if (fitWidth / fitHeight < aspect)
            fitWidth = fitHeight * aspect;
        else
            fitHeight = fitWidth / aspect;
        var bounds = { x: centerX - fitWidth / 2, y: centerY - fitHeight / 2, width: fitWidth, height: fitHeight };
        if (resetZoom !== false)
            setViewport(bounds, 1, centerX, centerY);
        else
            setViewport(bounds, view.zoom,
                centerX + (view.centerX - view.bounds.x - view.bounds.width / 2) * fitWidth / view.bounds.width,
                centerY + (view.centerY - view.bounds.y - view.bounds.height / 2) * fitHeight / view.bounds.height);
    };

    self.zoomBy = function (factor, anchor) {
        if (!isFinite(factor) || factor <= 0)
            return;
        var view = self.viewport();
        var zoom = Math.max(1, Math.min(64, view.zoom * factor));
        if (zoom == view.zoom)
            return;
        var centerX = view.centerX;
        var centerY = view.centerY;
        if (zoom < view.zoom) {
            // Always return towards the global center, even after cursor zooming.
            var baseX = view.bounds.x + view.bounds.width / 2;
            var baseY = view.bounds.y + view.bounds.height / 2;
            var fraction = (zoom - 1) / (view.zoom - 1);
            centerX = baseX + (centerX - baseX) * fraction;
            centerY = baseY + (centerY - baseY) * fraction;
        }
        else if (anchor) {
            centerX = anchor.X + (centerX - anchor.X) * view.zoom / zoom;
            centerY = anchor.Y + (centerY - anchor.Y) * view.zoom / zoom;
        }
        setViewport(view.bounds, zoom, centerX, centerY);
    };
    // Delta is expressed in SVG coordinates; dragging the image moves the camera oppositely.
    self.panBy = function (deltaX, deltaY) {
        if (!isFinite(deltaX) || !isFinite(deltaY))
            return;
        var view = self.viewport();
        setViewport(view.bounds, view.zoom, view.centerX - deltaX, view.centerY - deltaY);
    };

    self.zoomIn = function () { self.zoomBy(1.25); };
    self.zoomOut = function () { self.zoomBy(1 / 1.25); };
    self.resetZoom = function () {
        var bounds = self.viewport().bounds;
        setViewport(bounds, 1, bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    };

    self.toJson = function () {
        return {
            'pxPerInch': self.pxPerInch(),
            'scaleX': self.svgScale().x,
            'scaleY': self.svgScale().y,
            'linkDimensions': self.linkDimensions(),
        };
    }

    self.fromJson = function (json) {
        function f(j, o) {
            if (typeof j !== "undefined")
                o(j);
        }

        if (json) {
            f(json.pxPerInch, self.pxPerInch);
            self.svgScale({ x: positive(json.scaleX) ? Number(json.scaleX) : 1, y: positive(json.scaleY) ? Number(json.scaleY) : 1 });
            f(json.linkDimensions, self.linkDimensions);
            self.refreshDimensions();
        }
    }
}
