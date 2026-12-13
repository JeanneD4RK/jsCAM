// Copyright 2026 jsCAM contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Make untrusted SVG inert before insertion (SVGs also travel inside settings files).
// Works on any DOM-like node.
function sanitizeSvgElement(root) {
    "use strict";
    var svgNs = "http://www.w3.org/2000/svg";
    var forbidden = ["script", "style", "foreignobject", "iframe", "object", "embed", "audio", "video", "animate",
        "animatecolor", "animatemotion", "animatetransform", "set", "discard", "handler", "listener"];
    var externalUrls = /url\s*\(\s*(?!['"]?\s*#)[^)]*\)/gi;
    // CSS functions that fetch a quoted string, not only url().
    var urlFunctions = /(?:image-set|src)\s*\(/gi;
    function allowedReference(element, value) {
        value = String(value).replace(/[\u0000- \u007f]/g, "");
        return value.charAt(0) == "#" || (element != "a" && /^data:image\/(png|jpe?g|gif|webp);/i.test(value));
    }
    // CSS escapes (\75rl, @\69mport) and comments could hide url() and @import.
    function cleanCss(text) {
        return String(text).replace(/\\/g, "").replace(/\/\*[\s\S]*?(\*\/|$)/g, " ")
            .replace(/@import[^;]*;?/gi, "").replace(externalUrls, "none").replace(urlFunctions, "invalid(");
    }
    // A <style> sheet would restyle the whole page and the other drawings:
    // copy its rules onto the matching elements of this drawing instead.
    if (root.querySelectorAll && typeof CSSStyleSheet == "function") {
        var styled = new Map();
        Array.prototype.slice.call(root.querySelectorAll("style")).forEach(function (style) {
            var sheet = new CSSStyleSheet();
            try { sheet.replaceSync(cleanCss(style.textContent)); } catch (e) {}
            Array.prototype.forEach.call(sheet.cssRules, function (rule) {
                var targets = [];
                try { targets = rule.selectorText ? root.querySelectorAll(rule.selectorText) : []; } catch (e) {}
                Array.prototype.forEach.call(targets, function (el) {
                    styled.set(el, (styled.get(el) || "") + rule.style.cssText + " ");
                });
            });
        });
        // Declarations already inline come last and keep precedence.
        styled.forEach(function (css, el) { el.setAttribute("style", css + (el.getAttribute("style") || "")); });
    }
    (function clean(node) {
        var element = String(node.localName || node.nodeName || "").toLowerCase();
        Array.prototype.slice.call(node.attributes || []).forEach(function (attr) {
            var name = String(attr.localName || attr.name).toLowerCase(), value = String(attr.value);
            if (name.indexOf("on") == 0 || name.indexOf("data-") == 0 || name == "base" ||
                    (name == "href" && !allowedReference(element, value)))
                node.removeAttribute(attr.name);
            else if (cleanCss(value) != value) {
                if (name == "style") node.setAttribute(attr.name, cleanCss(value));
                else node.removeAttribute(attr.name);
            }
        });
        Array.prototype.slice.call(node.childNodes || []).forEach(function (child) {
            // Comments too: they could carry Knockout bindings.
            if (child.nodeType == 7 || child.nodeType == 8)
                node.removeChild(child);
            if (child.nodeType != 1)
                return;
            // HTML or MathML inside <desc>/<title> is parsed as such (img, meta, form...).
            if ((typeof child.namespaceURI == "string" && child.namespaceURI != svgNs) ||
                    forbidden.indexOf(String(child.localName || child.nodeName).toLowerCase()) >= 0)
                node.removeChild(child);
            else
                clean(child);
        });
    })(root);
    return root;
}

// Source drawings share one coordinate system; visibility never changes CAM state.
function SvgFilesViewModel(callbacks) {
    "use strict";
    var self = this;
    callbacks = callbacks || {};
    self.files = ko.observableArray([]);
    var batching = false;

    function changed() {
        if (!batching && callbacks.changed)
            callbacks.changed(self.files());
    }

    self.addFile = function (name, content, visible) {
        var file = {
            name: String(name),
            content: String(content),
            visible: ko.observable(visible !== false),
            colors: ko.observableArray([]),
        };
        if (callbacks.added)
            callbacks.added(file);
        self.files.push(file);
        file.visibilitySubscription = file.visible.subscribe(changed);
        changed();
        return file;
    };

    self.removeFile = function (file) {
        if (self.files.indexOf(file) < 0)
            return;
        file.visibilitySubscription.dispose();
        if (callbacks.removed)
            callbacks.removed(file);
        self.files.remove(file);
        changed();
    };

    self.showOnly = function (file) {
        batching = true;
        self.files().forEach(function (item) { item.visible(item === file); });
        batching = false;
        changed();
    };

    self.showAll = function () {
        batching = true;
        self.files().forEach(function (file) { file.visible(true); });
        batching = false;
        changed();
    };

    self.selectAll = function (file) {
        if (self.files.indexOf(file) >= 0 && file.visible() && callbacks.selected)
            callbacks.selected(file);
    };

    self.selectColor = function (file, color) {
        if (self.files.indexOf(file) >= 0 && file.visible() && file.colors().indexOf(color) >= 0 && callbacks.selected)
            callbacks.selected(file, color);
    };

    // Include hidden drawings when measuring the shared artwork size.
    self.getBounds = function () {
        var bounds = null;
        self.files().forEach(function (file) {
            var b = file.bounds;
            if (!b || (b.width == 0 && b.height == 0))
                return;
            if (!bounds)
                bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
            else {
                var right = Math.max(bounds.x + bounds.width, b.x + b.width);
                var bottom = Math.max(bounds.y + bounds.height, b.y + b.height);
                bounds.x = Math.min(bounds.x, b.x);
                bounds.y = Math.min(bounds.y, b.y);
                bounds.width = right - bounds.x;
                bounds.height = bottom - bounds.y;
            }
        });
        return bounds || { x: 0, y: 0, width: 0, height: 0 };
    };

    self.toJson = function () {
        return self.files().map(function (file) {
            return { name: file.name, content: file.content, visible: file.visible() };
        });
    };

    self.fromJson = function (files) {
        if (!Array.isArray(files))
            return;
        files.forEach(function (file) {
            if (!file || typeof file.name != "string" || typeof file.content != "string")
                throw new Error("Invalid SVG file in saved settings.");
        });
        batching = true;
        try {
            self.files().slice().forEach(self.removeFile);
            files.forEach(function (file) { self.addFile(file.name, file.content, file.visible); });
        }
        finally {
            batching = false;
            changed();
        }
    };
}
