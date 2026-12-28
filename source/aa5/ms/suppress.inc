// MSED multi-scale non-max suppression. The same integer contrasts can be
// kept in units of 1/scale until the threshold comparison. Only visit the
// support of a coarse edge. The four tie-breaking probes retain reference order.
void MSED::MSNonMaximumSuppression(cv::Mat image,cv::Mat small,vector<vector<cv::Point>>& chains,
 double tolerance,int scale,cv::Mat& result,cv::Mat& orient){
 int w=small.cols,h=small.rows;
 result=cv::Mat(rows,cols,4);orient=cv::Mat(rows,cols,1);
 const auto sx=(short*)cv::sx.data,sy=(short*)cv::sy.data;
 if(scale==1){
  for(auto &chain:chains)for(auto p:chain){
   int i=p.y*w+p.x;orient.data[i]=abs(sx[i])<=abs(sy[i]);
  }
  return;
 }
 vector<int> label(w*h);vector<uchar> dir(w*h),support(w*h);
 double t1=tan(CV_PI/8),t3=tan(CV_PI*3/8);
 for(int j=0;j<chains.size();j++)for(auto p:chains[j]){
  int i=p.y*w+p.x;label[i]=j+1;
  double t=sy[i]/(sx[i]+MIN_FLOAT);
  dir[i]=abs(t)<t1?0:t>=t1&&t<=t3?1:t>=-t3&&t<=-t1?2:3;
  for(int y=max(0,p.y-1);y<=min(h-1,p.y+1);y++)
   for(int x=max(0,p.x-1);x<=min(w-1,p.x+1);x++)support[y*w+x]=1;
 }
 const int offset[]={1,cols+1,cols-1,cols};
 vector<unsigned short> g(cols*rows);
 vector<int> active;vector<uchar> axes;
 auto output=(int*)result.data;
 int step[8];
 for(int x=0;x<scale;x++)step[x]=x<.3*scale?-1:x>.7*scale?1:0;
 for(int y=1;y<h-1;y++)for(int x=1;x<w-1;x++){
  int j=y*w+x;if(!support[j])continue;
  for(int dy=0;dy<scale;dy++){
   int yy=y*scale+dy,oy=w*step[dy];
   for(int dx=0;dx<scale;dx++){
    int k=j;
    if(!label[k])k=j+step[dx];
    if(!label[k])k=j+oy;
    if(!label[k])k=j+oy+step[dx];
    if(!label[k])continue;
    int i=yy*cols+x*scale+dx;int d=offset[dir[k]],sum=0;
    auto s=image.data+i;
    for(int t=1;t<=scale;t++)sum+=s[d*t]-s[-d*t];
    if(!sum)continue;
    g[i]=abs(sum);active.push_back(i);axes.push_back(dir[k]);
    orient.data[i]=abs(sx[k])<=abs(sy[k]);output[i]=label[k];
   }
  }
 }
 for(int m=0;m<active.size();m++){
  int i=active[m],d=offset[axes[m]],limit=g[i]+int(tolerance*scale);
  for(int t=-scale;t<=scale;t++)if(g[i+t*d]>limit){output[i]=0;break;}
 }
}
