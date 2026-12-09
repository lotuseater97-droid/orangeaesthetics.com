/* Opt-in dedicated fictional local SQLite workspace. Never open an arbitrary application database. */
import {DatabaseSync} from "node:sqlite";
import {existsSync,lstatSync,mkdirSync,readdirSync,openSync,closeSync,realpathSync,accessSync,constants} from "node:fs";
import {resolve,join,dirname} from "node:path";
import {DemoStore} from "./store.mjs";
import {ApprovedCatalog,demoSnapshot,demoCatalog} from "./approved-catalog.mjs";
const APP_ID=0x4f415258,FILE="synthetic-receptionist.sqlite";
function persistedSnapshot(db){
 const row=db.prepare("SELECT schema_version,catalog FROM oa_fixture_meta WHERE id=1").get();
 if(!row||row.schema_version!==1||typeof row.catalog!=="string"||row.catalog.length>20000)throw Error("Invalid synthetic state metadata");
 return {raw:row.catalog,snapshot:JSON.parse(row.catalog)}
}
// Read on the store's own connection, including inside its event transaction. Never fall back to older approved data.
function persistentCatalog(db){
 let cached=null,raw=null,lastVersion=0;
 const unavailable=new ApprovedCatalog({synthetic:true});
 function load(){
  const current=persistedSnapshot(db);
  if(current.raw===raw&&cached)return cached;
  const next=new ApprovedCatalog({synthetic:true,snapshot:current.snapshot});
  if(current.snapshot.version<=lastVersion)throw Error("Persisted catalog version regressed or changed without a new version");
  cached=next;raw=current.raw;lastVersion=current.snapshot.version;return cached
 }
 return {
  view(now){let c;try{c=load()}catch{c=unavailable}return c.view(now)},
  status(now){let c;try{c=load()}catch{c=unavailable}return c.status(now)},
  isCurrent(version,now){return Number.isSafeInteger(version)&&this.view(now).version===version}
 }
}
function publishPersistent(db,snapshot,now){
 const candidate=new ApprovedCatalog({synthetic:true,snapshot});
 if(candidate.status(now).status!=="current")throw Error("Import requires a currently effective approved synthetic snapshot");
 const serialized=JSON.stringify(snapshot);
 if(serialized.length>20000)throw Error("Synthetic snapshot too large");
 db.exec("BEGIN IMMEDIATE");
 try{
  const current=persistedSnapshot(db);new ApprovedCatalog({synthetic:true,snapshot:current.snapshot});
  if(snapshot.version===current.snapshot.version&&serialized===current.raw){db.exec("COMMIT");return {synthetic:true,version:snapshot.version,replayed:true,canceled:0}}
  if(snapshot.version<=current.snapshot.version)throw Error("Catalog version must increase");
  db.prepare("UPDATE oa_fixture_meta SET catalog=? WHERE id=1").run(serialized);
  const canceled=db.prepare("UPDATE sms_fixture_outbox SET status='SIMULATED_CANCELED',next_at=0 WHERE status IN ('SIMULATED_PENDING','SIMULATED_RETRY') AND content_version IS NOT NULL AND content_version<>?").run(snapshot.version);
  db.exec("COMMIT");return {synthetic:true,version:snapshot.version,canceled:Number(canceled.changes)}
 }catch(e){db.exec("ROLLBACK");throw e}
}
function readExistingSnapshot(path){
 const st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink())throw Error("Invalid synthetic state file");
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  if(db.prepare("PRAGMA application_id").get().application_id!==APP_ID)throw Error("Not an Orange Aesthetics synthetic state database");
  const {snapshot}=persistedSnapshot(db);new ApprovedCatalog({synthetic:true,snapshot});return snapshot
 }finally{db.close()}
}
// Preflight never creates directories, writes a database or refreshes catalog expiry.
export function inspectSyntheticState(stateDir){
 if(typeof stateDir!=="string"||!stateDir.trim())throw Error("Dedicated state directory required");
 const requested=resolve(stateDir);
 if(!existsSync(requested)){
  const parent=dirname(requested);if(!lstatSync(parent).isDirectory())throw Error("State parent directory required");
  accessSync(parent,constants.W_OK);return "new"
 }
 const st=lstatSync(requested);if(!st.isDirectory()||st.isSymbolicLink())throw Error("State path must be a dedicated directory");
 accessSync(requested,constants.W_OK);
 const path=join(realpathSync(requested),FILE);
 if(!existsSync(path)){if(readdirSync(requested).length)throw Error("New synthetic state directory must be empty");return "empty"}
 readExistingSnapshot(path);accessSync(path,constants.W_OK);return "existing"
}
export function openSyntheticStore({synthetic,stateDir=null,now=Date.now()}={}){
 if(synthetic!==true||!Number.isSafeInteger(now)||now<0)throw Error("Explicit synthetic local storage required");
 if(stateDir===null){const catalog=demoCatalog(now);return {store:new DemoStore(":memory:",catalog),catalog,persistent:false}}
 if(typeof stateDir!=="string"||!stateDir.trim())throw Error("Dedicated local state directory required");
 const requested=resolve(stateDir);
 if(!existsSync(requested))mkdirSync(requested,{mode:0o700});
 if(!lstatSync(requested).isDirectory()||lstatSync(requested).isSymbolicLink())throw Error("State path must be a dedicated directory");
 const root=realpathSync(requested),path=join(root,FILE);
 let snapshot;
 if(!existsSync(path)){
  if(readdirSync(root).length)throw Error("New synthetic state directory must be empty");
  const fd=openSync(path,"wx",0o600);closeSync(fd);
  const db=new DatabaseSync(path);
  try{
   snapshot=demoSnapshot(now);
   db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE; PRAGMA application_id="+APP_ID+"; CREATE TABLE oa_fixture_meta(id INTEGER PRIMARY KEY CHECK(id=1), schema_version INTEGER NOT NULL, catalog TEXT NOT NULL);");
   db.prepare("INSERT INTO oa_fixture_meta VALUES (1,1,?)").run(JSON.stringify(snapshot));db.exec("COMMIT");
  }finally{db.close()}
 }else{
  snapshot=readExistingSnapshot(path)
 }
 const initial=new ApprovedCatalog({synthetic:true,snapshot});
 const store=new DemoStore(path,initial);store.db.exec("PRAGMA synchronous=FULL;");
 const catalog=persistentCatalog(store.db);store.catalog=catalog;
 return {store,catalog,persistent:true,importCatalog:(snapshot,at=Date.now())=>publishPersistent(store.db,snapshot,at)}
}
