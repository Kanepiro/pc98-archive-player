#pragma once
#include <memory>
#include <algorithm>
#include <iostream>
#include <cmath>
#include <vector>
#include <cstring>
using namespace std;
using uchar=unsigned char;
enum{CV_8UC1=1,CV_16S=2,CV_8UC3=3,CV_64FC1=8,CV_BGR2GRAY,CV_RGB2GRAY};
constexpr double CV_PI=3.141592653589793;
namespace cv{
enum{BORDER_REPLICATE=1};
struct Point{int x,y;Point(int a=0,int b=0):x(a),y(b){}bool operator==(Point b)const{return x==b.x&&y==b.y;}};
using Size=Point;
struct Scalar{int v;Scalar(int x,int b=0,int c=0):v(x){}static Scalar all(int x){return Scalar(x);}};
// Reuse bounded per-thread scratch. Zero initialization still happens on every Mat construction.
struct Cache {
 vector<pair<int,uchar*>> free;
 ~Cache(){for(auto &v:free)delete[] v.second;}
};
inline thread_local Cache buffers;
inline uchar* allocate(int n){
 auto& f=buffers.free;
 for(int i=int(f.size())-1;i>=0;i--)if(f[i].first==n){
  auto p=f[i].second;f[i]=f.back();f.pop_back();return p;
 }
 return new uchar[n];
}
struct recycle{int n;void operator()(uchar*p)const{
 if(buffers.free.size()<64)buffers.free.emplace_back(n,p);else delete[]p;
}};
struct Mat{
int rows=0,cols=0,t=1;shared_ptr<uchar[]> p;uchar*data=nullptr;
int n()const{return rows*cols*t;}
Mat()=default;
Mat(int h,int w,int type,Scalar v=0):rows(h),cols(w),t(type),p(allocate(h*w*t),recycle{h*w*t}),data(p.get()){
if(t==8&&v.v)fill_n((double*)data,w*h,v.v);else memset(data,v.v,n());}
static Mat zeros(int h,int w,int t){return Mat(h,w,t);}
int channels(){return t==3?3:1;}
void release(){*this=Mat();}
void copyTo(Mat &b)const{if(!b.data||b.n()!=n())b=Mat(rows,cols,t);memcpy(b.data,data,n());}
template<class T>T& at(int i,int j){return ((T*)data)[i*cols+j];}
void operator*=(int x){for(int i=0;i<n();i++)data[i]*=x;}
void operator/=(int x){for(int i=0;i<n();i++)data[i]/=x;}
};
inline void absdiff(Mat a,Mat b,Mat d){for(int i=0;i<a.n();i++)d.data[i]=abs(a.data[i]-b.data[i]);}
inline int countNonZero(Mat a){return a.n()-count(a.data,a.data+a.n(),0);}
#include "filters.inc"

#include <cassert>
