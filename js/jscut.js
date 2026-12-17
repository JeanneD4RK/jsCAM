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

function MiscViewModel() {
    var self = this;
    self.saveSettingsFilename = ko.observable("settings.jscut");
    self.loadLocalStorageFilename = ko.observable("settings.jscut");
    self.localStorageSettings = ko.observableArray([]);
    self.loadedCamCpp = ko.observable(false);
    self.camCppError = ko.observable("");
}

var mainSvg = Snap("#MainSvg");
var materialSvg = Snap("#MaterialSvg");
var contentGroup = mainSvg.group();
contentGroup.attr("filter", mainSvg.filter(Snap.filter.contrast(.5)).attr("filterUnits", "objectBoundingBox"));
var svgArtworkGroup = contentGroup.g();
var combinedGeometryGroup = mainSvg.g();
var tabsGroup = mainSvg.g();
var toolPathsGroup = mainSvg.g();
var selectionHitGroup = mainSvg.g();
var selectionGroup = mainSvg.g();
selectionGroup.attr("pointer-events", "none");
var selectionHoverGroup = mainSvg.g();
selectionHoverGroup.attr("pointer-events", "none");
var renderPath;

var svgViewModel;
var svgFilesViewModel;
var materialViewModel;
var selectionViewModel;
var toolModel;
var operationsViewModel;
var tabsViewModel;
var gcodeConversionViewModel;
var miscViewModel;

function loadScript(path, loadedCallback, errorCallback) {
    var done = false;
    var script = document.createElement('script');

    function handleLoad() {
        if (!done) {
            done = true;
            loadedCallback();
        }
    }

    function handleReadyStateChange() {
        var state;

        if (!done) {
            done = true;
            if (script.readyState === "complete")
                loadedCallback();
            else
                errorCallback();
        }
    }

    function handleError() {
        if (!done) {
            done = true;
            errorCallback();
        }
    }

    script.onload = handleLoad;
    script.onreadystatechange = handleReadyStateChange;
    script.onerror = handleError;
    script.src = path;
    document.body.appendChild(script);
}

var downloadCppStarted = false;
function downloadCpp() {
    downloadCppStarted = true;
    if (options.camCppPaths.length == 0) {
        miscViewModel.camCppError("V Pocket needs js/cam-cpp.js. Build it with make (see README).");
        return;
    }
    var nextLocation = options.camCppPaths.shift();
    var script = nextLocation + "/cam-cpp.js";

    // The module is usable once its runtime has initialized, not when the script loads.
    window.Module = { onRuntimeInitialized: function () { miscViewModel.loadedCamCpp(true); } };
    loadScript(
        script,
        function () {},
        downloadCpp);
}

miscViewModel = new MiscViewModel();
svgViewModel = new SvgViewModel();
materialViewModel = new MaterialViewModel();
selectionViewModel = new SelectionViewModel(svgViewModel, materialViewModel, selectionGroup, selectionHitGroup, selectionHoverGroup);
toolModel = new ToolModel();
operationsViewModel = new OperationsViewModel(
    miscViewModel, options, svgViewModel, materialViewModel, selectionViewModel, toolModel, combinedGeometryGroup, toolPathsGroup,
    function () { gcodeConversionViewModel.generateGcode(); });
tabsViewModel = new TabsViewModel(
    miscViewModel, options, svgViewModel, materialViewModel, selectionViewModel, tabsGroup,
    function () { gcodeConversionViewModel.generateGcode(); });
gcodeConversionViewModel = new GcodeConversionViewModel(options, miscViewModel, materialViewModel, toolModel, operationsViewModel, tabsViewModel);

// Only V Pocket needs the optional C++ module; tabs run entirely in JavaScript.
ko.computed(function () {
    var ops = operationsViewModel.operations();
    for (var i = 0; i < ops.length; ++i)
        if (ops[i].enabled() && ops[i].camOp() == "V Pocket" && !downloadCppStarted)
            downloadCpp();
});

