/* Explicit offline backup and restore of a dedicated fictional workspace. Never overwrite. */
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {lstatSync,realpathSync,mkdirSync,readFileSync,writeFileSync,chmodSync} from "node:fs";
import {resolve,join} from "node:path";
import {parseArgs} from "node:util";
import {pathToFileURL} from "node:url";
import {ApprovedCatalog} from "./approved-catalog.mjs";
const APP_ID=0x4f415258,STATE="synthetic-receptionist.sqlite",BACKUP="synthetic-backup.sqlite",MAX_BYTES=128*1024*1024;
function folder(path){
 if(typeof path!=="string"||!path.trim())throw Error("Explicit local folder required");
 const p=resolve(path),s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error("Dedicated directory required");return realpathSync(p)
}
function file(root,name,max=MAX_BYTES){
 const p=join(root,name),s=lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.size<1||s.size>max)throw Error("Invalid bounded synthetic file");return p
}
function sha(path){return createHash("sha256").update(readFileSync(path)).digest("hex")}
function verifiedDb(path){
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  if(db.prepare("PRAGMA application_id").get().application_id!==APP_ID)throw Error("Not an Orange Aesthetics synthetic database");
  const row=db.prepare("SELECT schema_version,catalog FROM oa_fixture_meta WHERE id=1").get();
  if(!row||row.schema_version!==1||typeof row.catalog!=="string"||row.catalog.length>20000)throw Error("Invalid synthetic metadata");
  new ApprovedCatalog({synthetic:true,snapshot:JSON.parse(row.catalog)});
  if(db.prepare("PRAGMA integrity_check").all().some(r=>Object.values(r)[0]!=="ok")||db.prepare("PRAGMA foreign_key_check").all().length)throw Error("Synthetic database integrity check failed");
  for(const name of ["sessions","events","requests","outbox","sms_consent","sms_fixture_contacts","sms_fixture_inbound","sms_fixture_outbox","sms_fixture_receipts"])if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name))throw Error("Incomplete synthetic database");
  return db
 }catch(e){db.close();throw e}
}
function newFolder(path){
 if(typeof path!=="string"||!path.trim())throw Error("Explicit new destination required");
 const target=resolve(path);mkdirSync(target,{mode:0o700});return folder(target)
}
function snapshot(db,target){
 // VACUUM INTO makes a consistent SQLite snapshot rather than copying a possibly hot database file.
 db.prepare("VACUUM INTO ?").run(target);
 if(process.platform!=="win32")chmodSync(target,0o600);
 const checked=verifiedDb(target);checked.close()
}
export function backupState({synthetic,source,destination}={}){
 if(synthetic!==true)throw Error("Explicit synthetic backup required");
 const input=file(folder(source),STATE),db=verifiedDb(input);
 try{
  const root=newFolder(destination),output=join(root,BACKUP);
  snapshot(db,output);
  const manifest={synthetic:true,format:1,sha256:sha(file(root,BACKUP)),bytes:lstatSync(output).size};
  writeFileSync(join(root,"manifest.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
  return {synthetic:true,destination:root,bytes:manifest.bytes,verified:true}
 }finally{db.close()}
}
export function restoreState({synthetic,source,destination}={}){
 if(synthetic!==true)throw Error("Explicit synthetic restore required");
 const root=folder(source),manifest=JSON.parse(readFileSync(file(root,"manifest.json",4096),"utf8")),input=file(root,BACKUP);
 if(manifest.synthetic!==true||manifest.format!==1||!(/^[a-f0-9]{64}$/).test(manifest.sha256??"")||manifest.bytes!==lstatSync(input).size||sha(input)!==manifest.sha256)throw Error("Backup checksum or format mismatch");
 const db=verifiedDb(input);
 try{
  const target=newFolder(destination),output=join(target,STATE);snapshot(db,output);
  return {synthetic:true,destination:target,verified:true,isolatedRestore:true}
 }finally{db.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
 const {values,positionals}=parseArgs({strict:true,allowPositionals:true,options:{synthetic:{type:"boolean"},source:{type:"string"},destination:{type:"string"}}});
 if(positionals.length!==1||!["backup","restore"].includes(positionals[0]))throw Error("Usage: node state-backup.mjs backup|restore --synthetic --source <folder> --destination <new-folder>");
 const fn=positionals[0]==="backup"?backupState:restoreState;console.log(JSON.stringify(fn(values),null,2))
 }catch(e){console.error(e.message);process.exitCode=1}
}
