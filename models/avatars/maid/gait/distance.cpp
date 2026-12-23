// Closest distance between two triangle soups. Coordinates in mm. Static
// partitions in rest space, refit bounds after linear blend skinning per pose.
#include <algorithm>
#include <cmath>
#include <vector>
#include <numeric>
using namespace std;
struct V { double p[3]; double operator[](int i)const{return p[i];}
 V operator-(V b)const{return{p[0]-b[0],p[1]-b[1],p[2]-b[2]};}
 V operator+(V b)const{return{p[0]+b[0],p[1]+b[1],p[2]+b[2]};}
 V operator*(double f)const{return{p[0]*f,p[1]*f,p[2]*f};}
};
inline double dot(V a,V b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
inline double sq(V a){return dot(a,a);}
inline V cross(V a,V b){return{a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]};}
inline double sat(double t){return min(1.,max(0.,t));}
inline double seg(V a,V b,V c,V d){
 V u=b-a,v=d-c,w=a-c;double uu=sq(u),vv=sq(v),uv=dot(u,v),uw=dot(u,w),vw=dot(v,w),det=uu*vv-uv*uv;
 double s=det>1e-14?sat((uv*vw-vv*uw)/det):0;
 double t=vv>0?sat((s*uv+vw)/vv):0;
 s=uu>0?sat((t*uv-uw)/uu):0;
 return sq(w+u*s-v*t);
}
struct Tri{V a[3]; V n; double d;
 void set(V *v,int *ix){
  for(int i=0;i<3;i++)a[i]=v[ix[i]];
  n=cross(a[1]-a[0],a[2]-a[0]);d=sq(n);
 }
 bool inside(V p)const{
  for(int i=0;i<3;i++)if(dot(cross(a[(i+1)%3]-a[i],p-a[i]),n)<-1e-12*d)return false;
  return true;
 }
 double surface(const Tri &other,double best)const{
  if(d<1e-22)return best;
  for(int i=0;i<3;i++){
   V p=other.a[i],q=other.a[(i+1)%3];
   double x=dot(p-a[0],n),y=dot(q-a[0],n);
   if(x*x<d*best&&inside(p))best=x*x/d;
   if(x*y<0&&inside(p+(q-p)*(x/(x-y))))return 0;
  }
  return best;
 }
 double dist(const Tri&o,double best)const{
  best=surface(o,best);best=o.surface(*this,best);
  for(int i=0;i<3&&best>0;i++)for(int j=0;j<3;j++)best=min(best,seg(a[i],a[(i+1)%3],o.a[j],o.a[(j+1)%3]));
  return best;
 }
};
struct Box{
 V lo={1e10,1e10,1e10},hi={-1e10,-1e10,-1e10};
 void add(V v){for(int j=0;j<3;j++){lo.p[j]=min(lo[j],v[j]);hi.p[j]=max(hi[j],v[j]);}}
 double dist(const Box&b)const{double d=0;for(int i=0;i<3;i++){double q=max(0.,max(lo[i]-b.hi[i],b.lo[i]-hi[i]));d+=q*q;}return d;}
};
struct Node{int start,end,l=-1,r=-1;Box box;};
struct Tree{
 vector<Node> nodes;vector<int> order,ix;vector<Tri> tri;vector<Box> bounds;
 int build(int i,int j,V*v){
  int own=nodes.size();nodes.push_back({i,j});
  if(j-i<=4)return own;
  Box b;for(int k=i;k<j;k++)for(int d=0;d<3;d++)b.add(v[ix[3*order[k]+d]]);
  V s=b.hi-b.lo;int axis=s[0]<s[1]?1:0;if(s[axis]<s[2])axis=2;
  auto key=[&](int a){return v[ix[a*3]][axis]+v[ix[a*3+1]][axis]+v[ix[a*3+2]][axis];};
  int m=(i+j)/2;
  nth_element(order.begin()+i,order.begin()+m,order.begin()+j,[&](int a,int b){return key(a)<key(b);});
  int l=build(i,m,v), r=build(m,j,v);
  nodes[own].l=l;nodes[own].r=r;return own;
 }
 Tree(int n,int*idx,V*v):order(n),ix(idx,idx+3*n),tri(n),bounds(n){
  iota(order.begin(),order.end(),0);build(0,n,v);
 }
 void refit(V*v){
  for(int i=0;i<tri.size();i++){tri[i].set(v,ix.data()+3*i);Box b;for(V p:tri[i].a)b.add(p);bounds[i]=b;}
  for(int i=(int)nodes.size()-1;i>=0;i--){
   auto &n=nodes[i];Box b;
   if(n.l<0){for(int j=n.start;j<n.end;j++){const Box&bb=bounds[order[j]];b.add(bb.lo);b.add(bb.hi);}}
   else{b=nodes[n.l].box;b.add(nodes[n.r].box.lo);b.add(nodes[n.r].box.hi);}
   n.box=b;
  }
 }
};
struct Query{
 Tree &a,&b;double best=1e18;int ia=-1,ib=-1,collisions=0;
 void search(int x,int y){
  auto &f=a.nodes[x],&g=b.nodes[y];
  if(f.box.dist(g.box)>best)return;
  if(f.l<0&&g.l<0){
   for(int i=f.start;i<f.end;i++)for(int j=g.start;j<g.end;j++){
    int u=a.order[i],v=b.order[j];
    if(a.bounds[u].dist(b.bounds[v])>best)continue;
    double d=a.tri[u].dist(b.tri[v],best+1e-12);
    if(d<best){best=d;ia=u;ib=v;}
    if(d<1e-14)collisions++;
   }
  }else if(g.l<0||(f.l>=0&&f.end-f.start>=g.end-g.start)){
   bool first=a.nodes[f.l].box.dist(g.box)<a.nodes[f.r].box.dist(g.box);
   search(first?f.l:f.r,y);search(first?f.r:f.l,y);
  }else{
   bool first=b.nodes[g.l].box.dist(f.box)<b.nodes[g.r].box.dist(f.box);
   search(x,first?g.l:g.r);search(x,first?g.r:g.l);
  }
 }
};
extern "C" Tree* init(int n,int*ix,V*v){return new Tree(n,ix,v);}
extern "C" void refit(Tree*t,V*p){t->refit(p);}
extern "C" void release(Tree*t){delete t;}
extern "C" double gap(Tree*a,Tree*b,int*res){
 Query q{*a,*b};q.search(0,0);res[0]=q.ia;res[1]=q.ib;res[2]=q.collisions;return sqrt(q.best);
}