svgFilesViewModel = new SvgFilesViewModel({
    added: function (file) {
        // Parse in an inert document (no scripts, no loads), keep the first
        // <svg> whether or not an XML prolog precedes it, and sanitize it.
        var doc = new DOMParser().parseFromString(file.content, "text/html");
        var svg = doc.querySelector("svg");
        if (!svg)
            throw new Error("The file does not contain an SVG drawing.");
        svg = document.importNode(sanitizeSvgElement(svg), true);
        // An id already used by the page would capture its lookups and click handlers.
        [svg].concat(Array.prototype.slice.call(svg.querySelectorAll("[id]"))).forEach(function (el) {
            var other = el.id && document.getElementById(el.id);
            if (other && !svgArtworkGroup.node.contains(other))
                el.removeAttribute("id");
        });
        // A wrapper only controls visibility. Keep each SVG's original origin,
        // viewBox and transforms intact under the shared artwork scale.
        file.element = svgArtworkGroup.g();
        try {
            file.element.node.appendChild(svg);
            var bounds = file.element.node.getBBox();
            file.bounds = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
        }
        catch (e) {
            file.element.remove();
            throw e;
        }
    },
    removed: function (file) {
        selectionViewModel.removeSelectionForGroup(file.element);
        file.element.remove();
    },
    changed: function (files) {
        files.forEach(function (file) {
            if (!file.visible())
                selectionViewModel.removeSelectionForGroup(file.element);
            file.element.node.style.display = file.visible() ? "" : "none";
        });
        svgViewModel.setSourceBounds(svgFilesViewModel.getBounds());
        selectionViewModel.updateHitAreas(contentGroup);
        files.forEach(function (file) {
            file.colors(selectionViewModel.getColorsForGroup(file.element));
        });
        updateSvgSize(true);
    },
    selected: function (file, color) {
        selectionViewModel.selectAllInGroup(file.element, color);
        if (selectionViewModel.selNumSelected() > 0)
            tutorial(3, 'Click "Create Operation" in the Operations section after you have finished selecting objects.');
    },
});
ko.applyBindings(svgFilesViewModel, $("#SvgFiles")[0]);

function generatedDrawing(result, filename, modal) {
    // Compensate for the shared artwork scale and SVG DPI so an inserted
    // drawing has exactly the dimensions chosen in its generator. Later
    // resizing applies to it like to any other artwork.
    var scale = svgViewModel.svgScale();
    var conversion = Number(svgViewModel.pxPerInch()) / 25.4;
    // Place it 5 mm to the right of existing artwork rather than on top of it.
    var bounds = svgFilesViewModel.getBounds();
    var x = 0, y = 0;
    if (bounds.width > 0 || bounds.height > 0) {
        x = bounds.x + bounds.width + 5 * conversion / scale.x;
        y = bounds.y;
    }
    var root = '<svg xmlns="http://www.w3.org/2000/svg" x="' + x + '" y="' + y + '" width="' + result.width * conversion / scale.x + '" height="' + result.height * conversion / scale.y + '" viewBox="0 0 ' + result.width + ' ' + result.height + '">';
    if (loadSvg(null, filename, result.svg.replace(/^<svg[^>]*>/, root)))
        $(modal).modal("hide");
}
var textGenerator = new TextGeneratorViewModel({
    addSvg: function (result) { generatedDrawing(result, "vector-text.svg", "#text-generator-modal"); },
    downloadSvg: function (result) { saveFile(result.svg, "vector-text.svg", "svg"); },
});
var materialTestGenerator = new MaterialTestViewModel({
    addSvg: function (result) { generatedDrawing(result, "material-test.svg", "#material-test-modal"); },
    downloadSvg: function (result) { saveFile(result.svg, "material-test.svg", "svg"); },
    downloadGcode: function (result) { saveFile(result.gcode, "material-test.gcode", "gcode"); },
}, gcodeConversionViewModel.laserMaxS);
ko.applyBindings(textGenerator, $("#text-generator-modal")[0]);
ko.applyBindings(materialTestGenerator, $("#material-test-modal")[0]);


svgViewModel.svgScale.subscribe(function (scale) {
    selectionViewModel.clearSelection();
    svgArtworkGroup.attr("transform", "matrix(" + scale.x + " 0 0 " + scale.y + " 0 0)");
    operationsViewModel.operations().concat(tabsViewModel.tabs()).forEach(function (item) {
        var enabled = item.enabled();
        item.recombine();
        item.enabled(enabled);
    });
    gcodeConversionViewModel.gcode("");
    if (renderPath)
        renderPath.fillPathBuffer([], 0, 0, 180, 0);
    // Rebuild selection overlays before measuring the scene: the old hit areas
    // otherwise keep the previous bounds when the artwork is made smaller.
    selectionViewModel.updateHitAreas(contentGroup);
    updateSvgSize(true);
});
ko.applyBindings(svgViewModel, $("#SvgSize")[0]);

