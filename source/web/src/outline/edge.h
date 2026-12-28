// Shared integer arithmetic for the CUDA and x64 implementations.
#pragma once
#ifdef __CUDACC__
#define PIX __device__ __forceinline__
#else
#define PIX inline
#endif
using Byte = unsigned char;
struct Color { Byte y,u,v,pad; };
struct Region { int left,top,right,bottom,feather; };
PIX int lo(int a,int b){return a<b?a:b;}
PIX int hi(int a,int b){return a>b?a:b;}
PIX int clampi(int a,int lower,int upper){return lo(hi(a,lower),upper);}
PIX int diff(int a,int b){return a>b?a-b:b-a;}
PIX int pos(int x,int y,int w,int h){return clampi(y,0,h-1)*w+clampi(x,0,w-1);}

// Two-pixel area average for luma, then symmetric smoothing in all three channels.
PIX void samplePixel(int x,int y,int w,int h,const Byte *l,int lp,const Byte *uv,int cp,Color *small){
    int a=x*2,b=y*2, ax=lo(w-1,a+1),by=lo(h-1,b+1);
    small[y*((w+1)/2)+x]={(Byte)((l[b*lp+a]+l[b*lp+ax]+l[by*lp+a]+l[by*lp+ax]+2)/4),uv[y*cp+a],uv[y*cp+a+1],0};
}
PIX void blurPixel(int x,int y,int w,int h,const Color *src,Color *out){
    int sy=0,su=0,sv=0;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
        int k=(i==0?2:1)*(j==0?2:1); Color c=src[pos(x+i,y+j,w,h)];
        sy+=k*c.y;su+=k*c.u;sv+=k*c.v;
    }
    out[y*w+x]={(Byte)((sy+8)/16),(Byte)((su+8)/16),(Byte)((sv+8)/16),0};
}
PIX void gradientPixel(int x,int y,int w,int h,const Color *sm,Byte *out,int detail){
    Color a=sm[pos(x-1,y,w,h)],b=sm[pos(x+1,y,w,h)],c=sm[pos(x,y-1,w,h)],d=sm[pos(x,y+1,w,h)];
    int dy=diff(a.y,b.y)+diff(c.y,d.y);
    int du=diff(a.u,b.u)+diff(c.u,d.u),dv=diff(a.v,b.v)+diff(c.v,d.v);
    int score=hi(dy,hi(du,dv)*2)+lo(dy,hi(du,dv))/2;
    int threshold=12+(100-detail)*23/100;
    out[y*w+x]=(Byte)clampi((score-threshold)*12,0,255);
}
// Local line support rejects isolated impulses. Use a separable soft dilation.
PIX void supportPixel(int x,int y,int w,int h,const Byte *src,Byte *out){
    int sum=0;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++)sum+=src[pos(x+i,y+j,w,h)]>28;
    out[y*w+x]=(Byte)(src[y*w+x]*clampi(sum-1,0,4)/4);
}
PIX void growPixel(int x,int y,int w,int h,const Byte *src,Byte *out,int radius,int vertical){
    int best=src[y*w+x];
    for(int i=1;i<=radius;i++){
        int dx=vertical?0:i,dy=vertical?i:0;
        int v=hi(src[pos(x-dx,y-dy,w,h)],src[pos(x+dx,y+dy,w,h)]);
        best=hi(best,v*(radius+1-i)/(radius+1));
    }
    out[y*w+x]=(Byte)best;
}
PIX void paintPixel(int x,int y,int w,int h,const Byte *src,int pitch,Byte *dst,int dp,const Byte *mask,Region r,int strength,int target){
    int mw=(w+1)/2,mh=(h+1)/2,ix=x/2,iy=y/2;
    int jx=lo(ix+1,mw-1),jy=lo(iy+1,mh-1);
    int fx=(x&1),fy=(y&1);
    int m=(mask[iy*mw+ix]*(2-fx)*(2-fy)+mask[iy*mw+jx]*fx*(2-fy)+mask[jy*mw+ix]*(2-fx)*fy+mask[jy*mw+jx]*fx*fy+2)/4;
    int edge=lo(lo(x-r.left,r.right-1-x),lo(y-r.top,r.bottom-1-y));
    int cover=r.feather?clampi(edge*256/r.feather,0,256):256;
    int alpha=(m*cover*strength+12800)/25600;
    dst[y*dp+x]=(Byte)((src[y*pitch+x]*(255-alpha)+target*alpha+127)/255);
}
