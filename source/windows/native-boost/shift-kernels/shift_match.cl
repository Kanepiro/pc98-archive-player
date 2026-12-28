// Shared CUDA/OpenCL kernels for the Home 40-character surface and layout rules.
#ifdef __CUDACC__
#define K extern "C" __global__
#define G
#define F __device__
#define INDEX (blockIdx.x*blockDim.x+threadIdx.x)
#define ADD_INT(p,v) atomicAdd(p,v)
typedef unsigned char uchar;
typedef unsigned int uint;
#else
#pragma OPENCL EXTENSION cl_khr_fp64 : enable
#pragma OPENCL FP_CONTRACT OFF
#define K __kernel
#define G __global
#define F inline
#define INDEX get_global_id(0)
#define ADD_INT(p,v) atomic_add(p,v)
#endif
typedef struct { double ax,ay,norm,complexity;float mask[64],small[16];int sides[4],direction,tone; } Brush;
typedef struct { double norm,ax,ay;float tile[64],small[16];int sides[4],straight,sum; } Tile;
typedef struct { double costs[6];int ids[6],count; } Choices;
F int imin(int a,int b){return a<b?a:b;}
F int imax(int a,int b){return a>b?a:b;}
F int iabs(int n){return n<0?-n:n;}
F double hypot2(double x,double y){
    double a=fabs(x),b=fabs(y),hi=fmax(a,b);if(hi==0)return 0;
    a/=hi;b/=hi;return hi*sqrt(a*a+b*b);
}
K void gradients(int w,int h,G const uchar* gray,G const uchar* lut,G float* mag,G float* ridge,G int* dir){
    int i=INDEX;if(i>=w*h)return;int x=i%w,y=i/w;
    mag[i]=ridge[i]=0;dir[i]=1;
    if(x<1||x>=w-1||y<1||y>=h-1)return;
    double dx=(((int)lut[gray[i+1]])-((int)lut[gray[i-1]]))*.5,dy=(((int)lut[gray[i+w]])-((int)lut[gray[i-w]]))*.5;
    mag[i]=(float)hypot2(dx,dy);dir[i]=fabs(dx)>2.4*fabs(dy)?1:fabs(dy)>2.4*fabs(dx)?w:dx*dy>0?w+1:w-1;
    int steps[4]={1,w,w-1,w+1},g=lut[gray[i]];double best=0;
    for(int k=0;k<4;k++){int s=steps[k],a=lut[gray[i-s]],b=lut[gray[i+s]];
        best=fmax(best,(double)(imin(a,b)-g));
        if(x>=2&&x<w-2&&y>=2&&y<h-2&&g<=a+2&&g<b+2)
            best=fmax(best,.82*(imin(lut[gray[i-2*s]],lut[gray[i+2*s]])-g));
    }
    ridge[i]=(float)best;
}
K void describe(int cols,int rows,int paint,G const uchar* gray,G const uchar* lut,G const float* mag,G const float* ridge,
                G const int* dir,G Tile* tiles,G uchar* sig){
    int c=INDEX;if(c>=cols*rows)return;int w=8*cols,h=8*rows,start=(c/cols)*8*w+c%cols*8;
    G Tile* t=tiles+c;t->sum=0;t->straight=0;
    for(int j=0;j<64;j++){int i=start+(j/8)*w+j%8,s=dir[i],x=i%w,y=i/w;
        double ink=0;
        if(x&&x<w-1&&y&&y<h-1){
            double m=mag[i],edge=m>=mag[i-s]&&m>mag[i+s]?m:0;
            double strength=fmax((double)ridge[i],edge*((double)ridge[i-s]+ridge[i+s]>edge?.38:1.));
            ink=fmin(1.,fmax(0.,(strength-7)/35.));
        }
        t->tile[j]=(float)ink;
        if(!(j&9)){
            int sum=lut[gray[i]]+lut[gray[i+1]]+lut[gray[i+w]]+lut[gray[i+w+1]];
            sig[16*c+(j/16)*4+(j%8)/2]=(sum+2)>>2;t->sum+=sum;
        }
    }
    for(int vertical=0;vertical<2;vertical++){
        int count=0;double sum=0,sq=0;
        for(int major=0;major<8;major++){
            double mass=0,moment=0;int first=8,last=-1;
            for(int minor=0;minor<8;minor++){double v=t->tile[vertical?minor+major*8:major+minor*8];
                if(v>.20){mass+=v;moment+=v*minor;first=imin(first,minor);last=minor;}}
            if(mass>.3&&last-first<=6){double mid=moment/mass;sum+=mid;sq+=mid*mid;count++;}
        }
        if(count>=7&&sq/count-(sum/count)*(sum/count)<.18){double center=sum/count;
            for(int j=0;j<64;j++)t->tile[j]=(float)fmax(0.,1.-fabs((vertical?j%8:j/8)-center)/1.15);
            t->straight=vertical?2:1;break;}
    }
    if(paint){
        double power=0;
        for(int i=0;i<64;++i){double v=t->tile[i];power+=v*v;}
        t->norm=sqrt(power);
        return;
    }
    double n=0,xx=0,yy=0,xy=0,x=0,y=0,power=0;
    for(int k=0;k<16;k++)t->small[k]=0;
    for(int i=0;i<64;i++){
        double v=t->tile[i];int u=i%8,b=i/8;n+=v;x+=v*u;y+=v*b;xx+=v*u*u;yy+=v*b*b;xy+=v*u*b;power+=v*v;
        int k=b/2*4+u/2;t->small[k]=(float)((double)t->small[k]+v);
    }
    double a=n!=0?xx-x*x/n:0,b=n!=0?yy-y*y/n:0,sc=fmax(1.,a+b);
    t->ax=(a-b)/sc;t->ay=n!=0?2*(xy-x*y/n)/sc:0;t->norm=sqrt(power);
    double q=0;for(int i=0;i<16;i++)q+=(double)t->small[i]*t->small[i];
    double norm=q!=0?sqrt(q):1;for(int i=0;i<16;i++)t->small[i]=(float)(t->small[i]/norm);
    for(int i=0;i<4;i++)t->sides[i]=0;
    for(int i=0;i<8;i++){
        if(fmax((double)t->tile[i*8],t->tile[i*8+1]*.55)>.27)t->sides[0]|=1<<i;
        if(fmax((double)t->tile[i*8+7],t->tile[i*8+6]*.55)>.27)t->sides[1]|=1<<i;
        if(fmax((double)t->tile[i],t->tile[8+i]*.55)>.27)t->sides[2]|=1<<i;
        if(fmax((double)t->tile[56+i],t->tile[48+i]*.55)>.27)t->sides[3]|=1<<i;
    }
}
F void pushCell(int c,int bg,G const Tile* t,G int* seen,G int* queue,int* tail){
    if(!seen[c]&&iabs(t[c].sum-bg)<36*64){seen[c]=1;queue[(*tail)++]=c;}
}
// 16321 possible sums, 128 coarse bins, and two integer history totals.
K void clearHistogram(G int* hist){int i=INDEX;if(i<16451)hist[i]=0;}
K void regionStats(int cols,int rows,int prior,G const Tile* tiles,G const uchar* sig,G const uchar* oldSig,
                   G int* seen,G int* hist){
    int c=INDEX,n=cols*rows;if(c>=n)return;
    seen[c]=0;
    if(c<cols||c>=n-cols||c%cols==0||c%cols==cols-1){
        int sum=tiles[c].sum;ADD_INT(hist+sum,1);ADD_INT(hist+16321+(sum>>7),1);
    }
    if(prior){
        int d=0;for(int j=0;j<16;++j)d+=iabs(sig[c*16+j]-oldSig[c*16+j]);
        ADD_INT(hist+16449,d);if(d>35*16)ADD_INT(hist+16450,1);
    }
}
K void regions(int cols,int rows,int prior,G const Tile* tiles,G int* seen,G int* queue,G int* hist,G int* state){
    if(INDEX)return;
    int n=cols*rows,rim=n-imax(0,cols-2)*imax(0,rows-2),count=0,coarse=0;
    while(coarse<127 && count+hist[16321+coarse]<=rim/2)count+=hist[16321+coarse++];
    int bg=coarse<<7;
    for(;bg<16320;bg++){count+=hist[bg];if(count>rim/2)break;}
    int diff=hist[16449],changed=hist[16450];
    state[0]=bg;state[1]=prior&&diff<=n*30*16&&changed<=n*.46;
    int tail=0;
    for(int y=0;y<rows;y++){pushCell(y*cols,bg,tiles,seen,queue,&tail);pushCell(y*cols+cols-1,bg,tiles,seen,queue,&tail);}
    for(int x=0;x<cols;x++){pushCell(x,bg,tiles,seen,queue,&tail);pushCell(n-cols+x,bg,tiles,seen,queue,&tail);}
    for(int j=0;j<tail;j++){int c=queue[j];if(c%cols)pushCell(c-1,bg,tiles,seen,queue,&tail);
        if(c%cols<cols-1)pushCell(c+1,bg,tiles,seen,queue,&tail);if(c>=cols)pushCell(c-cols,bg,tiles,seen,queue,&tail);
        if(c+cols<n)pushCell(c+cols,bg,tiles,seen,queue,&tail);}
}
F double fit(G const Tile* t,G const Brush* g){
    double exact=0,gain=0;for(int i=0;i<64;i++)exact+=(double)t->tile[i]*g->mask[i];
    for(int by=0;by<8;by+=4)for(int bx=0;bx<8;bx+=4){
        double center=0,up=0,down=0,left=0,right=0;
        for(int y=by;y<by+4;y++)for(int x=bx;x<bx+4;x++){
            int i=8*y+x;double v=g->mask[i];center+=v*t->tile[i];if(y)up+=v*t->tile[i-8];
            if(y<7)down+=v*t->tile[i+8];if(x)left+=v*t->tile[i-1];if(x<7)right+=v*t->tile[i+1];}
        gain+=fmax(0.,fmax(fmax(up,down),fmax(left,right))-center-.32);}
    return 1.-(exact+.38*gain)/(t->norm*g->norm);
}
F void insert(int id,double cost,int* ids,double* costs,int* count,int limit){
    int j=*count;if(j==limit){if(cost>=costs[j-1])return;j--;}else (*count)++;
    while(j>0&&costs[j-1]>cost){costs[j]=costs[j-1];ids[j]=ids[j-1];j--;}
    ids[j]=id;costs[j]=cost;
}
K void candidates(int cols,int rows,int paint,int brushCount,G const Brush* brushes,G const Tile* tiles,
    G const int* outside,G const int* state,G const uchar* sig,G const uchar* oldSig,G const uchar* oldFill,
    G const uint* oldIds,G const uchar* allowed,G Choices* lists,G uint* chosen,G uchar* fill){
    int c=INDEX,n=cols*rows;if(c>=n)return;G const Tile* t=tiles+c;
    int prior=-1,oldTone=0;double weight=0;
    if(state[1]){int best=999999,from=c;
        for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){
            int x=c%cols+dx,k=c+dy*cols+dx;if(x<0||x>=cols||k<0||k>=n)continue;
            int d=48*(iabs(dx)+iabs(dy));for(int j=0;j<16;j++)d+=iabs(sig[16*c+j]-oldSig[16*k+j]);
            if(d<best){best=d;from=k;}}
        if(best<21*16){prior=oldIds[from];oldTone=oldFill[from];weight=.105*(1.-best/(16.*21));}}
    int bg=state[0],shade=outside[c]?0:bg>=90*64?bg-t->sum:t->sum-bg,tone=0;
    if(t->norm<1.5&&shade>56*64){
        tone=1;int levels[3]={85,120,155};for(int j=0;j<3;j++){
            int margin=oldTone==0?0:oldTone>tone?-6:6;if(shade<(levels[j]+margin)*64)break;tone++;}}
    fill[c]=tone;if(paint){fill[c]=allowed[c]?tone:0;return;}
    int ids[6],count=0;double costs[6];
    if(tone){
        for(int g=1;g<brushCount;g++)if(brushes[g].tone==tone){insert(g,.05-(prior==g?weight:0),ids,costs,&count,6);break;}
        insert(0,.33-(prior==0?weight:0),ids,costs,&count,6);
    }else{
        insert(0,fmin(.94,fmax(.05,.23+.145*t->norm))-(prior==0?weight:0),ids,costs,&count,6);
        if(t->norm>=.65){
            int shortlist[13],length=0;double quick[13];
            for(int k=1;k<brushCount;k++){G const Brush* g=brushes+k;
                if(t->straight&&t->straight!=(g->direction&3))continue;
                double dot=0;for(int j=0;j<16;j++)dot+=(double)t->small[j]*g->small[j];
                double a=t->ax-g->ax,b=t->ay-g->ay;
                insert(k,1.-dot+.23*sqrt(a*a+b*b)+g->complexity,shortlist,quick,&length,12);}
            if(!t->straight&&prior>0&&prior<brushCount){
                int found=0;for(int j=0;j<length;j++)found|=shortlist[j]==prior;if(!found)shortlist[length++]=prior;}
            for(int j=0;j<length;j++){int k=shortlist[j];G const Brush* g=brushes+k;
                double cost=fit(t,g)+.23*hypot2(t->ax-g->ax,t->ay-g->ay)+g->complexity+((g->direction&4)?.014:0)+.018;
                insert(k,cost-(prior==k?weight:0),ids,costs,&count,6);}
        }
    }
    lists[c].count=count;for(int j=0;j<count;j++){lists[c].ids[j]=ids[j];lists[c].costs[j]=costs[j];}
    chosen[c]=ids[0];
}
F int expand8(int a){return (a|(a<<1)|(a>>1))&255;}
F double seam(int a,int b,int s,int t){
    int crossing=expand8(s)&expand8(t);if(!crossing)return 0;
    int l=expand8(a)&crossing,r=expand8(b)&crossing;return l&r?-.15:(l||r)?.10:.17;
}
K void solveRows(int cols,int rows,int pass,int begin,G const Tile* tiles,G const Brush* brushes,
                 G const Choices* lists,G uint* chosen,G uchar* back){
    if(INDEX)return;
    for(int r=begin;r<imin(rows,begin+4);r++){
        int y=pass?rows-1-r:r;double last[6],next[6];int length=0;
        for(int x=0;x<cols;x++){int c=y*cols+x;G const Choices* l=lists+c;
            for(int j=0;j<l->count;j++){
                G const Brush* g=brushes+l->ids[j];double v=l->costs[j];
                if(y)v+=seam(brushes[chosen[c-cols]].sides[3],g->sides[2],tiles[c-cols].sides[3],tiles[c].sides[2]);
                if(pass&&y+1<rows)v+=seam(g->sides[3],brushes[chosen[c+cols]].sides[2],tiles[c].sides[3],tiles[c+cols].sides[2]);
                double best=0;if(x){best=1e300;
                    for(int k=0;k<length;k++){double p=last[k]+seam(brushes[lists[c-1].ids[k]].sides[1],g->sides[0],tiles[c-1].sides[1],tiles[c].sides[0]);
                        if(p<best){best=p;back[6*x+j]=k;}}}
                next[j]=v+best;
            }
            length=l->count;for(int j=0;j<length;j++)last[j]=next[j];
        }
        int best=0;for(int j=1;j<length;j++)if(last[j]<last[best])best=j;
        for(int x=cols-1;x>=0;x--){int c=y*cols+x;chosen[c]=lists[c].ids[best];if(x)best=back[x*6+best];}
    }
}