ko.applyBindings(materialViewModel, $("#Material")[0]);
ko.applyBindings(selectionViewModel, $("#CurveToLine")[0]);
toolModel.needsToolSettings = operationsViewModel.needsToolSettings;
ko.applyBindings(toolModel, $("#Tool")[0]);
ko.applyBindings(operationsViewModel, $("#Operations")[0]);
ko.applyBindings(tabsViewModel, $("#Tabs")[0]);
ko.applyBindings(gcodeConversionViewModel, $("#GcodeConversion")[0]);
ko.applyBindings(gcodeConversionViewModel, $("#simulatePanel")[0]);
ko.applyBindings(miscViewModel, $("#SaveSettings1")[0]);
ko.applyBindings(miscViewModel, $("#load-local-storage-settings-modal")[0]);
ko.applyBindings(miscViewModel, $("#delete-local-storage-settings-modal")[0]);


function updateSvgAutoHeight() {
    $("svg.autoheight").each(function () {
        var internalWidth = $(this).attr("internalWidth");
        var internalHeight = $(this).attr("internalHeight");
        $(this).height($(this).width() * internalHeight / internalWidth);
    });
}

$(function () {
    updateSvgAutoHeight();
    $(window).resize(updateSvgAutoHeight);
    $(document).on("shown.bs.collapse", updateSvgAutoHeight);
});

// Sidebar sections fold from their heading; folded sections are remembered.
$(function () {
    var key = "jscamFoldedSections";
    var folded = [];
    try {
        folded = JSON.parse(localStorage.getItem(key)) || [];
    } catch (e) {
    }
    function heading(body) {
        return $('.sidebar-heading [data-target="#' + body.id + '"]');
    }
    $(".sidebar-section > .sidebar-pane").each(function () {
        var folds = folded.indexOf(this.id) >= 0;
        $(this).toggleClass("in", !folds);
        heading(this).toggleClass("collapsed", folds).attr("aria-expanded", String(!folds));
    });
    $(document).on("shown.bs.collapse hidden.bs.collapse", ".sidebar-pane", function (e) {
        if (e.target !== this)
            return;
        var open = e.type == "shown";
        heading(this).toggleClass("collapsed", !open).attr("aria-expanded", String(open));
        folded = folded.filter(function (id) { return id !== this.id; }, this);
        if (!open)
            folded.push(this.id);
        try {
            localStorage.setItem(key, JSON.stringify(folded));
        } catch (err) {
        }
    });
});

// The drawing fills its host; nothing to do while the Edit tab is hidden.
var pendingSvgZoomReset = false;
function updateSvgSize(resetZoom) {
    var host = $("#MainSvgHost");
    if (!host.is(":visible")) {
        pendingSvgZoomReset = pendingSvgZoomReset || resetZoom !== false;
        return;
    }
    if (pendingSvgZoomReset)
        resetZoom = true;
    pendingSvgZoomReset = false;
    var bbox = mainSvg.node.getBBox();
    var width = Math.max(1, Math.floor(host.width()));
    var height = Math.max(10, Math.floor(host.height()));
    $("#MainSvg").attr({ width: width, height: height, preserveAspectRatio: 'xMidYMid meet' });
    svgViewModel.fitViewport(bbox, width, height, resetZoom);
}

svgViewModel.viewBox.subscribe(function (viewBox) {
    mainSvg.node.setAttribute("viewBox", viewBox);
    selectionViewModel.clearHover();
});
ko.applyBindings(svgViewModel, $("#svgZoomControls")[0]);

mainSvg.node.addEventListener("wheel", function (e) {
    if (!e.deltaY)
        return;
    e.preventDefault();
    var matrix = mainSvg.node.getScreenCTM();
    if (!matrix)
        return;
    var point = mainSvg.node.createSVGPoint();
    point.x = e.clientX;
    point.y = e.clientY;
    point = point.matrixTransform(matrix.inverse());
    svgViewModel.zoomBy(Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * .002), { X: point.x, Y: point.y });
}, { passive: false });

var svgDrag = null;
var suppressSvgClick = false;
var selectionRectElement = null;

// Client (screen) coordinates to drawing coordinates, or null.
function clientToSvgPoint(clientX, clientY) {
    var matrix = mainSvg.node.getScreenCTM();
    if (!matrix)
        return null;
    var point = mainSvg.node.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    return point.matrixTransform(matrix.inverse());
}

function removeSelectionRect() {
    if (selectionRectElement) {
        selectionRectElement.remove();
        selectionRectElement = null;
    }
    mainSvg.node.classList.remove("is-rect-selecting");
}

