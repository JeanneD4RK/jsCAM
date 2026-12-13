// Headless browser smoke test for jsCAM. No npm packages: uses Node >= 22
// (global fetch/WebSocket) and a local Chrome/Chromium.
//
// Usage (from the jsCAM repo root):
//   python3 -m http.server 8765 --bind 127.0.0.1 &
//   node tests/browser/smoke.mjs http://127.0.0.1:8765
// Env: CHROME=/path/to/chrome (default google-chrome); SMOKE_VPOCKET=1 also
// checks V Pocket (needs a built js/cam-cpp.js).
// Exit 0 = all checks passed, no page errors.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = (process.argv[2] || 'http://127.0.0.1:8765').replace(/\/$/, '');
const chromeBin = process.env.CHROME || 'google-chrome';
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'jscam-smoke-'));
const chrome = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
function cleanup() { try { chrome.kill('SIGKILL'); } catch (e) {} try { rmSync(profile, { recursive: true, force: true }); } catch (e) {} }

async function main() {
    let version;
    for (let i = 0; i < 50 && !version; ++i) {
        try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch (e) { await sleep(200); }
    }
    if (!version) throw new Error('Chrome did not start');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let nextId = 1;
    const pending = new Map();
    const errors = [];
    let loaded = false;
    ws.onmessage = ev => {
        const msg = JSON.parse(ev.data);
        if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
        if (msg.method === 'Page.loadEventFired') loaded = true;
        if (msg.method === 'Runtime.exceptionThrown')
            errors.push('exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
        if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'log' && /^xss bits/.test(msg.params.args[0]?.value || ''))
            console.log('INFO ' + msg.params.args[0].value);
        if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
            errors.push('console.error: ' + msg.params.args.map(a => a.value ?? a.description).join(' '));
        if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error' && !/WebGL/.test(msg.params.entry.text) && !/favicon\.ico/.test(msg.params.entry.url || ''))
            errors.push('log: ' + msg.params.entry.text + (msg.params.entry.url ? ' (' + msg.params.entry.url + ')' : ''));
    };
    const send = (method, params = {}) => new Promise(res => { const id = nextId++; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
    await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
    await send('Page.navigate', { url: base + '/jscut.html' });
    for (let i = 0; i < 100 && !loaded; ++i) await sleep(100);
    if (!loaded) throw new Error('jscut.html did not load');
    await sleep(1500);

    const script = `(async () => {
        const out = {};
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm" viewBox="0 0 20 10">' +
            '<rect x="1" y="1" width="8" height="8" fill="#ff0000"/><path d="M12 1 L19 1 L19 9 L12 9 Z" fill="#0000ff"/></svg>';
        out.svgLoaded = loadSvg(null, 'smoke.svg', svg) === true && svgFilesViewModel.files().length === 1;
        selectionViewModel.selectAllInGroup(svgFilesViewModel.files()[0].element);
        out.selected = selectionViewModel.selNumSelected() === 2;
        operationsViewModel.addOperation();
        const op = operationsViewModel.operations()[0];
        op.camOp('Laser Cut'); op.generateToolPath();
        const laser = gcodeConversionViewModel.gcode();
        out.laserGcode = /M4 S0/.test(laser) && /M5 S0/.test(laser) && /M2\\s*$/.test(laser) && !/Z/.test(laser.replace(/;.*$/gm, ''));
        op.camOp('Pocket'); op.generateToolPath();
        const mill = gcodeConversionViewModel.gcode();
        out.millGcode = /G1 Z/.test(mill) && /M2\\s*$/.test(mill);
        if (${process.env.SMOKE_VPOCKET === '1'}) {
            // Requires a built js/cam-cpp.js (make).
            toolModel.angle(60); op.camOp('V Pocket');
            for (let i = 0; i < 150 && !miscViewModel.loadedCamCpp() && !miscViewModel.camCppError(); ++i)
                await new Promise(r => setTimeout(r, 100));
            if (miscViewModel.loadedCamCpp()) op.generateToolPath();
            out.vPocket = miscViewModel.loadedCamCpp() && op.toolPaths().length > 0 && /G1 X[^\\n]* Z/.test(gcodeConversionViewModel.gcode());
            op.camOp('Pocket'); toolModel.angle(180);
        }
        fromJson(JSON.parse(JSON.stringify(toJson())));
        out.settingsRoundTrip = svgFilesViewModel.files().length === 1 && operationsViewModel.operations().length === 1;
        // Hostile SVG: every vector below executed script with the original sanitizer.
        window.__xss = 0;
        const evil = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20">' +
            '<a href="jav&#x09;ascript:void(window.__xss|=1)"><rect id="xss1" x="0" width="20" height="20"/></a>' +
            '<a><set attributeName="href" to="javascript:void(window.__xss|=2)"/><rect id="xss2" x="25" width="20" height="20"/></a>' +
            '<rect id="xss3" x="50" width="20" height="20" data-toggle="collapse" data-target="&lt;img src=x onerror=window.__xss|=4&gt;"/>' +
            '<image href="http://127.0.0.1:9/beacon.png" width="1" height="1"/>' +
            '<desc><img src="http://127.0.0.1:9/desc.png"></desc></svg>';
        try { loadSvg(null, 'evil.svg', evil); } catch (e) {}
        ['xss1', 'xss2', 'xss3'].forEach(id => { const el = document.getElementById(id); if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); });
        await new Promise(r => setTimeout(r, 800));
        out.noScriptFromSvg = window.__xss === 0;
        if (window.__xss) console.log('xss bits (1=tab-href, 2=<set>, 4=bootstrap data-api): ' + window.__xss);
        out.noExternalHref = !document.querySelector('#MainSvg [href^="http"]');
        // HTML parsed inside <desc> (img, meta refresh...) never reaches the page.
        out.noHtmlInSvg = !document.querySelector('#MainSvg desc *');
        // Illustrator-style <style>: rules move inline, nothing reaches the page; ids never shadow controls.
        const probe = document.body.appendChild(document.createElement('span'));
        probe.className = 'st0';
        const styled = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>.st0{fill:#00ff00} ' +
            'body{background-color:rgb(1, 2, 3)}</style><rect id="saveGcodeFile" class="st0" width="5" height="5"/></svg>';
        loadSvg(null, 'styled.svg', styled);
        const rect = svgFilesViewModel.files().slice(-1)[0].element.node.querySelector('rect');
        out.styleInlined = getComputedStyle(rect).fill === 'rgb(0, 255, 0)' && !document.querySelector('#MainSvg style');
        out.styleNotPageWide = getComputedStyle(probe).fill !== 'rgb(0, 255, 0)' &&
            getComputedStyle(document.body).backgroundColor !== 'rgb(1, 2, 3)';
        out.svgIdsNotHijacking = !document.getElementById('saveGcodeFile').closest('#MainSvg');
        probe.remove();
        return out;
    })()`;
    const res = await send('Runtime.evaluate', { expression: script, awaitPromise: true, returnByValue: true });
    await sleep(300);
    ws.close();
    const checks = res.result?.result?.value;
    if (!checks) throw new Error('evaluation failed: ' + JSON.stringify(res.result?.exceptionDetails || res));
    let ok = errors.length === 0;
    for (const [name, pass] of Object.entries(checks)) { console.log((pass ? 'PASS ' : 'FAIL ') + name); ok = ok && pass; }
    for (const e of errors) console.log('ERROR ' + e);
    console.log(ok ? 'SMOKE OK' : 'SMOKE FAILED');
    return ok;
}

main().then(ok => { cleanup(); process.exit(ok ? 0 : 1); }, e => { console.error(e); cleanup(); process.exit(2); });
