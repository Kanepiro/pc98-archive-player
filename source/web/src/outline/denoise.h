#pragma once
#include "edge.h"

// Range-weighted taps at distances 1 and 4 bridge MPEG block boundaries. Reduce
// a neighbour's contribution continuously as its level departs from the centre.
inline int rangeWeight(int center, int other, int threshold) {
    return clampi(threshold - diff(center, other), 0, 16);
}
inline int smoothLine(const Byte* row, int p, int a, int b, int c, int d, int threshold) {
    const int v = row[p];
    int wa = 2*rangeWeight(v,row[a],threshold), wb = 2*rangeWeight(v,row[b],threshold);
    int wc = rangeWeight(v,row[c],threshold), wd = rangeWeight(v,row[d],threshold);
    int weight = 24 + wa + wb + wc + wd;
    return (24*v + wa*row[a] + wb*row[b] + wc*row[c] + wd*row[d] + weight/2)/weight;
}
inline int motionWeight(const Byte *cur, const Byte *side, int x, int y, int w, int h, int channels) {
    if (!side) return 0;
    int total=0, count=0;
    for(int j=y;j<lo(y+4,h);j++)
        for(int i=x;i<lo(x+4,w);i++,count++)
            for(int k=0;k<channels;k++) total+=diff(cur[(j*w+i)*channels+k],side[(j*w+i)*channels+k]);
    // A moving block loses its temporal support, including any flat pixels
    // inside it. Isolated large differences are gated again per sample below.
    return clampi(20 - total/(count*channels),0,12);
}
extern "C" void denoise(int w,int h,int channels,const Byte* cur,const Byte* prev,
                        const Byte* next,Byte* tmp,Byte* dst) {
    int stride=w*channels, threshold=channels==1?34:40;
    for(int y=0;y<h;y++){
        const Byte* row=cur+y*stride;
        for(int x=0;x<w;x++){
            int a=hi(0,x-1)*channels,b=lo(w-1,x+1)*channels;
            int c=hi(0,x-4)*channels,d=lo(w-1,x+4)*channels;
            for(int k=0;k<channels;k++)
                tmp[y*stride+x*channels+k]=smoothLine(row,x*channels+k,a+k,b+k,c+k,d+k,threshold);
        }
    }
    for(int by=0;by<h;by+=4) for(int bx=0;bx<w;bx+=4){
        int before=motionWeight(cur,prev,bx,by,w,h,channels);
        int after=motionWeight(cur,next,bx,by,w,h,channels);
        for(int y=by;y<lo(by+4,h);y++){
            int a=hi(0,y-1)*stride,b=lo(h-1,y+1)*stride;
            int c=hi(0,y-4)*stride,d=lo(h-1,y+4)*stride;
            for(int j=bx*channels;j<lo(bx+4,w)*channels;j++){
                int p=y*stride+j, clean=smoothLine(tmp,p,a+j,b+j,c+j,d+j,threshold);
                // Compare to the unfiltered centre to avoid admitting a moving
                // edge just because its denoised value happens to be similar.
                int wp=before?lo(before,hi(0,18-diff(cur[p],prev[p]))):0;
                int wn=after?lo(after,hi(0,18-diff(cur[p],next[p]))):0;
                int weight=24+wp+wn;
                dst[p]=(24*clean+(wp?wp*prev[p]:0)+(wn?wn*next[p]:0)+weight/2)/weight;
            }
        }
    }
}