mainSvg.node.addEventListener("pointerdown", function (e) {
    if (e.button != 0 || !e.isPrimary)
        return;
    suppressSvgClick = false;
    var start = clientToSvgPoint(e.clientX, e.clientY);
    if (!start)
        return;
    svgDrag = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false, start: start, rectMode: selectionViewModel.rectMode(), rect: null };
});

// Rectangle selection: draw the rubber band in drawing coordinates.
function updateSelectionRect(e) {
    var end = clientToSvgPoint(e.clientX, e.clientY);
    if (!end)
        return;
    var start = svgDrag.start;
    svgDrag.rect = {
        x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
        width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
    };
    if (!selectionRectElement)
        selectionRectElement = selectionHoverGroup.rect(0, 0, 0, 0).attr({ "class": "selectionRect" });
    selectionRectElement.attr(svgDrag.rect);
}

mainSvg.node.addEventListener("pointermove", function (e) {
    if (!svgDrag || svgDrag.pointerId != e.pointerId)
        return;
    if (!(e.buttons & 1)) {
        finishSvgDrag(e);
        return;
    }
    var dx = e.clientX - svgDrag.x;
    var dy = e.clientY - svgDrag.y;
    // Ignore small hand movements so ordinary clicks still select shapes.
    if (!svgDrag.moved && dx * dx + dy * dy < 16)
        return;
    if (!svgDrag.moved) {
        svgDrag.moved = true;
        mainSvg.node.setPointerCapture(e.pointerId);
        mainSvg.node.classList.add(svgDrag.rectMode ? "is-rect-selecting" : "is-panning");
    }
    e.preventDefault();
    selectionViewModel.clearHover();
    if (svgDrag.rectMode) {
        updateSelectionRect(e);
        return;
    }
    var matrix = mainSvg.node.getScreenCTM();
    if (!matrix)
        return;
    matrix = matrix.inverse();
    svgViewModel.panBy(matrix.a * dx + matrix.c * dy, matrix.b * dx + matrix.d * dy);
    svgDrag.x = e.clientX;
    svgDrag.y = e.clientY;
});

function finishSvgDrag(e) {
    if (!svgDrag || (typeof e.pointerId != "undefined" && e.pointerId != svgDrag.pointerId))
        return;
    var drag = svgDrag;
    svgDrag = null;
    suppressSvgClick = drag.moved;
    mainSvg.node.classList.remove("is-panning");
    removeSelectionRect();
    // Only a completed drag selects; cancel, blur or Escape discard it.
    if (drag.rectMode && drag.moved && drag.rect && e.type == "pointerup") {
        selectionViewModel.selectInRect(drag.rect);
        if (selectionViewModel.selNumSelected() > 0)
            tutorial(3, 'Click "Create Operation" in the Operations section after you have finished selecting objects.');
    }
    if (mainSvg.node.hasPointerCapture(drag.pointerId))
        mainSvg.node.releasePointerCapture(drag.pointerId);
}
mainSvg.node.addEventListener("pointerup", finishSvgDrag);
mainSvg.node.addEventListener("pointercancel", finishSvgDrag);
mainSvg.node.addEventListener("lostpointercapture", finishSvgDrag);
window.addEventListener("pointerup", finishSvgDrag);
window.addEventListener("blur", finishSvgDrag);
selectionViewModel.rectMode.subscribe(function (on) {
    mainSvg.node.classList.toggle("rect-select-mode", on);
});
window.addEventListener("keydown", function (e) {
    if (e.key != "Escape" || !selectionViewModel.rectMode())
        return;
    if (svgDrag && svgDrag.rectMode)
        finishSvgDrag({ type: "cancel" });
    else
        selectionViewModel.rectMode(false);
});

$(function () {
    updateSvgSize();
    $(window).resize(function () { updateSvgSize(false); });
    $('a[href="#svgPanel"]').on("shown.bs.tab", function () { updateSvgSize(false); });
});

function updateRenderPathSize() {
    // Square, fitting the center column under the tabs with room for the slider.
    var size = Math.max(10, Math.floor(Math.min($("#MainSvgDiv").width(), $("#MainSvgDiv > .tab-content").height() - 90)));
    $("#renderPathCanvas").attr({ width: size, height: size });
}

$(function () {
    updateRenderPathSize();
    $(window).resize(updateRenderPathSize);
    renderPath = startRenderPath(options, $("#renderPathCanvas")[0], $('#timeSlider'), 'js', function () { });
});

