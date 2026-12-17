import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const sha=data=>createHash('sha256').update(data).digest('hex');
export const hash=value=>sha(JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v));
export const fileHash=path=>sha(readFileSync(path));
