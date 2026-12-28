from pathlib import Path as P
import json,subprocess as sp
out={}
for f in [P('tests/anime.mp4'),P('tests/live.mp4'),*sorted(P('qa').glob('*-ui-*.mp4'))]:
 proc=sp.run(['ffprobe','-v','error','-show_entries','stream=index,codec_type,codec_name,duration,start_time,nb_frames,width,height,avg_frame_rate:packet=pts_time,duration_time,stream_index,flags','-of','json',str(f)],check=True,capture_output=True)
 d=json.loads(proc.stdout)
 result={}
 for stream in d['streams']:
  t=stream['codec_type'];i=stream['index']
  starts=sorted(float(p['pts_time']) for p in d['packets']if p['stream_index']==i)
  stream['pts']=starts
  if t=='video':
   stream['maxDriftMs']=round(1000*max(abs(a-b/10)for b,a in enumerate(starts)),3)
   assert len(starts)==(18 if f.name=='live.mp4'else 20)
  result[t]=stream
 if 'audio'in result:
  end=lambda t:float(result[t]['start_time'])+float(result[t]['duration'])
  result['endGapMs']=round((end('audio')-end('video'))*1000,3)
 out[f.name]=result
 print(f.name,result['video']['codec_name'],result['video']['nb_frames'],result['video']['maxDriftMs'],result.get('audio',{}).get('codec_name'),result.get('endGapMs'))
json.dump(out,open("qa/streams.json","w"),indent=1)