// Messages are text, never HTML: they often contain file names.
function showAlert(message, alerttype, haveTimeout) {
    var result = $('<div class="alert"></div>').addClass(alerttype || "alert-info")
        .append($('<a class="close" data-dismiss="alert" aria-label="Close">&times;</a>'))
        .append(document.createTextNode(String(message)));
    $('#alert_placeholder').prepend(result);
    if (haveTimeout !== false)
        setTimeout(function () {
            result.remove();
        }, 5000);
    return result;
}

Snap.load("Material.svg", function (f) {
    materialSvg.append(f);
    materialViewModel.materialSvg(materialSvg);
});

var tutorialAlert = null;
var nextTutorialStep = 0;
function tutorial(step, message) {
    if (step >= nextTutorialStep) {
        if (tutorialAlert != null)
            tutorialAlert.remove();
        tutorialAlert = showAlert("Step " + step + ": " + message, "alert-info", false);
        nextTutorialStep = step + 1;
    }
}

tutorial(1, 'Open an SVG file.');

var MAX_SVG_BYTES = 20 * 1024 * 1024;
var MAX_SETTINGS_BYTES = 50 * 1024 * 1024;

function loadSvg(alert, filename, content) {
    try {
        svgFilesViewModel.addFile(filename, content);
    }
    catch (e) {
        if (alert)
            alert.remove();
        showAlert("Unable to open " + filename + ": " + e.message, "alert-danger");
        return false;
    }
    if(alert)
        alert.remove();
    tutorial(2, 'Click 1 or more objects.');
    return true;
}

$(document).on('change', '#choose-svg-file, #choose-svg-files', function (event) {
    var files = event.target.files;
    for (var i = 0, file; file = files[i]; ++i) {
        (function (file) {
            if (file.size > MAX_SVG_BYTES) {
                showAlert("Unable to open " + file.name + ": SVG files are limited to 20 MB.", "alert-danger");
                return;
            }
            var alert = showAlert("Loading " + file.name + "…", "alert-info", false);
            var reader = new FileReader();
            reader.onload = function (e) {
                loadSvg(alert, file.name, e.target.result);
            };
            reader.onabort = function (e) {
                alert.remove();
                showAlert("Reading " + file.name + " aborted", "alert-danger");
            };
            reader.onerror = function (e) {
                alert.remove();
                showAlert("Error reading " + file.name, "alert-danger");
            };
            reader.readAsText(file);
        })(file);
    }
    $(event.target).replaceWith($(event.target).clone(true));
});

$("#MainSvg").click(function (e) {
    e.preventDefault();
    if (suppressSvgClick && e.detail != 0) {
        suppressSvgClick = false;
        return;
    }
    var element = Snap(e.target);
    if (element != null) {
        operationsViewModel.clickOnSvg(element) || tabsViewModel.clickOnSvg(element) || selectionViewModel.clickOnSvg(element);
        if (selectionViewModel.selNumSelected() > 0) {
            tutorial(3, 'Click "Create Operation" in the Operations section after you have finished selecting objects.');
        }
    }
});

$("#MainSvg").on("mouseover mousemove", function (e) {
    if (!svgDrag || !svgDrag.moved)
        selectionViewModel.hoverOnSvg(Snap(e.target));
}).on("mouseleave", function () {
    selectionViewModel.clearHover();
});

function makeAllSameUnit(val) {
    "use strict";
    materialViewModel.matUnits(val);
    tabsViewModel.units(val);
    toolModel.units(val);
    gcodeConversionViewModel.units(val);

    var ops = operationsViewModel.operations();
    for (var i = 0; i < ops.length; ++i)
        ops[i].units(val);
}

function popoverHover(obj, placement, content) {
    $(obj).popover({
        trigger: "hover",
        html: true,
        content: content,
        container: "body",
        placement: placement
    });
}

popoverHover('#pxPerInch', "bottom", "SVG editors use different scales from each other; set this so sizes come out correctly.<br><br><table><tr><td>Inkscape 0.9x:<td>96<tr><td>Inkscape 0.4x:<td>90<tr><td>Adobe Illustrator:<td>72<tr><td>CorelDRAW:<td>96</table>");

popoverHover('#tabsMaxCutDepth', "right", "Maximum depth operations may cut when they pass over tabs");

