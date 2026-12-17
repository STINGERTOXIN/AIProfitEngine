// Local SQLite model only. No Cloudflare bindings or real transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const source = `
const {parentPort,workerData:d}=require('node:worker_threads');
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(d.path);
db.exec('PRAGMA busy_timeout=5000');
const gate=new Int32Array(d.gate);
parentPort.postMessage({ready:true});
if(Atomics.wait(gate,0,0,10000)==='timed-out') throw Error('gate timeout');
try {
  db.exec('BEGIN IMMEDIATE');
  const won=db.prepare("INSERT INTO claim VALUES (?,?) ON CONFLICT(app) DO NOTHING").run(d.app,d.owner).changes;
  if(won) db.prepare('INSERT INTO intent VALUES (?,?)').run(d.app,d.owner);
  db.exec('COMMIT');
  parentPort.postMessage({won,owner:d.owner});
} finally {db.close();}
`;
for(const distinct of [false,true]) test('parallel writers distinct='+distinct,{timeout:30000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ape-parallel-'));
  const path=join(dir,'model.db');
  const db=new DatabaseSync(path);
  const workers=[];
  t.after(async()=>{await Promise.all(workers.map(w=>w.terminate()));db.close();rmSync(dir,{recursive:true,force:true});});
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE claim(app INTEGER PRIMARY KEY,owner TEXT NOT NULL); CREATE TABLE intent(app INTEGER PRIMARY KEY,owner TEXT NOT NULL);');
  const gate=new SharedArrayBuffer(4);
  let ready=0;
  const results=await Promise.all(['legacy','recovery'].map((owner,i)=>new Promise((resolve,reject)=>{
    const w=new Worker(source,{eval:true,workerData:{path,gate,owner,app:distinct?i+1:1}});
    workers.push(w);
    w.on('error',reject);
    w.on('exit',code=>{if(code!==0)reject(Error('worker exit '+code));});
    w.on('message',m=>{
      if(m.ready){if(++ready===2){const a=new Int32Array(gate);Atomics.store(a,0,1);Atomics.notify(a,0);}}
      else resolve(m);
    });
  })));
  assert.equal(results.reduce((n,r)=>n+r.won,0),distinct?2:1);
  const claims=db.prepare('SELECT * FROM claim ORDER BY app').all();
  const intents=db.prepare('SELECT * FROM intent ORDER BY app').all();
  assert.deepEqual(claims,intents);
  assert.equal(claims.length,distinct?2:1);
  for(const r of results.filter(r=>r.won)) assert.ok(claims.some(c=>c.owner===r.owner));
});
