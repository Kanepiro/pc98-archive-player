#pragma once
namespace aa5 {
constexpr wchar_t allowed[]=L"─－￣＿ー二│｜ｉｌ／＼ノヽ人八（）⌒しつく┌┐└┘∧∨○∪∩～";
constexpr int blank=126, stride=64, maxK=12;
using Sides=array<u8,4>;
struct Options {int k,delta;};
struct Choice{int id,d;};
struct List {int n=0;Choice a[maxK];};
inline int expanded(int b){return (b|(b<<1)|(b>>1))&255;}
inline int seam(int a,int b,int s,int t){
 int cross=expanded(s)&expanded(t);if(!cross)return 0;
 int l=expanded(a)&cross,r=expanded(b)&cross;
 return (l&r)?-15:(l||r)?10:17;
}
// Mode 6 contacts on 8x8 coverage bins. Use integer thresholds at the two boundaries.
Sides contacts(const u8* code,int threshold){
 int bin[64]={};
 for(int y=0;y<20;y++)for(int x=0;x<20;x++){
  int b=y*20+x;
  if(code[b/8]&(1<<(b&7)))bin[((2*y+1)/5)*8+(2*x+1)/5]++;
 }
 Sides side{};
 auto test=[&](int i,int j){
  auto area=[](int i){return (2+(i&1))*(2+((i/8)&1));};
  return bin[i]*100>threshold*area(i)||bin[j]*55>threshold*area(j);
 };
 for(int i=0;i<8;i++){
  if(test(i*8,i*8+1))side[0]|=1<<i;
  if(test(i*8+7,i*8+6))side[1]|=1<<i;
  if(test(i,i+8))side[2]|=1<<i;
  if(test(56+i,48+i))side[3]|=1<<i;
 }
 return side;
}
struct ShapeBank{
 int cols,rows,w,n;
 vector<Glyph> atlas;
 
 B codes,queries;
 vector<Sides> sides,source;
 vector<List> lists;
 vector<int> ids,dist;
 vector<int> labels;
 vector<array<int,maxK>> back;
 double splitTime=0,search=0,stable=0;
 Q emptyCount=0,total=0;
 ShapeBank(int width,int height,const vector<Glyph>& choices):
  cols(width/20),rows(height/20),w(width),n(cols*rows),atlas(choices),
  codes(blank*stride),queries(n*stride),sides(blank+1),source(n),lists(n),ids(n),dist(n*maxK),labels(n*maxK),back(cols){
  wstring_view pal(palette);
  check(pal.size()==40&&pal.back()==L'　'&&width%20==0&&height%20==0,"grid");
  for(int i=0;i<blank;i++){
   auto g=atlas.at(i);auto k=pal.find(g.ch);check(k<39,"shift-palette");
   int area=0;auto dst=codes.data()+i*stride;
   for(int y=0;y<20;y++)for(int x=0;x<20;x++){
    if(u8(masks[k*400+y*20+x])<76)continue;
    int r=y+g.y,s=x+g.x;if(unsigned(r)>=20||unsigned(s)>=20)continue;
    int bit=r*20+s;dst[bit/8]|=1u<<(bit%8);area++;
   }
   check(area>0,"empty glyph");sides[i]=contacts(dst,22);
  }
  atlas.push_back(Glyph{});
 }
 int query(const B& ink,int k){
  double t=elapsed();check(ink.size()==400*n&&k>0&&k<=maxK,"mask");
  int active=0;
  for(int i=0;i<n;i++){
   auto dst=queries.data()+active*stride;memset(dst,0,stride);
   auto p=ink.data()+i/cols*20*w+i%cols*20;
   bool any=false;
   for(int y=0;y<20;y++,p+=w){
    for(int x=0;x<20;x++)if(p[x]){int b=y*20+x;dst[b/8]|=1<<(b&7);any=true;}
   }
   if(!any){source[i]={};continue;}
   source[i]=contacts(dst,27);ids[active++]=i;
  }
  emptyCount+=n-active;total+=n;splitTime+=elapsed()-t;t=elapsed();
  for(int a=0;a<active;a++){
   const u8* q=queries.data()+a*stride;
   auto out=dist.data()+a*k;auto ix=labels.data()+a*k;
   fill_n(out,k,401);fill_n(ix,k,blank);
   for(int g=0;g<blank;g++){
    int d=0;
    const u8* glyph=codes.data()+g*stride;
    for(int b=0;b<56;b+=8){
     uint64_t x,y;memcpy(&x,q+b,8);memcpy(&y,glyph+b,8);
     d+=__builtin_popcountll(x^y);
    }
    if(d>=out[k-1])continue;
    int p=k-1;
    while(p&&d<out[p-1]){out[p]=out[p-1];ix[p]=ix[p-1];--p;}
    out[p]=d;ix[p]=g;
   }
  }
  search+=elapsed()-t;return active;
 }
 // Fixed vertical neighbours, exact left-to-right row DP, then reverse row order.
 // Pair ordering enforces seam priority over total Hamming cost without weights.
 void layout(B& chosen){
  using Cost=pair<int,int>;
  array<Cost,maxK> prev,next;
  for(int pass=0;pass<2;pass++)for(int r=0;r<rows;r++){
   int y=pass?rows-1-r:r,begin=y*cols;
   for(int x=0;x<cols;x++){
    int i=begin+x;auto& l=lists[i];
    for(int j=0;j<l.n;j++){
     auto [g,d]=l.a[j];int vertical=0;
     if(y)vertical+=seam(sides[chosen[i-cols]][3],sides[g][2],source[i-cols][3],source[i][2]);
     if(pass&&y+1<rows)vertical+=seam(sides[g][3],sides[chosen[i+cols]][2],source[i][3],source[i+cols][2]);
     Cost best={0,0};
     if(x){
      best={INT_MAX,INT_MAX};
      for(int a=0;a<lists[i-1].n;a++){
       auto cost=prev[a];cost.first+=seam(sides[lists[i-1].a[a].id][1],sides[g][0],source[i-1][1],source[i][0]);
       if(cost<best){best=cost;back[x][j]=a;}
      }
     }
     next[j]={best.first+vertical,best.second+d};
    }
    swap(prev,next);
   }
   int j=min_element(prev.begin(),prev.begin()+lists[begin+cols-1].n)-prev.begin();
   for(int x=cols-1;x>=0;x--){chosen[begin+x]=lists[begin+x].a[j].id;if(x)j=back[x][j];}
  }
 }
 void select(int count,int k,Options opt,B& history){
  auto t=elapsed();
  check(opt.k<=k&&opt.k>0&&history.size()==n,"select");
  for(auto& l:lists){l.n=1;l.a[0]={blank,0};}
  for(int a=0;a<count;a++){
   int i=ids[a],first=a*k,old=history[i];auto& l=lists[i];l.n=0;
   bool same=false;
   for(int j=first;j<first+opt.k&&dist[j]<=dist[first]+opt.delta;j++){
    int id=int(labels[j]);
    if(old==id){l.n=1;l.a[0]={id,dist[j]};break;}
    bool match=atlas[id].ch==atlas[old].ch;
    if(match&&!same){l.n=0;same=true;}
    if(match||!same)l.a[l.n++]={id,dist[j]};
   }
  }
  for(int i=0;i<n;i++)history[i]=lists[i].a[0].id;
  layout(history);
 }
};
}