popoverHover('#toolDiameter', "right", "Diameter of tool. V Pocket ignores this. Simulate G-code also ignores Diameter if Angle < 180.");
popoverHover('#toolAngle', "right", "Angle of V cutter. 180 for normal (flat bottom) tools. V Pocket is the only operation which obeys this. Simulate G-code always obeys it.");
popoverHover('#toolPassDepth', "right", "Maximum depth the tool should plunge each pass. Use a smaller pass depth for harder materials and better quality.");
popoverHover('#toolStepOver', "right", "What fraction of the tool diameter the tool should step over each time around a loop. Smaller values produce better cuts and reduce tool wear, but take longer to complete.");
popoverHover('#toolRapidRate', "right", "The speed the tool moves while not cutting");
popoverHover('#toolPlungeRate', "right", "The speed the tool plunges downwards into the material");
popoverHover('#toolCutRate', "right", "The speed the tool moves horizontally during cutting");

popoverHover('#inputMatThickness', "top", "How thick is the material");
popoverHover('#selectMatZOrigin', "top", "What is considered the 0 Z position");
popoverHover('#inputMatClearance', "top", "How high the tool moves over the material. Increase this when using clamps or screws to fasten the material.");

popoverHover('#inputSelMinNumSegments', "top", "Minimum number of line segments to convert a curve to. This conversion happens when you select an object (it becomes blue).");
popoverHover('#inputSelMinSegmentLength', "top", "Minimum length of each line segment when converting curves. This conversion happens when you select an object (it becomes blue).");

popoverHover('#gcodeZeroLowerLeft', "top", "Changes the X and Y Offset values so that 0,0 is at the lower-left corner of all tool paths.");
popoverHover('#gcodeZeroCenter', "top", "Changes the X and Y Offset values so that 0,0 is at the center of all tool paths.");
popoverHover('#gcodeReturn00', "top", "Move the tool to 0,0 after the last operation.");
popoverHover('#gcodeOffsetX', "top", "Amount to add to G-code X coordinates");
popoverHover('#gcodeOffsetY', "top", "Amount to add to G-code Y coordinates");
popoverHover('#gcodeMinX', "top", "Minimum X coordinate in G-code. If this is out of range of your machine then adjust X Offset.");
popoverHover('#gcodeMaxX', "top", "Maximum X coordinate in G-code. If this is out of range of your machine then adjust X Offset.");
popoverHover('#gcodeMinY', "top", "Minimum Y coordinate in G-code. If this is out of range of your machine then adjust Y Offset.");
popoverHover('#gcodeMaxY', "top", "Maximum Y coordinate in G-code. If this is out of range of your machine then adjust Y Offset.");
popoverHover('#laserMaxS', "top", "Set to the controller's $30. Output targets GRBL 1.1 laser mode ($32=1) with M4 dynamic power and no Z moves; focus manually.");

var operationPopovers = {
    opEnabled: ['top', 'Whether this operation is enabled'],
    opOperation: ['top', 'What operation type to perform'],
    opGenerate: ['top', 'Generate toolpath for operation'],
    opShowDetail: ['top', 'Show additional detail'],
    opName: ['right', 'Name used in G-code comments'],
    opRamp: ['right', 'Ramp the cutter in gradually instead of plunging straight down'],
    opCombine: ['right', 'How to combine multiple objects into this operation'],
    opDirection: ['right', 'What direction the cutter should travel'],
    opCutDepth: ['top', 'How deep this operation should cut in total'],
    opMargin: ['right', 'Positive: how much material to leave uncut.<br><br>Negative: how much extra material to cut'],
    opWidth: ['right', 'How wide a path to cut. If this is less than the cutter width then it uses the cutter width.'],
}

var tabPopovers = {
    tabEnabled: ['top', 'Whether this tab is enabled'],
    tabMargin: ['top', 'Positive: how much to expand tab.<br><br>Negative: how much to shrink tab.'],
}

function hookupOperationPopovers(nodes) {
    "use strict";
    for (var i = 0; i < nodes.length; ++i) {
        var node = nodes[i];
        hookupOperationPopovers(node.childNodes);
        if (node.id in operationPopovers)
            popoverHover(node, operationPopovers[node.id][0], operationPopovers[node.id][1]);
    }
}

function hookupTabPopovers(nodes) {
    "use strict";
    for (var i = 0; i < nodes.length; ++i) {
        var node = nodes[i];
        hookupTabPopovers(node.childNodes);
        if (node.id in tabPopovers)
            popoverHover(node, tabPopovers[node.id][0], tabPopovers[node.id][1]);
    }
}

