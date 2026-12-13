// Copyright 2026 jsCAM contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Bundled, unmodified font files. See lib/fonts/*-LICENSE.txt.
// Each entry is [file name in lib/fonts, display name]; a pre-rendered
// preview sits next to each font as <file>.svg.
var jscamFonts = [
    ["DejaVuSans.ttf", "DejaVu Sans"],
    ["DejaVuSans-Bold.ttf", "DejaVu Sans Bold"],
    ["DejaVuSans-Oblique.ttf", "DejaVu Sans Oblique"],
    ["DejaVuSansCondensed.ttf", "DejaVu Sans Condensed"],
    ["DejaVuSerif.ttf", "DejaVu Serif"],
    ["DejaVuSerif-Bold.ttf", "DejaVu Serif Bold"],
    ["DejaVuSerif-Italic.ttf", "DejaVu Serif Italic"],
    ["DejaVuSansMono.ttf", "DejaVu Mono"],
    ["DejaVuSansMono-Bold.ttf", "DejaVu Mono Bold"],
    ["Lato-Regular.ttf", "Lato"],
    ["Lato-Bold.ttf", "Lato Bold"],
    ["Lato-Italic.ttf", "Lato Italic"],
    ["Lato-Light.ttf", "Lato Light"],
    ["Lato-Black.ttf", "Lato Black"],
    ["LiberationSans-Regular.ttf", "Liberation Sans"],
    ["LiberationSerif-Regular.ttf", "Liberation Serif"],
    ["LiberationMono-Regular.ttf", "Liberation Mono"],
    ["LiberationSansNarrow-Regular.ttf", "Liberation Sans Narrow"],
    ["NotoSans-Regular.ttf", "Noto Sans"],
    ["NotoSerif-Regular.ttf", "Noto Serif"],
    ["IBMPlexSans-Regular.ttf", "IBM Plex Sans"],
    ["IBMPlexSans-Bold.ttf", "IBM Plex Sans Bold"],
    ["IBMPlexSans-Italic.ttf", "IBM Plex Sans Italic"],
    ["IBMPlexSansCondensed-Regular.ttf", "IBM Plex Sans Condensed"],
    ["IBMPlexSerif-Regular.ttf", "IBM Plex Serif"],
    ["IBMPlexSerif-Bold.ttf", "IBM Plex Serif Bold"],
    ["IBMPlexSerif-Italic.ttf", "IBM Plex Serif Italic"],
    ["IBMPlexMono-Regular.ttf", "IBM Plex Mono"],
    ["IBMPlexMono-Bold.ttf", "IBM Plex Mono Bold"],
    ["IBMPlexMono-Italic.ttf", "IBM Plex Mono Italic"]
].map(function (entry) {
    return { id: entry[0], name: entry[1], url: "lib/fonts/" + entry[0], preview: "lib/fonts/" + entry[0] + ".svg" };
});
