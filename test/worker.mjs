// Chrome --dump-dom can finish before a worker replies. Send the result back
// to a temporary loopback server after the real app has painted its recording.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { generateECG } from '../src/index.js';

function exercise(endpoint,reference) {
  let sent = 0, received = 0, first;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message',({data})=>{
        received++;
        first ??= data.ecg;
      });
    }
    postMessage(...args) { sent++; super.postMessage(...args); }
  };
  const el = s=>document.querySelector(s);
  const check = (v,message)=>{ if (!v) throw Error(message); };
  const ready = () => new Promise(resolve=>{
    const observer = new MutationObserver(done);
    function done() {
      if (!el('#btnPdf').disabled) { observer.disconnect(); resolve(); }
    }
    observer.observe(el('#btnPdf'),{attributes:true});
    done();
  });
  function change(selector,value) {
    el(selector).value=value;
    el(selector).dispatchEvent(new Event('change'));
  }
  async function verify() {
    await ready();
    check(received===1 && sent===1,'initial simulation fell back');
    for (const [lead,samples] of Object.entries(first.leads)) {
      check(samples instanceof Float32Array && samples.length===10000,'missing samples: '+lead);
      check(reference[lead].every((v,i)=>Math.abs(v-samples[i*500])<1e-6),'worker signal: '+lead);
    }
    change('[data-ui=gain]',5);
    el('#btnGen').click();
    check(sent===1 && el('#ecg').textContent.includes('5 mm/mV'),'display cache');
    change('#preset','af');
    check(el('#btnPdf').disabled && el('#saveCase').disabled,'pending export');
    change('#preset','epsilon-wave');
    change('[data-ui=gain]',20);
    el('#btnGen').click();
    await ready();
    check(sent===3 && received===2 && el('#ecg').textContent.includes('20 mm/mV'),'latest request wins');
    check(el('#ecg title').textContent.includes('Epsilon'),'stale title');
    change('#preset','af');
    el('#json').value='{';
    el('#json').dispatchEvent(new Event('input'));
    el('#btnApplyJson').click();
    check(!el('#ecg svg') && el('#btnPdf').disabled,'invalid edit');
    change('#preset','normal');
    await ready();
    check(el('#ecg title').textContent==='Normal sinus rhythm','worker recovery');
  }
  window.addEventListener('load',()=>verify().then(()=>'pass',e=>e.stack)
    .then(body=>fetch(endpoint,{method:'POST',mode:'no-cors',body})));
}

const reference = Object.fromEntries(Object.entries(generateECG({seed:7}).leads)
  .map(([lead,data])=>[lead,Array.from(data.filter((_,i)=>i%500===0))]));
const read = path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
for (const offline of [true,false]) {
  const tmp = mkdtempSync(join(tmpdir(),'ecg-worker-'));
  let finish;
  const result = new Promise(resolve=>{ finish=resolve; });
  const server = createServer((req,res)=>{
    if (req.method==='POST' && req.url==='/result') {
      let body='';
      req.on('data',chunk=>{ body+=chunk; });
      req.on('end',()=>{ res.end(); finish(body); });
    } else if (req.url==='/web/') {
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end(page);
    } else if (/^\/(?:web|src)\/[\w/-]+\.js$/.test(req.url)) {
      res.setHeader('Content-Type','text/javascript');
      res.end(read(req.url.slice(1)));
    } else { res.writeHead(404); res.end(); }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = read(offline?'dist/ecg-generator.html':'web/index.html').replace('<head>',()=>
    `<head><script>(${exercise})('${origin}/result',${JSON.stringify(reference)})</script>`);
  const file = join(tmp,'worker.html');
  writeFileSync(file,page);
  const chrome = process.env.CHROME_BIN || (process.platform==='win32'?'chrome.exe':'google-chrome');
  const proc = spawn(chrome,['--headless','--disable-gpu','--no-first-run',`--user-data-dir=${join(tmp,'profile')}`,
    offline?pathToFileURL(file).href:origin+'/web/'],{stdio:'ignore'});
  const timer = setTimeout(()=>finish('timeout waiting for worker'),30000);
  proc.once('exit',code=>finish('Chrome exited: '+code));
  try {
    assert.equal(await result,'pass');
    console.log(offline?'Offline worker passed':'Development module worker passed');
  } finally {
    clearTimeout(timer);
    server.close();
    if (proc.exitCode===null) {
      const exited=once(proc,'exit');
      proc.kill();
      await exited;
    }
    rmSync(tmp,{recursive:true,force:true,maxRetries:8});
  }
}