$('#createOperationButton').popover({
    trigger: "manual",
    html: true,
    content: "<p class='bg-danger'>Select 1 or more objects in the \"Edit Toolpaths\" tab before clicking here</p>",
    container: "body",
    placement: "right"
});

$('#createOperationButton').parent().hover(
    function () {
        if ($('#createOperationButton').attr("disabled"))
            $('#createOperationButton').popover('show');
    },
    function () { $('#createOperationButton').popover('hide'); });

function toJson() {
    return {
        'svg': svgViewModel.toJson(),
        'svgFiles': svgFilesViewModel.toJson(),
        'generators': { text: textGenerator.toJson(), materialTest: materialTestGenerator.toJson() },
        'material': materialViewModel.toJson(),
        'curveToLineConversion': selectionViewModel.toJson(),
        'tool': toolModel.toJson(),
        'operations': operationsViewModel.toJson(),
        'tabs': tabsViewModel.toJson(),
        'gcodeConversion': gcodeConversionViewModel.toJson(),
    };
}

function fromJson(json) {
    if (json) {
        svgViewModel.fromJson(json.svg);
        if (Array.isArray(json.svgFiles))
            svgFilesViewModel.fromJson(json.svgFiles);
        materialViewModel.fromJson(json.material);
        selectionViewModel.fromJson(json.curveToLineConversion);
        toolModel.fromJson(json.tool);
        operationsViewModel.fromJson(json.operations);
        tabsViewModel.fromJson(json.tabs);
        gcodeConversionViewModel.fromJson(json.gcodeConversion);
        if (json.generators) {
            textGenerator.fromJson(json.generators.text);
            materialTestGenerator.fromJson(json.generators.materialTest);
        }
        updateSvgSize();
    }
}

function showSaveSettingsModal() {
    "use strict";
    $('#save-settings-modal').modal('show');
}

$(document).on('change', '#choose-settings-file', function (event) {
    var files = event.target.files;
    for (var i = 0, file; file = files[i]; ++i) {
        (function (file) {
            if (file.size > MAX_SETTINGS_BYTES) {
                showAlert("Unable to load " + file.name + ": settings files are limited to 50 MB.", "alert-danger");
                return;
            }
            var alert = showAlert("Loading " + file.name + "…", "alert-info", false);
            var reader = new FileReader();
            reader.onload = function (e) {
                try {
                    fromJson(JSON.parse(e.target.result));
                }
                catch (err) {
                    showAlert("Unable to load " + file.name + ": " + err.message, "alert-danger");
                    return;
                }
                finally {
                    alert.remove();
                }
            };
            reader.onabort = function (e) {
                alert.remove();
                showAlert("Reading " + file.name + " aborted", "alert-danger");
            };
            reader.onerror = function (e) {
                alert.remove();
                showAlert("Error reading " + file.name, "alert-danger");
            };
            reader.readAsText(file);
        })(file);
    }
    $(event.target).replaceWith($(event.target).clone(true));
});

/* Support for storing settings in the browser local storage
 */
// Saved settings by name; empty when nothing (or nothing valid) is stored yet.
function readLocalSettings() {
    try {
        var settings = JSON.parse(localStorage.getItem("settings"));
        return settings && typeof settings == "object" ? settings : {};
    }
    catch (e) {
        return {};
    }
}

function showLoadSettingsFromLocalStorageModal() {
    "use strict";

    var names = Object.keys(readLocalSettings());
    if (names.length == 0) {
        showAlert("No settings stored locally yet.", "alert-danger");
        return;
    }
    miscViewModel.localStorageSettings(names);

    $('#load-local-storage-settings-modal').modal('show');
}

function loadSettingsLocalStorage() {
    var settings = readLocalSettings();
    try {
        fromJson(settings[miscViewModel.loadLocalStorageFilename()]);
    }
    catch (e) {
        showAlert("Unable to load " + miscViewModel.loadLocalStorageFilename() + ": " + e.message, "alert-danger");
    }
    $('#load-local-storage-settings-modal').modal('hide');
}

// False (with an alert) when the browser refuses to store the settings.
function writeLocalSettings(settings) {
    try {
        localStorage.setItem("settings", JSON.stringify(settings));
        return true;
    }
    catch (e) {
        showAlert("Browser storage is full or unavailable; save to a file instead.", "alert-danger");
        return false;
    }
}

