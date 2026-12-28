// 5px AA. Inputs are a full padded 20px grid, a 39-glyph coverage atlas and previous shape IDs.
#include <vector>
#include <algorithm>
#include <array>
#include <memory>
#include <string_view>
#include <climits>
#include <cstdint>
#include <cstring>
using namespace std;
using u8=uint8_t;using B=vector<u8>;using Q=long long;
struct Glyph{wchar_t ch=L'　';int x=0,y=0;};
#include "glyphs.h"
static u8 masks[39*400];
static double elapsed(){return 0;}
static void check(bool valid,const char*){if(!valid)__builtin_trap();}
#include "edges.hpp"
#include "search.hpp"
static unique_ptr<aa5::ShapeBank> bank;
static unique_ptr<aa5::Mask> mask;
static B history;
static B rgba,old;
extern "C" {
u8* atlas(){return masks;}
u8* setup(int w,int h){
 if(w<20||h<20||w>20000||h>20000||int64_t(w)*h>20000000||w%20||h%20)return nullptr;
 bank.reset();mask.reset();cv::sx.release();cv::sy.release();
 auto& f=cv::buffers.free;for(auto& e:f)delete[] e.second;f.clear();
 vector<Glyph> glyphs(begin(placements),end(placements));
 bank=make_unique<aa5::ShapeBank>(w,h,glyphs);
 mask=make_unique<aa5::Mask>(w,h);
 history.assign(bank->n,aa5::blank);
 old.clear();rgba.resize(w*h*4);return rgba.data();
}
u8* state(){return history.data();}
const Glyph* chars(){return placements;}
int different(){
 if(!old.empty()&&!memcmp(old.data(),rgba.data(),rgba.size()))return 0;
 old=rgba;return 1;
}
void detect(){
 const int n=mask->w*mask->h;
 for(int i=0;i<n;i++){
  auto p=&rgba[4*i];mask->ink[i]=(9798*p[0]+19235*p[1]+3735*p[2]+16384)>>15;
 }
 mask->detect(mask->ink,false);
}
void clean(){mask->prepare();}
void match(){
 int active=bank->query(mask->ink,8);
 bank->select(active,8,{8,8},history);
}
}
