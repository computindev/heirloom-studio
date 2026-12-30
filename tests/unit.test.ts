import {test,expect} from 'vitest'
import {Schema as S} from 'effect'
import {Catalog,Draft} from '../src/schemas/contracts'
import {assemble,compile,edit} from '../src/server/editorial/bounds'
import {ducking,gain} from '../src/server/render/ffmpeg'
import {readdirSync,readFileSync} from 'node:fs'
const clips=['A','B'].map(clipId=>({clipId,sourceHash:clipId,frames:120,hasAudio:clipId==='B',proxyId:'p',keyframeIds:['1','2','3'],description:'',transcript:null,voice:null,laughter:null,emotionScore:null,visualQuality:null}))
const cat=S.decodeUnknownSync(Catalog)({version:1,projectId:'x',fps:30,targetFrames:180,clips})
const draft=assemble(cat)
const e=compile(draft,cat,1)
test('seis segundos y tres actos',()=>{
 expect(e.durationFrames).toBe(180)
 expect(e.acts.flat().map(c=>c.clipId)).toEqual(['A','B','A'])
 expect(()=>S.decodeUnknownSync(Draft)({acts:[[],...draft.acts.slice(1)]})).toThrow()
 expect(()=>S.decodeUnknownSync(Draft,{onExcessProperty:'error'})({...draft,extra:true})).toThrow()
})
test.each([{inFrame:-1},{outFrame:0},{outFrame:14},{outFrame:121},{outFrame:61},{clipId:'missing'},{outFrame:2.2},{keepOriginalAudio:true}])('validateClipBounds %j',patch=>{
 const bad=structuredClone(draft)
 Object.assign(bad.acts[0][0],patch)
 expect(()=>compile(bad,cat,1)).toThrow()
})
test('ganancia y señal audible',()=>{
 expect(gain).toBeCloseTo(.199526,6)
 expect(ducking(e,[false,true,false])).toEqual([{start:60,end:120}])
 expect(ducking(e,[])).toEqual([])
})
test('un recorte conserva el original y cambia la revisión',()=>{
 const next=edit(e,cat,{action:'edit',projectId:'x',commandId:'y',expectedRevision:1,cutId:'0-0',change:{op:'shorten',frames:15}})
 expect(next.durationFrames).toBe(165);expect(next.revision).toBe(2);expect(e.durationFrames).toBe(180)
})
test('frontera React y Effect',()=>{
 for(const file of readdirSync('src',{recursive:true,encoding:'utf8'}).filter(x=>x.endsWith('.tsx'))){
 expect(readFileSync('src/'+file,'utf8')).not.toMatch(/from ['"](effect|node:)/)
 }
})
