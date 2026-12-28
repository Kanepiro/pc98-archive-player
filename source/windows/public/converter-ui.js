import {AAConverter,isAA,aaEngine,validateAA} from './aa5.js';
import {describeMode,setConversionAction,setCellOptions,setupModeGuide,showSource} from './converter-presentation.js';
import {shiftGrid} from './tsl-shift-grid.js';
import {shiftEngine} from './shift-state.js';
import {paintGrid,paintEngine,isContourMode,usesDotPalette} from './paint-format.js';
import {outputPreset,presetGrid} from './tsl-output-presets.js';
import {mode4Grid,mode4Engine,mode4Cell,isMode4Grid} from './tsl-mode4.js';
import {formatSeconds} from './tsl-time.js';
import {convertVideo} from './video-to-tsl.js';
import {exportFaithfulNativeMp4} from './pc-boost.js';
import {analyzeVideoTone} from './tsl-auto-settings.js';
import {tslName,pc98GridFromPixels} from './tsl-converter-core.js';
import {fileIdentity,readCheckpointSummary} from './tsl-checkpoint.js';
import {exportTslInWorker} from './tsl-export-controller.js';
export function setupConverter({openPreview,stopPlayback,isExporting,enterImmersive}) {
 const $=id=>document.getElementById(id);
 setupModeGuide($('video-style'),$('mode-guide'));
 const mp4Choice=$('video-direct-mp4');
 let mp4Requested=false;
 function resetMp4Choice(){
  mp4Requested=false;
  mp4Choice.checked=false;
 }
 resetMp4Choice();
 window.addEventListener('pageshow',resetMp4Choice);
 window.addEventListener('pagehide',resetMp4Choice);
 mp4Choice.addEventListener('change',event=>{
  if(event.isTrusted)mp4Requested=mp4Choice.checked;
 });
 const isPC=true;
 const pcLocal=['127.0.0.1','localhost'].includes(location.hostname);
 $('pc-boost-setting').hidden=true;
 $('video-pc-boost').checked=true;
 // A deliberate setting change takes precedence over a saved checkpoint.
 // Automatic restores do not emit input/change events.
 function markAdjustment(e){
  if(!e.target.closest('fieldset')||e.target===mp4Choice||e.target.id==='video-pc-boost')return;
  userAdjustedSettings=true;
  setConversionAction('変換');
  if(!controller){checkpoint('');if(selected)$('converter-status').textContent='設定を確認して「変換」を押してください。';}
 }
 $('converter-options').addEventListener('input',markAdjustment);
 $('converter-options').addEventListener('change',markAdjustment);
 function checkpoint(message){
  const note=$('checkpoint-note');
  note.textContent=message;note.hidden=!message;
 }
 function progress(done,total){
  const bar=$('tsl-progress');
  if(Number.isFinite(done)&&total>0){bar.max=total;bar.value=done;}
  else bar.removeAttribute('value');
 }
 let controller=null,tuningController=null,result=null,downloadUrl=null,directMp4Url=null,selected=null,selectSerial=0,userAdjustedSettings=false;
 let ordinaryPixelValue='24',lastStyle=$('video-style').value;
 let ordinaryFontRenderValue=$('video-font-render').value;
 let sourceDimensions=null,sourceSizeError=null,sourceSizePromise=null;
 async function probeVideoDimensions(file){
  const v=document.createElement('video'),url=URL.createObjectURL(file);
  v.muted=true;v.preload='metadata';v.playsInline=true;
  try{
   return await new Promise((resolve,reject)=>{
    const leave=event=>{if(!event.persisted)finish(new DOMException('画面を閉じました','AbortError'));};
    window.addEventListener('pagehide',leave);
    const timer=setTimeout(()=>finish(Error('動画の解像度を取得できませんでした')),20000);
    const finish=err=>{
     window.removeEventListener('pagehide',leave);
     clearTimeout(timer);v.onloadedmetadata=null;v.onerror=null;
     err?reject(err):resolve({width:v.videoWidth,height:v.videoHeight,duration:v.duration});
    };
    v.onloadedmetadata=()=>finish(v.videoWidth&&v.videoHeight?null:Error('映像トラックがありません'));
    v.onerror=()=>finish(Error('この動画の解像度を読み取れません'));
    try{v.src=url;v.load();}catch(e){finish(e);}
   });
  }finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(url);}
 }
 const metricsLink=document.createElement('a');metricsLink.id='gpu-metrics-download';metricsLink.hidden=true;
 metricsLink.textContent='工程別時間・GPU使用状況を保存';metricsLink.download='TASL-GPU-measurements.json';
 $('tsl-result').append(metricsLink);
 const mp4MetricsLink=document.createElement('a');mp4MetricsLink.hidden=true;mp4MetricsLink.textContent='MP4の処理時間・GPU使用状況を保存';
 mp4MetricsLink.download='TASL-MP4-measurements.json';$('tsl-result').append(mp4MetricsLink);
 const contour=()=>isContourMode($('video-style').value);
 const gridForStyle=(w,h,cell)=>((isAA($('video-style').value)||$('video-style').value==='shift')?shiftGrid:$('video-style').value==='paint'?paintGrid:mode4Grid)(w,h,cell);
 let mode4Size=$('video-mode4-size').value,paintSize=mode4Size,shiftSize='20';
 function updateCellSizes(){setCellOptions($('video-mode4-size'),$('video-style').value);}
 const compatibleCheckpoint=job=>{
  const native16=job?.config?.['video-font-render']==='native16';
  const mode=job?.config?.['video-style'];
  const version=isAA(mode)?aaEngine(mode):mode==='shift'?shiftEngine(Number(job?.config?.['video-mode4-size'])):mode==='paint'?paintEngine(Number(job?.config?.['video-mode4-size'])):mode==='artisan'?mode4Engine(Number(job?.config?.['video-mode4-size']??60)):mode==='quality'?(native16?48:47):mode==='halftone'?(native16?2055:2054):(native16?43:42);
  return mode!=='outline'&&job?.engineVersion===version+(!isContourMode(mode)&&job?.config?.['video-mode']==='pc98'?20:0);
 };
 function show(which){
  if(isExporting()||controller||tuningController)return;
  stopPlayback();
  for(const name of ['player','converter']){
   $('panel-'+name).hidden=name!==which;
   $('tab-'+name).setAttribute('aria-selected',String(name===which));
   $('tab-'+name).tabIndex=name===which?0:-1;
  }
 }
 for(const name of ['player','converter']){
  $('tab-'+name).onclick=()=>show(name);
  $('tab-'+name).onkeydown=e=>{
   if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault();const next=e.key==='Home'?'player':e.key==='End'?'converter':name==='player'?'converter':'player';
    show(next);$('tab-'+next).focus();
   }
  };
 }
 function syncControls(){
  const value=!!(controller||tuningController);
  $('tab-player').disabled=value||isExporting();
  for(const id of ['video-file','video-choose','converter-settings','advanced-fields','video-direct-mp4','video-pc-boost'])$(id).disabled=value;
  const missingDimensions=($('video-mode').value==='pc98'||contour())&&!sourceDimensions;
  $('convert-tsl').disabled=value||!selected||missingDimensions;
  $('cancel-tsl').hidden=!controller;
  $('convert-tsl').hidden=!!controller;
  $('panel-converter').classList.toggle('is-converting',!!controller);
  $('auto-tune').disabled=!!controller||(!tuningController&&(!selected||missingDimensions));
  $('auto-tune').textContent=tuningController?'解析を中止':'おまかせ画質設定';
  $('preview-tsl').disabled=value||!result;
  $('preview-tsl-full').disabled=value||!result;
 }
 function clearResult(){
  result=null;metricsLink.hidden=true;mp4MetricsLink.hidden=true;$('tsl-result').hidden=true;
  if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl=null;
  if(directMp4Url?.startsWith('blob:'))URL.revokeObjectURL(directMp4Url);directMp4Url=null;$('direct-mp4-download').hidden=true;
 }
 function converterConfig(){
  return Object.fromEntries(['video-mode','video-style','video-mode4-size','video-font-render','video-font-px','video-fps','video-fit','crop-x','crop-y','video-brightness','video-contrast','video-gamma','video-edge'].map(id=>[id,$(id).value]));
 }
 function restoreConfig(config){
  for(const id of Object.keys(converterConfig())){
   if(id==='video-mode4-size')updateCellSizes();
   const value=config?.[id],field=$(id);
   if(typeof value!=='string'||!value.trim())continue;
   if(field.options){
    if([...field.options].some(option=>option.value===value))field.value=value;
   }else{
    const n=Number(value);
    if(Number.isFinite(n)&&n>=Number(field.min)&&n<=Number(field.max))field.value=value;
   }
  }
  lastStyle=$('video-style').value;
  if($('video-mode').value==='pc98')$('video-font-render').value='native16';
  else ordinaryFontRenderValue=$('video-font-render').value;
  layoutHint();syncControls();
 }
 function selectedGrid(){
  const preset=outputPreset($('video-mode').value);
  if(contour()&&preset)return {...gridForStyle(preset.outputWidth,preset.outputHeight,Number($('video-mode4-size').value)),...preset};
  if(contour()){if(!sourceDimensions)throw Error('元動画の解像度を読み込んでいます');return gridForStyle(sourceDimensions.width,sourceDimensions.height,Number($('video-mode4-size').value));}
  const mode=$('video-mode').value;
  if(mode==='pc98'){
   if(!sourceDimensions)throw Error(sourceSizeError||'元動画の解像度を読み込んでいます…');
   return pc98GridFromPixels(sourceDimensions.width,sourceDimensions.height);
  }
  const native16=$('video-font-render').value==='native16';
  const pixels=Number($('video-font-px').value);
  return presetGrid(mode,pixels,native16);
 }
 function selectFile(file){
  if(!file||controller||tuningController||isExporting())return;
  if(selected)resetMp4Choice();
  selected=file;sourceDimensions=null;sourceSizeError=null;
  clearResult();const serial=++selectSerial;
  showSource(file);checkpoint('');$('processing-details').hidden=true;
  sourceSizePromise=probeVideoDimensions(file).then(dimensions=>{
   if(serial===selectSerial&&selected===file){
    sourceDimensions=dimensions;
    showSource(file,dimensions);
    layoutHint();syncControls();
   }
   return dimensions;
  },error=>{
   if(serial===selectSerial&&selected===file){
    showSource(file,null,error.message);
    sourceSizeError=error.message;layoutHint();syncControls();
   }
   throw error;
  });
  sourceSizePromise.catch(()=>{});
  setConversionAction('変換');
  $('tsl-progress').hidden=true;
  $('converter-status').textContent='動画を選択しました。変換できます。';
  $('converter-detail').textContent='';
  $('auto-tune-status').textContent='端末内で明るさ・コントラスト・ガンマを調整します。';
  syncControls();
  readCheckpointSummary(fileIdentity(file)).then(job=>{
   if(serial!==selectSerial||selected!==file||controller||!job||job.identity!==fileIdentity(file)||!job.done||!compatibleCheckpoint(job))return;
   if(userAdjustedSettings||tuningController)return; // Never overwrite a user choice or an in-progress analysis.
   restoreConfig(job.config);$('processing-details').hidden=false;
   setConversionAction(job.done===job.total?'結果を復元':'続きから再開');
   $('converter-status').textContent='動画を選択しました。保存済み '+job.done.toLocaleString()+' / '+job.total.toLocaleString()+'画面から再開できます。';
   $('converter-detail').textContent='動画ファイルは再選択が必要です。変換設定は保存時の値へ戻しました。';
  }).catch(()=>{});
 }
 async function start(){
  if(controller||tuningController||isExporting()||!selected)return;
  const file=selected,checkpointConfig=converterConfig(),directMP4=mp4Requested&&mp4Choice.checked;
  clearResult();controller=new AbortController();syncControls();
  $('tsl-progress').removeAttribute('value');$('tsl-progress').hidden=false;
  $('converter-status').textContent='動画を読み込み中…';$('converter-detail').textContent='';
  let last=0,savedFrames=0,saveFailed=false;
  checkpoint('');$('processing-details').hidden=false;
  try{
   const mode=$('video-mode').value;
   if(contour()||directMP4)await sourceSizePromise;
   const grid=selectedGrid();
   if(directMP4&&sourceDimensions&&(!pcLocal&&sourceDimensions.duration>300))throw Error('音声付きMP4は300秒までです。チェックを外すとTSLのみ変換できます。');
   if(directMP4&&pcLocal&&(grid.width>480||grid.height>240||Math.max(sourceDimensions.width,sourceDimensions.height)>3840))throw Error('PC版MP4の上限は480列・240行、入力は一辺3840pxまでです。TSLだけを保存するにはMP4のチェックを外してください。');
   const {width,height}=grid;
   result=await convertVideo(file,{signal:controller.signal,width,height,mode4CellSize:contour()?Number($('video-mode4-size').value):undefined,...outputPreset(mode),
    sourceGrid:mode==='pc98',fps:Number($('video-fps').value),
    brightness:Number($('video-brightness').value),contrast:Number($('video-contrast').value),
    gamma:Number($('video-gamma').value),edge:Number($('video-edge').value),
    conversionMode:$('video-style').value,native16:$('video-font-render').value==='native16',
    fit:$('video-fit').value,positionX:Number($('crop-x').value)/100,positionY:Number($('crop-y').value)/100,
    checkpointConfig,exactNative:pcLocal,
    onCheckpointIssue:e=>{saveFailed=true;checkpoint('途中保存できません。'+(e?.message||'保存領域を利用できません。')+' 空きを増やし、通常のタブで開き直してください。今は画面を閉じずに完了までお待ちください。');},
    onProgress:p=>{
     if(p.phase==='loading'){
      if(p.total>0)$('converter-status').textContent='輪郭補正のため場面を解析中 '+formatSeconds(p.done)+' / '+formatSeconds(p.total);
      return;
     }
     if(p.phase==='vision'){
      $('converter-status').textContent='モード4：'+p.message;
      return;
     }
     if(p.phase==='atlas'){
      $('converter-status').textContent='モード4：170文字の字形を準備中… '+p.done.toLocaleString()+' / '+p.total.toLocaleString();
      $('converter-detail').textContent='指定170文字の共通Noto字形を読み込んでいます。';
      return;
     }
     if(p.phase==='resumed'){
      $('tsl-progress').max=p.total;$('tsl-progress').value=p.done;
      $('converter-status').textContent='保存済み '+p.done.toLocaleString()+'画面から再開します…';return;
     }
     savedFrames=p.saved??savedFrames;
     const now=performance.now();if(now-last<150&&p.done!==p.total)return;last=now;
     $('tsl-progress').max=p.total;$('tsl-progress').value=p.done;
     if(!saveFailed)checkpoint(savedFrames?'途中保存済み '+savedFrames.toLocaleString()+'画面':'最初の途中保存を待っています');
     $('converter-status').textContent='TSL変換中 '+Math.floor(p.done/p.total*100)+'% · '+p.done.toLocaleString()+' / '+p.total.toLocaleString()+'画面';
     const gpuName=p.adapterInfo
      ?(p.adapterInfo.identified||p.adapterInfo.architecture==='Direct3D 11')?'GPU: '+p.adapterInfo.name
       :'WebGPUアダプターの機種は未識別'
      :/ソフトウェアWebGPU/.test(p.gpuReason||'')
       ?'SwiftShader等のソフトウェアGPUを除外しCPU処理'
       :'';
     const perf=p.perf?.nativeWallMs!==undefined
      ?' · ネイティブ変換 '+formatSeconds(p.perf.nativeWallMs/1000)+(p.perf.gpuTimestampMs>=0?' / GPU実行 '+formatSeconds(p.perf.gpuTimestampMs/1000):'')
      :p.plan.conversionMode==='artisan'&&p.perf
      ?' · ぼかし・形状取得 '+formatSeconds(p.perf.prepareMs/1000)+' / 170文字の字形照合 '+formatSeconds(p.perf.matchMs/1000)+' · 配置 '+p.perf.accepted+' / 空白 '+p.perf.blank+'マス'
      :'';
     const fallback=p.gpuReason?' · フォールバック: '+p.gpuReason:'';
     $('converter-detail').textContent=(p.plan.reduced?'長尺のため自動調整 · ':'')+p.plan.effectiveFps.toFixed(2)+' fps · '+(p.acceleration?.startsWith('DirectCompute small')?'WindowsネイティブGPU変換（'+mode4Cell(p.plan)+'px）':p.acceleration==='DirectCompute 60px contour matching'?'WindowsネイティブGPU字形照合（60px）':p.acceleration==='WARP test 60px contour matching'?'WARP検証用字形照合':p.acceleration==='DirectCompute Modes'?'WindowsネイティブGPU変換（DirectCompute）':p.acceleration==='WARP Test Modes'?'ソフトウェア検証 WARP（実GPUではありません）':p.acceleration==='DirectCompute Global'?'WindowsネイティブGPU 全体組版':p.acceleration==='WARP Test Global'?'ソフトウェア検証 WARP（実GPUではありません）':p.acceleration==='DirectCompute'?'WindowsネイティブGPU文字照合（DirectCompute）':p.acceleration==='PC Native Exact'?'正規アルゴリズム C++文字照合':p.acceleration==='WebGPU'?'GPU文字照合（WebGPU）':p.acceleration==='CPU（GPU精度照合）'?'CPU処理（GPUとの精度差）':'CPU処理')+(gpuName?' · '+gpuName:'')+perf+(p.plan.conversionMode!=='artisan'&&p.visionBackend?' · 認識 '+p.visionBackend:'')+fallback+' · 経過'+formatSeconds(p.elapsed)+' · 残り約'+formatSeconds(p.remaining,'remaining')+' · 途中保存済み '+p.saved.toLocaleString()+'画面';
    }});
   if(!saveFailed)checkpoint('');
   downloadUrl=URL.createObjectURL(result.blob);
   const a=$('tsl-download');a.href=downloadUrl;a.download=tslName(file.name,result.plan.conversionMode);
   if(result.metricsUrl){metricsLink.href=result.metricsUrl;metricsLink.hidden=false;}
   $('tsl-result').hidden=false;
   $('converter-status').textContent=directMP4?'TSL完成。元音声付きMP4を作成中…':'変換が完了しました';
   $('converter-detail').textContent=(isMode4Grid(result.plan)
    ?result.plan.width/2+' × '+result.plan.height+'マス · '+result.plan.width/2*result.plan.height+'マス（配置上限）'
    :mode==='pc98'
    ?'元動画から自動算出 · 全角'+Math.floor(result.plan.width/2)+'×'+result.plan.height+'文字相当（半角'+result.plan.width+'列）'
    :result.plan.width+' × '+result.plan.height+'文字')+
    (isMode4Grid(result.plan)?' · '+mode4Cell(result.plan)+'×'+mode4Cell(result.plan)+(isAA(result.plan.conversionMode)?'px固定・5px輪郭':usesDotPalette(result.plan.conversionMode)?'px・40文字':'px・170文字'):result.plan.native16?' · 全角16×16ドット（半角8×16）':' · 約'+Number($('video-font-px').value)+'px')+
    ' · '+result.plan.count.toLocaleString()+'画面 · '+formatSeconds(result.plan.duration,'total')+' · '+(result.blob.size/1024/1024).toFixed(2)+' MB'+(result.plan.reduced?' · 長尺のためフレームレートを自動調整':'');
   if(directMP4&&mp4Requested){
    progress();
    // ALWAYS encode the TSL returned by the ORIGINAL browser converter.
    // The native GPU path never selects, rewrites, or substitutes AA glyphs.
    const native=pcLocal;
    if(!native&&result.plan.duration>300)
     throw Error('ブラウザー側のMP4書き出しは300秒までです（TSLは保存可能）');
    const started=performance.now();
    let fileSize=0,encoder='';
    if(native){
     const exported=await exportFaithfulNativeMp4({
      file,tslBlob:result.blob,plan:result.plan,source:result.source,
      appearance:{foreground:$('tsl-text-color').value,background:$('tsl-bg-color').value},
      signal:controller.signal,
      onProgress:p=>{
       const done=p.done||0,total=p.total||0;
       progress(p.done,total);
       const percent=Number.isFinite(p.done)&&total?' · '+Math.min(100,Math.floor(done/total*100))+'%':'';
       $('converter-status').textContent='MP4変換中 · '+(p.encoder||'エンコーダー確認中')+percent;
       $('converter-detail').textContent=(p.message||'')+
        (Number.isFinite(p.done)&&total?' · '+done.toLocaleString()+'/'+total.toLocaleString()+'フレーム':'')+
        (p.width?' · '+p.width+'×'+p.height:'');
      }
     });
     directMp4Url=exported.url;
     if(exported.reportUrl){mp4MetricsLink.href=exported.reportUrl;mp4MetricsLink.hidden=false;}
     fileSize=exported.size;
     encoder=exported.encoder;
    }else{
     const bytes=await result.blob.arrayBuffer();
     const mp4=await exportTslInWorker({kind:'TSL',bytes},{
      signal:controller.signal,sourceAudioFile:file,
     ...(usesDotPalette(result.plan.conversionMode)?{tslAppearance:{foreground:$('tsl-text-color').value,background:$('tsl-bg-color').value}}:{}),
      onRetry:()=>{$('converter-status').textContent='高解像度のMP4書き出しが止まったためHDで再試行中…';},
      onStage:stage=>{$('converter-status').textContent=stage==='reading'?'TSLをMP4用に読み込み中…':
        stage==='audio-reading'?'元動画の音声を確認中…':
        stage==='audio-encoding'?'元音声と映像を合成中…':'TSL映像をエンコード中…';},
      onResolution:(w,h)=>{$('converter-detail').textContent='MP4解像度 '+w+'×'+h+' · TSL '+result.plan.count.toLocaleString()+'画面';},
      onProgress:(seconds,total)=>{
       progress(seconds,total);
      const t=Math.floor(seconds);
       if(t!==last){last=t;$('converter-status').textContent='MP4書き出し中 '+(total>0?Math.round(seconds/total*100)+'% · '+formatSeconds(seconds)+' / '+formatSeconds(total,'total'):formatSeconds(seconds));}
      }
     });
     directMp4Url=URL.createObjectURL(mp4);
     fileSize=mp4.size;
     encoder='ブラウザー';
    }
    if(controller.signal.aborted)throw new DOMException('変換を中止しました','AbortError');
    const filename=file.name.replace(/\.(mp4|m4v|webm)$/i,'')+'_TASL_音声付き.mp4';
    const link=$('direct-mp4-download');link.href=directMp4Url;link.download=filename;link.hidden=false;
    const a=document.createElement('a');a.href=directMp4Url;a.download=filename;document.body.append(a);a.click();a.remove();
    $('converter-status').textContent='音声付きMP4の保存準備が完了しました · '+encoder;
    $('converter-detail').textContent=filename+' · '+(fileSize/1024/1024).toFixed(1)+' MB · '+formatSeconds((performance.now()-started)/1000)+'でMP4処理完了';
   }
  }catch(e){
   const hasTSL=!!result;
   if(!hasTSL&&!saveFailed){
    const saved=await readCheckpointSummary(fileIdentity(file)).catch(()=>null);
    const matches=saved&&Object.entries(checkpointConfig).every(([id,v])=>saved.config?.[id]===v);
    if(matches&&compatibleCheckpoint(saved)&&saved.done>0){
     savedFrames=saved.done;
     checkpoint('途中保存済み '+saved.done.toLocaleString()+' / '+saved.total.toLocaleString()+'画面。同じ動画と設定で再開できます。');
    }else{savedFrames=0;checkpoint('途中保存はありません。');}
   }
   if(!hasTSL)clearResult();
   $('converter-status').textContent=e.name==='AbortError'?'変換を中止しました':(hasTSL?'TSLは完成しましたが、MP4作成に失敗: ':'変換できません: ')+e.message;
   $('converter-detail').textContent=hasTSL?'完成したTSLは下のボタンから保存できます。':'';
   $('tsl-progress').hidden=true;
  }finally{resetMp4Choice();controller=null;syncControls();$('tsl-progress').hidden=true;
   setConversionAction(result?'もう一度変換':savedFrames&&!saveFailed?'続きから再開':'変換',Boolean(result));
   if(result&&!document.hidden)$('result-title').focus();
  }
 }
 async function runAutoTune(){
  if(tuningController){tuningController.abort();return;}
  if(controller||isExporting()||!selected)return;
  const file=selected,serial=selectSerial,tune=new AbortController();
  tuningController=tune;syncControls();
  $('auto-tune-status').textContent='端末内で解析中です。「解析を中止」で止められます。';
  try{
   const {width,height}=selectedGrid();
   const recommended=await analyzeVideoTone(file,{
    mode:$('video-style').value,mode4CellSize:Number($('video-mode4-size').value),native16:$('video-font-render').value==='native16',edge:Number($('video-edge').value),width,height,fit:$('video-fit').value,
    sourceGrid:$('video-mode').value==='pc98',...outputPreset($('video-mode').value),
    positionX:Number($('crop-x').value)/100,positionY:Number($('crop-y').value)/100,
    signal:tune.signal,
    onProgress:(done,total,stage)=>{$('auto-tune-status').textContent=(stage==='sampling'?'代表場面を解析中 ':'文字変換結果を比較中 ')+done+' / '+total+'（端末内のみ）';}
   });
   if(tune.signal.aborted||file!==selected||serial!==selectSerial)return;
   if(recommended.limited){
    $('auto-tune-status').textContent='映像の濃淡が少なく、適切な提案を計算できませんでした。設定は変更していません。';
    return;
   }
   $('video-brightness').value=String(recommended.brightness);
   $('video-contrast').value=String(recommended.contrast);
   $('video-gamma').value=String(recommended.gamma);
   userAdjustedSettings=true;
   $('auto-tune-status').textContent=recommended.scenes+'場面を解析 · 明るさ '+(recommended.brightness>=0?'+':'')+recommended.brightness+' / コントラスト '+recommended.contrast.toFixed(2)+' / ガンマ '+recommended.gamma.toFixed(2)+'。設定に反映しました。';
   $('converter-status').textContent='おすすめの画質設定を入力しました。「変換」を押すと開始します。';
  }catch(e){
   $('auto-tune-status').textContent=e.name==='AbortError'?'解析を中止しました。設定は変更していません。':'自動解析できませんでした：'+e.message;
  }finally{tuningController=null;syncControls();}
 }
 $('auto-tune').onclick=runAutoTune;
 $('video-choose').onclick=()=>$('video-file').click();
 $('video-file').onchange=()=>{const file=$('video-file').files[0];$('video-file').value='';selectFile(file);};
 $('convert-tsl').onclick=start;
 window.addEventListener('pagehide',()=>{
  tuningController?.abort();
  controller?.abort();
 });
 $('cancel-tsl').onclick=()=>{controller?.abort();$('converter-status').textContent='中止しています…';};
 $('preview-tsl').onclick=async()=>{
  if(!result||isExporting())return;
  const file=new File([result.blob],tslName(selected.name,result.plan.conversionMode),{type:'application/octet-stream'});
  show('player');await openPreview(file);
 };
 $('preview-tsl-full').onclick=async()=>{
  if(!result||isExporting())return;
  const file=new File([result.blob],tslName(selected.name,result.plan.conversionMode),{type:'application/octet-stream'});
  show('player');enterImmersive();await openPreview(file);
 };
 function layoutHint(){
  updateCellSizes();
  const mode=$('video-mode').value,pc=mode==='pc98';
  const quality=$('video-style').value==='quality',halftone=$('video-style').value==='halftone',artisan=contour();
  $('tone-edge').hidden=quality||halftone||artisan;
  $('video-mode4-size-setting').hidden=!artisan;
  $('cell-note').hidden=!artisan;
  $('cell-note').textContent=isAA($('video-style').value)?'文字サイズは20px固定です。':'セルが小さいほど、細かな部分を文字で表現できます。';
  $('mode-description').textContent=describeMode($('video-style').value);
  const native16=$('video-font-render').value==='native16';
  if(pc&&$('video-font-render').value!=='native16')$('video-font-render').value='native16';
  $('video-font-render').disabled=pc||artisan;
  $('video-font-px').disabled=pc||native16||artisan;
  // PC-98 fixes glyph geometry: visibly gray the size control without
  // removing its grid slot or overwriting the value for other modes.
  $('video-font-setting').classList.toggle('pc98-locked',pc);
  $('video-font-setting').setAttribute('aria-disabled',String(pc));
  $('video-fit').disabled=pc||(artisan&&!outputPreset(mode));
  $('video-font-render').closest('label').hidden=pc||artisan;
  $('video-font-setting').hidden=$('video-font-px').disabled;
  $('video-fit').closest('label').hidden=$('video-fit').disabled;
  for(const id of ['crop-x','crop-y'])$(id).closest('label').hidden=pc&&artisan;
  if(isAA($('video-style').value)){$('layout-hint').textContent='文字サイズは20px固定です。5pxは輪郭処理の幅です。';return;}
  if($('video-style').value==='shift'){
   $('layout-hint').textContent=pc?'元動画の寸法を使用します。':'選択した出力寸法に文字を配置します。';
   return;
  }
  if($('video-style').value==='paint'){
   try{
    const g=selectedGrid();
    $('layout-hint').textContent='モード5：'+g.mode4CellSize+'px / '+g.columns+'×'+g.height+'マス。輪郭を優先し、空いているマスに4段階の陰影（・：‥…）を配置します。';
   }catch(e){$('layout-hint').textContent=e.message;}
   return;
  }
  if(artisan){
   try{const g=selectedGrid();$('layout-hint').textContent='モード4：'+g.mode4CellSize+'×'+g.mode4CellSize+'px / '+g.columns+'×'+g.height+'マス / '+g.columns*g.height+'マスまで配置可能。不合格は空白。170文字の形状照合。'+(outputPreset(mode)?g.outputWidth+'×'+g.outputHeight+'px。選択した画像配置を使用します。':'端数は余白を追加します。');}
   catch(e){$('layout-hint').textContent='モード4：'+$('video-mode4-size').value+'px。'+e.message;}
   return;
  }
  if(pc){
   try{
    const g=selectedGrid();
    $('layout-hint').textContent='元動画 '+g.sourceWidth+'×'+g.sourceHeight+
     'px ÷ 16 → 全角'+g.fullwidth+'×'+g.height+'文字相当（半角'+g.width+'×'+g.height+
     '列）。全角16×16／半角8×16ドット固定。16で割り切れない端数：横'+g.remainingWidth+'px、縦'+g.remainingHeight+
     'pxを中央基準で除外。文字数の手動選択は不要。';
   }catch(e){$('layout-hint').textContent='PC-98実寸：元動画の解像度から文字数を自動計算します。'+e.message;}
   return;
  }
  try{
   const pixels=Number($('video-font-px').value),grid=selectedGrid();
   const note=$('video-mode').selectedOptions[0].textContent+'。'+(quality?'モード3：XDoG・線追跡・字形照合と時間方向の安定化で映像を文字化。':halftone?'モード2：空白・句点「。」・「ｏ」「Ｏ」「◎」の5階調で網点風に変換。':'モード1：従来の濃淡変換。');
   $('layout-hint').textContent=native16
    ?`PC-98実寸：全角16×16ドット／半角8×16ドット → ${grid.width}列 × ${grid.height}行。フルHDで等倍描画または最近傍拡大。${note}実機のROM書体そのものではありません。`
    :`文字サイズ約${pixels}px → ${grid.width}列 × ${grid.height}行で生成（フルHD換算）。${note}Webプレーヤー向けです。`;
  }catch(e){$('layout-hint').textContent=e.message;}
 }
 $('video-mode').onchange=()=>{
  const pc=$('video-mode').value==='pc98';
  $('video-fit').value=pc||outputPreset($('video-mode').value)?'contain':'cover';
  if(pc){
   ordinaryFontRenderValue=$('video-font-render').value;
   $('video-font-render').value='native16';
  }else if($('video-font-render').disabled){
   $('video-font-render').value=ordinaryFontRenderValue;
  }
  layoutHint();syncControls();
 };
 $('video-style').onchange=()=>{
  const size=$('video-mode4-size');
  if(lastStyle==='shift')shiftSize=size.value;
  else if(lastStyle==='paint')paintSize=size.value;
  else if(!isAA(lastStyle))mode4Size=size.value;
  updateCellSizes();
  size.value=isAA($('video-style').value)?'20':$('video-style').value==='shift'?shiftSize:$('video-style').value==='paint'?paintSize:mode4Size;
  if(contour()){
   if(!isContourMode(lastStyle))ordinaryPixelValue=$('video-font-px').value;
   if($('video-mode').value!=='pc98'){
    $('video-font-render').value='legacy';
    ordinaryFontRenderValue='legacy';
    $('video-font-px').value='60';
   }
  }else if(isContourMode(lastStyle))$('video-font-px').value=ordinaryPixelValue;
  lastStyle=$('video-style').value;
  layoutHint();syncControls();
 };
 $('video-mode4-size').onchange=layoutHint;
 $('video-font-px').oninput=layoutHint;
 $('video-font-render').onchange=()=>{
  if($('video-mode').value!=='pc98')ordinaryFontRenderValue=$('video-font-render').value;
  layoutHint();
 };
 layoutHint();
 const drop=$('video-drop');
 drop.addEventListener('dragover',e=>{e.preventDefault();if(!controller)drop.classList.add('dragover');});
 drop.addEventListener('dragleave',()=>drop.classList.remove('dragover'));
 drop.addEventListener('drop',e=>{
  e.preventDefault();drop.classList.remove('dragover');
  if(e.dataTransfer.files.length!==1){if(!controller)$('converter-status').textContent='動画を1本ずつ選んでください';return;}
  selectFile(e.dataTransfer.files[0]);
 });
 readCheckpointSummary().then(job=>{
  if(!selected&&!controller&&job?.done>0&&compatibleCheckpoint(job)){
   $('converter-status').textContent='途中保存あり：'+job.done.toLocaleString()+' / '+job.total.toLocaleString()+'画面。同じ動画を選ぶと続きから再開できます。';
  }
 }).catch(()=>{});
 syncControls();
 return {hasSelection:()=>!!selected,isBusy:()=>!!(controller||tuningController)};
}
