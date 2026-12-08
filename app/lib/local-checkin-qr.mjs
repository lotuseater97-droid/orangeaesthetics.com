// Node-only QR encoder for the disposable check-in flow. Never encode identity, URLs or clinical data.
import {createRequire} from 'node:module';
import {isWellFormedToken} from './qr-token.mjs';
const require=createRequire(import.meta.url);
const dependency=require('qrcode-generator');
const encoder=typeof dependency==='function'?dependency:dependency.default;
if(typeof encoder!=='function')throw Error('QR encoder unavailable');
export function encodeCheckinQr(token){
 if(!isWellFormedToken(token))throw TypeError('Invalid check-in credential');
 const qr=encoder(4,'M');
 qr.addData(token,'Byte');qr.make();
 const n=qr.getModuleCount();
 if(n!==33)throw Error('Unexpected check-in QR dimensions');
 return Array.from({length:n},(_,row)=>Array.from({length:n},(_,col)=>qr.isDark(row,col)?'1':'0').join(''));
}
