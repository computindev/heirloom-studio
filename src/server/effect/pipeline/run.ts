import {mkdirSync,mkdtempSync,readdirSync,rmSync,copyFileSync,renameSync,existsSync} from 'node:fs'
import {join,extname} from 'node:path'
import {Effect,Schema as S} from 'effect'
import {Catalog,Edl,QaReport,RenderPlan} from '../../../schemas/contracts'
import type {Project} from '../../../schemas/commands'
import {artifact,folder,sourcePaths,update} from '../../jobs/db'
import {MediaProbeLive,fingerprint,WorkspaceStorageLive} from '../../media/ingest'
import {MediaProbe,RenderEngine,WorkspaceStorage} from '../services'
import {ff,probe} from '../../media/process'
import {assemble,compile,validate,hash} from '../../editorial/bounds'
import {FfmpegEngineLive,verify} from '../../render/ffmpeg'

export async function processJob(p:Project,stop=new AbortController()){
 const start=Date.now()
 const stage=(name:string,progress:number,checkpoint=false)=>{
 p.run.stage=name;p.run.progress=progress
 if(!update(p,undefined,checkpoint))stop.abort()
 stop.signal.throwIfAborted()
 }
 const timer=setInterval(()=>{if(!update(p))stop.abort()},800)
 const work=Effect.gen(function*(){
 const tmp=yield* Effect.acquireRelease(Effect.sync(()=>{
 mkdirSync(artifact(p,''),{recursive:true});return mkdtempSync(join(folder(p),'tmp-'))
 }),path=>Effect.sync(()=>rmSync(path,{recursive:true,force:true})))
 const {dir,music}=sourcePaths(p)
 const musicId=(yield* Effect.promise(s=>fingerprint(music,s)))+extname(music).toLowerCase()
 if(!existsSync(artifact(p,musicId))){
 copyFileSync(music,join(tmp,musicId));renameSync(join(tmp,musicId),artifact(p,musicId))
 }
 const track=yield* Effect.promise(s=>probe(artifact(p,musicId),s))
 if(!track.audio||!Number.isFinite(track.seconds))throw Error('Pista incompatible.')
 p.musicFrames=Math.round(track.seconds*30)
 if(!p.catalog){
 stage('Preparando clips',5)
 const files=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isFile()&&/\.(mp4|m4v|mov|webm|mkv)$/i.test(x.name)).map(x=>x.name).sort()
 if(!files.length||files.length>30)throw Error('Elige una carpeta con 1 a 30 vídeos.')
 p.excluded=[]
 let done=0
 const assets=yield* Effect.gen(function*(){
 const probeService=yield* MediaProbe
 return yield* Effect.forEach(files,name=>probeService.ingest(name).pipe(Effect.catchTag('IngestError',e=>{p.excluded.push(name+' · '+e.reason);return Effect.succeed(null)}),Effect.tap(()=>Effect.sync(()=>stage('Preparando clips',5+Math.round(35*++done/files.length))))),{concurrency:2})
 }).pipe(Effect.provide(MediaProbeLive(p,dir,tmp)))
 const clips=assets.flatMap((a,i)=>a&&assets.findIndex(b=>b?.clipId===a.clipId)===i?[{clipId:a.clipId,sourceHash:a.sourceHash,frames:a.frames,hasAudio:!!a.wavId,proxyId:a.proxyId,keyframeIds:a.keyframeIds,description:files[i],transcript:null,voice:null,laughter:null,emotionScore:null,visualQuality:null}]:[])
 if(!clips.length)throw Error('No hay clips utilizables de al menos 1,5 s.')
 p.catalog=S.decodeUnknownSync(Catalog)({version:1,projectId:p.id,fps:30,targetFrames:p.targetFrames,clips})
 }
 const cat=S.decodeUnknownSync(Catalog)(p.catalog)
 if(!p.edl)p.edl=compile(assemble(cat),cat,p.revision,false)
 const edl=validate(S.decodeUnknownSync(Edl)(p.edl),cat)
 if(edl.durationFrames>p.musicFrames)throw Error('La música dura '+(p.musicFrames/30).toFixed(1)+' s. Elige una duración menor.')
 stage('Revisando encuadres',45,true)
 const plan=S.decodeUnknownSync(RenderPlan)({edl,musicId,mixId:hash([musicId,edl.acts]),width:1920,height:1080,sources:cat.clips.map(x=>({clipId:x.clipId,sourceId:x.clipId+'.mov'}))})
 const id=yield* Effect.gen(function*(){
 const engine=yield* RenderEngine
 const checks=[]
 let t=0
 for(const x of edl.acts.flat()){
 const n=x.outFrame-x.inFrame
 for(const frame of [t,t+Math.floor(n/2),t+n-1]){
 const stillId=yield* engine.still(plan,frame)
 checks.push({cutId:x.cutId,frame,stillId,status:'pass',reason:'Fotograma generado'})
 }
 t+=n
 }
 p.qa=S.decodeUnknownSync(QaReport)({version:1,revision:p.revision,engine:'ffmpeg',adjusted:false,checks,final:null})
 stage('Exportando MP4',70,true)
 return yield* engine.render(plan)
 }).pipe(Effect.provide(FfmpegEngineLive(p,tmp)))
 stage('Verificando salida',92)
 const path=yield* Effect.gen(function*(){return yield* (yield* WorkspaceStorage).localFile(id)}).pipe(Effect.provide(WorkspaceStorageLive(p)))
 const final=yield* Effect.promise(s=>verify(path,edl.durationFrames,s))
 p.qa=S.decodeUnknownSync(QaReport)({...p.qa,final})
 if(!final.passed)throw Error('La exportación no supera el control técnico.')
 p.output={id,frames:final.frames,revision:p.revision}
 })
 try{
 await Effect.runPromise(Effect.scoped(work),{signal:stop.signal})
 p.run.elapsed=Date.now()-start;p.run.stage='Listo';p.run.progress=100;update(p,'succeeded')
 }catch(e){
 if(process.env.DEBUG_MEDIA)console.error(e)
 if(stop.signal.aborted)return
 const reason=e instanceof Error&&'reason'in e?String(e.reason):e instanceof Error?e.message:''
 p.run.error=reason.length<180&&!reason.includes('/')?reason:'No se pudo completar la etapa.'
 update(p,'failed')
 }finally{clearInterval(timer)}
}
