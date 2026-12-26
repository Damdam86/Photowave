// Essai de bout en bout : VRAI client PhotoWave ↔ VRAI Worker GeneArt (dans un serveur HTTP local), D1 = SQLite réel.
// Nécessite le dépôt GeneArt déjà construit (npm run build) : GENEAI_DIR=../geneAI node scripts/e2e-geneart.mjs
// Ne couvre ni Electron (ouverture du navigateur, chiffrement du jeton), ni la page /connect dans un vrai navigateur.
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),PW=path.resolve(here,'..'),GA=path.resolve(process.env.GENEAI_DIR||path.join(PW,'..','geneAI'));
process.chdir(GA); // le faux D1 de GeneArt lit ses migrations dans ./drizzle
import http from 'node:http';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(path.join(PW,'package.json'));
const {D1,Bucket}=await import(pathToFileURL(path.join(GA,'tests/support/database.mjs')));
const handler=(await import(pathToFileURL(path.join(GA,'dist/server/index.js')))).default;
const Database=require('better-sqlite3');
const {migrate}=require(path.join(PW,'migrations.cjs'));
const createGenealogy=require(path.join(PW,'genealogy.cjs'));
const {createClient,createTokenStore}=require(path.join(PW,'geneart/geneartClient.cjs'));
const createService=require(path.join(PW,'geneart/service.cjs'));

const env={DB:new D1(),ORDERS:new Bucket()};
const server=http.createServer(async(req,res)=>{
 const chunks=[];for await(const c of req)chunks.push(c);
 const origin=`http://127.0.0.1:${server.address().port}`;env.PUBLIC_SITE_URL=origin;
 const headers=new Headers();for(const [k,v] of Object.entries(req.headers))headers.set(k,String(v));
 const body=chunks.length?Buffer.concat(chunks):undefined;
 const r=await handler.fetch(new Request(origin+req.url,{method:req.method,headers,...(body&&!['GET','HEAD'].includes(req.method)?{body}:{})}),env,{});
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;

// Arbre local
const db=new Database(':memory:');db.pragma('foreign_keys = ON');
db.exec(`CREATE TABLE albums (id INTEGER PRIMARY KEY, name TEXT, path TEXT UNIQUE, created_at INTEGER DEFAULT 0, last_scan INTEGER DEFAULT 0, total INTEGER DEFAULT 0);
CREATE TABLE afiles (id INTEGER PRIMARY KEY, album_id INTEGER, name TEXT, path TEXT UNIQUE, size INTEGER, file_type TEXT, width INTEGER, height INTEGER, taken_date INTEGER, modified_at INTEGER, is_favorite INTEGER DEFAULT 0, rating INTEGER DEFAULT 0, comments TEXT, location TEXT, gps_lat REAL, gps_lon REAL, e_make TEXT, e_model TEXT, e_lens TEXT, face_tags TEXT);`);
migrate(db);const g=createGenealogy(db);
const mk=(n,s,y,extra={})=>g.createPerson({name:n,gender:s,birth_date:y,...extra}).id;
const lea=mk('Léa Durand','F','12 juin 1990'),paul=mk('Paul Durand','M','1960'),anne=mk('Anne Martin','F','1962'),louis=mk('Louis Durand','M','1930',{death_date:'2015'});
g.addParent(paul,lea);g.addParent(anne,lea);g.addParent(louis,paul);
db.prepare("INSERT INTO albums (id,name,path) VALUES (1,'a','/a')").run();
db.prepare("INSERT INTO afiles (id,album_id,name,path,width,height) VALUES (1,1,'a.jpg','/a/a.jpg',4000,3000)").run();
db.prepare("INSERT INTO faces (id,file_id,x,y,w,h,score,quality,person_id,status,model) VALUES ('f1',1,.2,.2,.1,.1,.9,.9,?, 'confirmed','m')").run(lea);

const store=createTokenStore({file:'/tmp/none',safeStorage:null});
const client=createClient({baseUrl:origin,tokenStore:store});
const service=createService({db,gen:g,client,makePortrait:async()=>({bytes:Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(900,5)]),mime:'image/jpeg',width:512,height:512})});

// 1. Appairage
const pair=await client.startPairing();console.log('code',pair.userCode);
const approve=await fetch(origin+'/api/connect/approve',{method:'POST',headers:{origin,'content-type':'application/json','oai-authenticated-user-id':'alice'},body:JSON.stringify({code:pair.userCode,approve:true})});
assert.equal(approve.status,200);
assert.deepEqual(await client.pollPairing(pair.deviceCode),{status:'approved'});
assert.deepEqual(await client.me(),{connected:true,scopes:['projects','orders:read']});

// 2. Aperçu puis envoi avec portrait
const opts={rootId:lea,generations:3,withPortraits:true,livingNames:'full',livingDates:true};
const pv=service.preview(opts);console.log('aperçu',JSON.stringify(pv.summary));
const steps=[];const r=await service.send(opts,{onProgress:p=>steps.push(p.step)});
console.log('envoi',JSON.stringify({...r,summary:undefined}),steps.join('>'));
assert.equal(r.uploaded,1);assert.deepEqual(r.failed,[]);

// 3. Ce que GeneArt a reçu
const creation=await (await fetch(r.editUrl.replace('/?creation=','/api/account/creations/').replace('#atelier',''),{headers:{'oai-authenticated-user-id':'alice'}})).json();
const people=creation.data.states[0].people.slice(0,4).map(p=>[p.first,p.last,p.birth,p.death].join('|'));console.log('cases',people);
assert.deepEqual(people,['Léa|Durand|1990|','Paul|Durand|1960|','Anne|Martin|1962|','Louis|Durand|1930|2015']);
const projects=await client.listProjects();assert.equal(projects.projects[0].media[0].stored,true);console.log('projets',projects.projects.length,'portrait stocké:',projects.projects[0].media[0].stored);
console.log('commandes',JSON.stringify(await client.listOrders()));
await client.deleteProject(r.projectId);assert.equal((await client.listProjects()).projects.length,0);
await client.disconnect();assert.equal(client.isConnected(),false);
console.log('✔ de bout en bout');server.close();
