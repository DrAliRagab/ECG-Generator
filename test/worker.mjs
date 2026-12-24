// Chrome --dump-dom can finish before a worker replies. Send the result back
// to a temporary loopback server after the real app has painted its recording.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { generateECG } from '../src/index.js';

function exercise(endpoint,reference) {
  let sent = 0, received = 0, first, latest;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message',({data})=>{
        received++;
        first ??= data.ecg;
        latest=data.ecg;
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
  async function checkExports(ecg) {
    // Capture actual anchor downloads, including the asynchronous canvas Blob.
    const original=HTMLAnchorElement.prototype.click;
    const clock=Date;
    let resolveDownload;
    HTMLAnchorElement.prototype.click=function() {
      if (!this.download) return original.call(this);
      resolveDownload(fetch(this.href).then(response=>response.blob()));
    };
    const download=selector=>new Promise(resolve=>{
      resolveDownload=resolve;
      el(selector).click();
    });
    // Report and direct PDF should agree even if the calls span a second.
    window.Date=class extends clock {
      constructor(...args) { super(...(args.length ? args : [1700000000000])); }
    };
    try {
      const svg=await (await download('#btnSvg')).text();
      const drawing=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
      const points=node=>[...node.querySelectorAll('polyline')].map(p=>p.getAttribute('points')).join(';');
      check(points(drawing)===points(el('#ecg svg')) && points(drawing).length>1000,'editor and downloaded SVG differ');
      const [w,h]=['width','height'].map(k=>Number(drawing.getAttribute(k).replace(/mm$/,'')));
      check(drawing.getAttribute('viewBox')===`0 0 ${w} ${h}`,'SVG physical dimensions');
      const pulse=drawing.querySelector('polyline').points;
      check(pulse[1].y-pulse[2].y===5 && pulse[3].x-pulse[2].x===10,'5 mm/mV and 50 mm/s calibration');
      const png=await download('#btnPng');
      check(png.type==='image/png','PNG MIME');
      const bitmap=await createImageBitmap(png);
      check(bitmap.width===w*8 && bitmap.height===h*8,'PNG pixel dimensions');
      const canvas=document.createElement('canvas');
      canvas.width=bitmap.width; canvas.height=bitmap.height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      const pixels=image=>{
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0);
        return ctx.getImageData(0,0,canvas.width,canvas.height).data;
      };
      const image=new Image();
      drawing.setAttribute('width',canvas.width);
      drawing.setAttribute('height',canvas.height);
      image.src=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(drawing)],{type:'image/svg+xml'}));
      await image.decode();
      const expected=pixels(image),actual=pixels(bitmap);
      URL.revokeObjectURL(image.src);
      bitmap.close();
      check(actual.every((v,i)=>v===expected[i]),'PNG differs from downloaded SVG raster');
      el('#pdfScale').value='actual';
      el('#reviewSheet').checked=true;
      const link=el('#btnOpen');
      link.addEventListener('click',e=>e.preventDefault(),{once:true});
      link.click();
      const html=await (await fetch(link.href)).text();
      const report=new DOMParser().parseFromString(html,'text/html');
      check(!report.querySelector('script[src],link[href],img[src],iframe'),'external report resources');
      check(points(report.querySelector('#rhSvgFull').content)===points(drawing),'report SVG differs');
      const values=[...report.querySelectorAll('.chips b')].map(n=>n.textContent);
      check(['ventricularRate','pr','qrs','qt','qtc','qrsAxis'].every((k,i)=>
        values[i]===String(ecg.measurements[k]??'—')),'incorrect report measurements');
      check(report.querySelector('h1').textContent==='Custom ECG' && !html.includes('Normal sinus rhythm'),'stale diagnosis');
      const pdf=atob(report.querySelector('#rhPdfData').content.textContent);
      const bytes=new Uint8Array(await (await download('#btnPdf')).arrayBuffer());
      check(pdf.length===bytes.length && bytes.every((v,i)=>v===pdf.charCodeAt(i)),'embedded and direct PDF differ');
      check(pdf.includes('custom · seed 21') && pdf.includes(`(${values[0]} bpm)`) && pdf.includes('/AcroForm'),'PDF case or measurements');
      const scale=pdf.match(/([\d.]+) 0 0 -([\d.]+) [-\d.]+ [-\d.]+ cm \/Tracing Do/);
      check(scale && scale[1]===scale[2] && Math.abs(scale[1]*25.4-72)<1e-6,'PDF points/mm');
      const pages=[...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
      check(pages.length>=4 && pages.every(([,x,y])=>Math.abs(x*25.4/72-297)<.01 &&
        Math.abs(y*25.4/72-210)<.01),'tiled A4 dimensions');
      return report.querySelector('pre').textContent;
    } finally {
      HTMLAnchorElement.prototype.click=original;
      window.Date=clock;
    }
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
    const apply=async text=>{
      el('#json').value=text;
      el('#json').dispatchEvent(new Event('input'));
      el('#btnApplyJson').click();
      await ready();
    };
    await apply(JSON.stringify({seed:21,rhythm:{atrial:{rate:93},av:{pr:240}}}));
    change('[data-ui=speed]',50);
    change('[data-ui=gain]',5);
    el('#btnGen').click();
    const snapshot=el('#ecg svg').innerHTML;
    check(latest.seed===21 && latest.measurements.pr===240,'worker missed JSON edit');
    const json=await checkExports(latest);
    check(JSON.parse(json).rhythm.av.pr===240,'missing custom PR');
    change('#preset','normal');
    await ready();
    await apply(json);
    check(el('#ecg svg').textContent.includes('240') && el('#ecg svg').innerHTML!==snapshot,'JSON replay at reset scale');
    change('[data-ui=speed]',50);
    change('[data-ui=gain]',5);
    el('#btnGen').click();
    check(el('#ecg svg').innerHTML===snapshot,'worker report round trip');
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
    // Chrome helpers can still write profile files after the main process exits.
    // Async removal rescans the directory on ENOTEMPTY instead of retrying rmdir alone.
    await rm(tmp,{recursive:true,force:true,maxRetries:8});
  }
}