function deleteSettingsLocalStorage() {
    var settings = readLocalSettings();
    delete settings[miscViewModel.loadLocalStorageFilename()];
    if (!writeLocalSettings(settings))
        return;
    $('#delete-local-storage-settings-modal').modal('hide');
    showAlert('Deleted "' + miscViewModel.loadLocalStorageFilename() + '" from browser local storage', "alert-info");
}

function saveSettingsLocalStorage(callback) {
    var settings = readLocalSettings();
    settings[miscViewModel.saveSettingsFilename()] = toJson();
    if (writeLocalSettings(settings))
        callback();
}

/* Support for storing settings and gcode in local files
 */
var saveFileTypes = {
    gcode: { description: "G-code", accept: { "text/plain": [".gcode", ".nc", ".ngc", ".gc", ".tap"] } },
    jscut: { description: "jsCAM settings", accept: { "application/json": [".jscut", ".json"] } },
    svg: { description: "SVG drawing", accept: { "image/svg+xml": [".svg"] } },
};

// Save text through the system "Save as" dialog where the browser offers it
// (File System Access API: Chrome, Edge), else as a browser download.
// Resolves to the chosen file name, or null when the user cancels.
function saveFile(text, suggestedName, kind) {
    var type = saveFileTypes[kind];
    var mime = Object.keys(type.accept)[0];
    if (typeof window.showSaveFilePicker != "function") {
        saveAs(new Blob([text], { type: mime }), suggestedName);
        return Promise.resolve(suggestedName);
    }
    return window.showSaveFilePicker({ id: "jscam-" + kind, suggestedName: suggestedName, types: [type] }).then(function (handle) {
        return handle.createWritable().then(function (stream) {
            return stream.write(text).then(function () { return stream.close(); });
        }).then(function () { return handle.name; });
    }).catch(function (e) {
        if (e && e.name == "AbortError")
            return null;
        showAlert("Could not save " + suggestedName + ": " + (e && e.message ? e.message : e), "alert-danger");
        return null;
    });
}

// Default G-code name: the first drawing's name until the user picks one.
function suggestedGcodeFilename() {
    var name = gcodeConversionViewModel.gcodeFilename();
    var files = svgFilesViewModel.files();
    if (name == "gcode.gcode" && files.length > 0)
        return String(files[0].name).replace(/\.svg$/i, "") + ".gcode";
    return name;
}

function saveGcodeLocalFile() {
    if (gcodeConversionViewModel.gcode() == "") {
        showAlert("Generate a toolpath first.", "alert-danger");
        return;
    }
    saveFile(gcodeConversionViewModel.gcode(), suggestedGcodeFilename(), "gcode").then(function (name) {
        if (name)
            gcodeConversionViewModel.gcodeFilename(name);
    });
}

function saveSettingsLocalFile() {
    saveFile(JSON.stringify(toJson()), miscViewModel.saveSettingsFilename(), "jscut").then(function (name) {
        if (name)
            miscViewModel.saveSettingsFilename(name);
    });
}

// Menu and modal buttons (no inline handlers, so the CSP can forbid inline script).
function hideModal(id) {
    return function () { $(id).modal('hide'); };
}
[
    ["#saveSettingsBrowser", function () { saveSettingsLocalStorage(hideModal('#save-settings-modal')); }],
    ["#saveSettingsFile", saveSettingsLocalFile],
    ["#deleteSettingsPrompt", function () {
        $('#load-local-storage-settings-modal').modal('hide');
        $('#delete-local-storage-settings-modal').modal('show');
    }],
    ["#loadSettingsBrowser", function () { loadSettingsLocalStorage(hideModal('#load-local-storage-settings-modal')); }],
    ["#deleteSettingsConfirm", deleteSettingsLocalStorage],
    ["#saveGcodeFile", saveGcodeLocalFile],
    ["#openSettingsBrowser", showLoadSettingsFromLocalStorageModal],
    ["#saveSettingsLink", showSaveSettingsModal],
    ["#makeAllMm", function () { makeAllSameUnit('mm'); }],
    ["#makeAllInch", function () { makeAllSameUnit('inch'); }],
].forEach(function (control) {
    $(control[0]).on("click", function (e) {
        e.preventDefault();
        control[1]();
    });
});

if (typeof options.preloadInBrowser == 'string' && options.preloadInBrowser.length > 0) {
    var settings = readLocalSettings();
    try {
        if (settings[options.preloadInBrowser])
            fromJson(settings[options.preloadInBrowser]);
    }
    catch (e) {
        showAlert("Unable to load " + options.preloadInBrowser + ": " + e.message, "alert-danger");
    }
}
