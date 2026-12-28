// Native, single-channel specializations used by MSED only. No runtime callbacks.
// Blur uses REFLECT_101. Canny and the two derivative maps share one Sobel pass.
inline void GaussianBlur(Mat a,Mat &b,Size,int){
 const int w=a.cols,h=a.rows;
 vector<unsigned short> tmp(w*h);
 for(int y=0;y<h;y++){
  auto p=a.data+y*w; auto q=tmp.data()+y*w;
  q[0]=2*(p[0]+p[1]);q[w-1]=2*(p[w-1]+p[w-2]);
  for(int x=1;x<w-1;x++)q[x]=p[x-1]+p[x]*2+p[x+1];
 }
 for(int y=0;y<h;y++){
  auto q=tmp.data()+y*w, u=y?q-w:q+w,d=y<h-1?q+w:q-w;
  auto p=b.data+y*w;for(int x=0;x<w;x++)p[x]=(u[x]+2*q[x]+d[x]+8)>>4;
 }
}
inline void resize(Mat a,Mat&b,Size s,int,int){
 if(a.cols==s.x && a.rows==s.y){b=a;return;}
 b=Mat(s.y,s.x,1);
 if(a.cols%s.x==0 && a.rows%s.y==0){
  int dx=a.cols/s.x,dy=a.rows/s.y;
  for(int y=0;y<s.y;y++){
   auto p=a.data+(dy*y+dy/2-1)*a.cols+dx/2-1;
   for(int x=0;x<s.x;x++,p+=dx)b.data[y*s.x+x]=(p[0]+p[1]+p[a.cols]+p[a.cols+1]+2)>>2;
  }
  return;
 }
 // INTER_LINEAR 8u two-stage fixed-point arithmetic for odd pyramid dimensions.
 for(int y=0;y<s.y;y++){
  float fy=(y+.5)*a.rows/s.y-.5;int j=int(fy);fy-=j;
  int v=lrint(fy*2048);
  for(int x=0;x<s.x;x++){
   float fx=(x+.5)*a.cols/s.x-.5;int i=int(fx);fx-=i;
   int u=lrint(fx*2048);
   auto p=a.data+j*a.cols+i;
   int t0=(p[0]*(2048-u)+p[1]*u)>>4;
   int t1=(p[a.cols]*(2048-u)+p[a.cols+1]*u)>>4;
   b.data[y*s.x+x]=(((t0*(2048-v))>>16)+((t1*v)>>16)+2)>>2;
  }
 }
}
inline thread_local Mat sx,sy;
inline void Sobel(Mat,Mat &out,int,int x,int,int,int,int,int){out=x?sx:sy;}
inline void Canny(Mat a,Mat&out,double low,double high,int,bool){
 const int w=a.cols,h=a.rows,S=w+2;
 sx=Mat(h,w,2);sy=Mat(h,w,2);out=Mat(h,w,1);
 vector<short> mag(S*(h+2));vector<unsigned char> flags(mag.size());vector<int> q;
 auto dx=(short*)sx.data,dy=(short*)sy.data;
 for(int y=0;y<h;y++){
  auto p=a.data+y*w,u=y?p-w:p,d=y+1<h?p+w:p;
  auto calc=[&](int x,int l,int r){
   int gx=(u[r]-u[l])+2*(p[r]-p[l])+(d[r]-d[l]),gy=d[l]+2*d[x]+d[r]-u[l]-2*u[x]-u[r];
   dx[y*w+x]=gx;dy[y*w+x]=gy;mag[(y+1)*S+1+x]=abs(gx)+abs(gy);
  };
  calc(0,0,1);for(int x=1;x<w-1;x++)calc(x,x-1,x+1);calc(w-1,w-2,w-1);
 }
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){
  int j=(y+1)*S+1+x,m=mag[j];if(m<=low)continue;
  int a=dx[y*w+x],b=dy[y*w+x],u=abs(a),v=abs(b)<<15;
  int t=u*13573;
  if(v<t){if(m<=mag[j-1]||m<mag[j+1])continue;}
  else if(v>t+(u<<16)){if(m<=mag[j-S]||m<mag[j+S])continue;}
  else {int s=(a^b)<0?-1:1;if(m<=mag[j-S-s]||m<=mag[j+S+s])continue;}
  if(m>high){flags[j]=2;q.push_back(j);}else flags[j]=1;
 }
 const int diff[]={-S-1,-S,-S+1,-1,1,S-1,S,S+1};
 while(!q.empty()){
  int j=q.back();q.pop_back();
  for(int d:diff)if(flags[j+d]==1){flags[j+d]=2;q.push_back(j+d);}
 }
 for(int y=0;y<h;y++)for(int x=0;x<w;x++)out.data[y*w+x]=flags[(y+1)*S+1+x]==2?255:0;
}
}
