#include "edge.h"
#include "denoise.h"

// The worker owns the scratch storage. Work on source pixels before framing.
extern "C" void outline(int w,int h,Byte* y,Byte* uv,Byte* scratch,int target,int detail){
    constexpr int width=1;
    if(detail==0)detail=80; // Legacy six-argument WASM calls omit the final i32.
    int mw=(w+1)/2,mh=(h+1)/2,count=mw*mh;
    Color* sample=(Color*)scratch;
    Color* blur=sample+count;
    Byte* mask=(Byte*)(blur+count);
    Byte* next=mask+count;
    for(int j=0;j<mh;j++)for(int i=0;i<mw;i++)samplePixel(i,j,w,h,y,w,uv,2*mw,sample);
    for(int j=0;j<mh;j++)for(int i=0;i<mw;i++)blurPixel(i,j,mw,mh,sample,blur);
    for(int j=0;j<mh;j++)for(int i=0;i<mw;i++)gradientPixel(i,j,mw,mh,blur,mask,detail);
    for(int j=0;j<mh;j++)for(int i=0;i<mw;i++)supportPixel(i,j,mw,mh,mask,next);
    for(int j=0;j<mh;j++)for(int i=0;i<mw;i++)growPixel(i,j,mw,mh,next,mask,width/2,0);
    for(int j=0;j<mh;j++)for(int i=0;i<mw;i++)growPixel(i,j,mw,mh,mask,next,width/2,1);
    Region full={0,0,w,h,0};
    // Preserve a pristine copy for the local contrast gate; paint writes in place.
    Byte* source=scratch;
    for(int i=0;i<w*h;i++)source[i]=y[i];
    for(int j=0;j<h;j++)for(int i=0;i<w;i++){
        int c=source[j*w+i];
        int contrast=hi(hi(diff(c,source[pos(i-2,j,w,h)]),diff(c,source[pos(i+2,j,w,h)])),
                        hi(diff(c,source[pos(i,j-2,w,h)]),diff(c,source[pos(i,j+2,w,h)])));
        int gain=clampi(100-2*hi(0,contrast-10),0,100);
        paintPixel(i,j,w,h,source,w,y,w,next,full,gain,target);
    }
}
extern "C" void interleave(int n,const Byte* u,const Byte* v,Byte* uv){
    for(int i=0;i<n;i++){uv[2*i]=u[i];uv[2*i+1]=v[i];}
}
extern "C" void correct(int w,int h,const Byte* y,const Byte* uv,Byte* out,
                        const Byte* lut,int local,int smooth,int chroma,int lower,int upper){
    const int stride=2*((w+1)/2),radius=clampi(w/160,2,16);
    for(int j=0;j<h;j++){
        for(int i=0;i<w;i++){
            int at=j*w+i,c=y[at];
            int near=(y[pos(i-1,j,w,h)]+y[pos(i+1,j,w,h)]+y[pos(i,j-1,w,h)]+y[pos(i,j+1,w,h)]+2)/4;
            int surround=(y[pos(i-radius,j,w,h)]+y[pos(i+radius,j,w,h)]+y[pos(i,j-radius,w,h)]+y[pos(i,j+radius,w,h)]+2)/4;
            int fine=near-c,coarse=c-surround;
            // Smooth low-amplitude texture only where the larger contour is weak.
            int texture=clampi(18-diff(c,near),0,18)*clampi(22-diff(c,surround),0,22);
            int uvAt=(j/2)*stride+(i/2)*2;
            int hue=(int(uv[uvAt+1])-int(uv[uvAt]))*chroma/256;
            out[at]=clampi(lut[c]+clampi(coarse,-24,24)*local/128+fine*smooth*texture/(128*18*22)+hue,lower,upper);
        }
    }
}
// For RGB / high-bit-depth / uncommon chroma surfaces, Chrome colour-manages
// the frame to sRGB first. Convert that full-range image to 8-bit 709 NV12.
extern "C" void rgb420(int w,int h,const Byte* rgb,Byte* y,Byte* uv){
    int mw=(w+1)/2;
    for(int j=0;j<h;j+=2)for(int i=0;i<w;i+=2){
        int u=0,v=0;
        for(int dy=0;dy<2;dy++)for(int dx=0;dx<2;dx++){
            int at=lo(j+dy,h-1)*w+lo(i+dx,w-1);
            const Byte* c=rgb+4*at;
            int l=(54*c[0]+183*c[1]+19*c[2]+128)/256;
            y[at]=l;u+=128+(c[2]-l)*138/256;v+=128+(c[0]-l)*163/256;
        }
        int p=2*((j/2)*mw+i/2);uv[p]=clampi((u+2)/4,0,255);uv[p+1]=clampi((v+2)/4,0,255);
    }
}

