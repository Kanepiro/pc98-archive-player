#pragma once
#include "ms/meas.inc"
#include "ms/CannyChain.cpp"
namespace aa5 {
struct Mask {
 int w,h;
 B raw,ink;
 int components=0,removed=0;
 double edgeSec=0,cleanSec=0;
 Mask(int w,int h):w(w),h(h),raw(w*h),ink(w*h){}
 void detect(const B& image,bool rgb=true){
  double t=elapsed();
  cv::Mat a(h,w,1);
  if(rgb){
   check(image.size()==3*raw.size(),"rgb input");
   for(int i=0;i<w*h;i++){
    auto p=&image[3*i];a.data[i]=(9798*p[0]+19235*p[1]+3735*p[2]+16384)>>15;
   }
  }else{check(image.size()==raw.size(),"gray input");memcpy(a.data,image.data(),raw.size());}
  MSED d;vector<vector<cv::Point>> chains; d.MSEdge(a,3,30,5,chains);cv::sx.release();cv::sy.release();
  fill(raw.begin(),raw.end(),0);
  for(auto&ch:chains)for(auto p:ch)if(unsigned(p.x)<w&&unsigned(p.y)<h)raw[p.y*w+p.x]=255;
  edgeSec=elapsed()-t;
 }
 void prepare(bool clean=true){
  double t=elapsed(); components=removed=0;
  // Keep the source immutable for every decision, including small pairs.
  B seen(raw.size());vector<int> cc;
  fill(ink.begin(),ink.end(),0);
  for(int p=0;p<w*h;p++){
   if(!raw[p]||seen[p])continue;
   cc.clear();cc.push_back(p);seen[p]=1;
   for(int k=0;k<cc.size();k++){
    int j=cc[k],x=j%w,y=j/w;
    for(int yy=max(0,y-1);yy<=min(h-1,y+1);yy++)for(int xx=max(0,x-1);xx<=min(w-1,x+1);xx++){
     int u=yy*w+xx;if(raw[u]&&!seen[u]){seen[u]=1;cc.push_back(u);}
    }
   }
   bool drop=clean&&cc.size()<15;
   if(drop){
    for(int j:cc)seen[j]=2;
    for(int j:cc){
     int x=j%w,y=j/w;
     for(int dy=-5;drop&&dy<=5;dy++){
      if(unsigned(y+dy)>=h)continue;
      constexpr int radius[]={5,4,4,4,3,0};int r=radius[abs(dy)];
      for(int ax=max(0,x-r);ax<=min(w-1,x+r);ax++){
       int idx=(y+dy)*w+ax;if(raw[idx]&&seen[idx]!=2){drop=false;break;}
      }
     }
     if(!drop)break;
    }
    for(int j:cc)seen[j]=1;
   }
   if(drop){components++;removed+=cc.size();continue;}
   // One 5x5 ellipse: runs of 1,5,5,5,1. Only retained source pixels seed it.
   for(int j:cc){
    int x=j%w,y=j/w,l=max(0,x-2),len=min(w,x+3)-l;
    if(y>=2)ink[j-2*w]=255;
    if(y+2<h)ink[j+2*w]=255;
    for(int yy=max(0,y-1);yy<=min(h-1,y+1);yy++)memset(ink.data()+yy*w+l,255,len);
   }
  }
  cleanSec=elapsed()-t;
 }
};
}
