/* M-subspace counter, independent C implementation. GCC/MinGW x64, OpenMP. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <ctype.h>
#include <omp.h>
#include <windows.h>
#include <shellapi.h>
#include <stdatomic.h>

enum { MAXN=26, SEARCH=MAXN, LIMBS=6 };
typedef uint32_t U;
typedef struct { U w[LIMBS]; } Big;
typedef struct { U row[MAXN]; int rank; } Space;
static _Atomic int g_abort;
/* The lab reads hexadecimal truth tables MSB-first. Keep v3.3 as the CLI default. */
static int hex_msb;
static void (*g_sink)(const char *);
static _Atomic(const char *) progress;
static void out(const char *fmt, ...) {
    char line[2048];
    va_list ap; va_start(ap,fmt); vsnprintf(line,sizeof line,fmt,ap); va_end(ap);
    if (g_sink) g_sink(line); else { fputs(line,stdout); fflush(stdout); }
}
static void phase(const char *s) { atomic_store(&progress,s); }
static U bit(int j) { return 1u<<j; }
static int high(U x) { return 31-__builtin_clz(x); } /* x != 0 */

/* Every count <= G(26,13) < 2^171. Only nonnegative products/sums. */
static Big number(uint64_t x) {
    Big a={{0}};
    for(int j=0;j<2;j++,x>>=32) a.w[j]=(U)x;
    return a;
}
static Big plus(Big a,Big b) {
    uint64_t t=0;
    for(int i=0;i<LIMBS;i++) { t+= (uint64_t)a.w[i]+b.w[i]; a.w[i]=(U)t; t>>=32; }
    if(t) abort();
    return a;
}
static Big times(Big a,Big b) {
    Big c={{0}};
    for(int i=0;i<LIMBS;i++) if(a.w[i]) {
        uint64_t carry=0;
        for(int j=0;j<LIMBS;j++) {
            uint64_t t=(uint64_t)a.w[i]*b.w[j]+carry;
            if(i+j>=LIMBS) { if(t) abort(); break; }
            t+=c.w[i+j]; c.w[i+j]=(U)t; carry=t>>32;
        }
        if(carry) abort();
    }
    return c;
}
static Big shift(Big a,int k) {
    Big b={{0}}; b.w[k/32]=bit(k%32); return times(a,b);
}
static void print_count(int m,Big a) {
    char buf[64]; int p=63; buf[p]=0; U left;
    do {
        uint64_t t=0; left=0;
        for(int j=LIMBS-1;j>=0;j--) {
            t=(t<<32)|a.w[j]; a.w[j]=(U)(t/10); left|=a.w[j]; t%=10;
        }
        buf[--p]=(char)('0'+t);
    } while(left);
    out(">> m = %2d : %s\n",m,buf+p);
}
static Big gauss[MAXN+1][MAXN+1];
static void init_gauss(int n) {
    for(int i=0;i<=n;i++) {
        gauss[i][0]=number(1);
        for(int j=1;j<=i;j++)
            gauss[i][j]=plus(gauss[i-1][j],shift(gauss[i-1][j-1],i-j));
    }
}
/* Lift from a complement of d global linear structures. */
static void lift(int lo,int hi,int d,int q,const Big *base) {
    for(int m=lo;m<=hi;m++) {
        Big ans=number(0);
        for(int i=0;i<=q && i<=m;i++) {
            int k=m-i;
            if(k<=d) ans=plus(ans,shift(times(gauss[d][k],base[i]),i*(d-k)));
        }
        print_count(m,ans);
    }
}

/* Highest set bit is the pivot. Triangular form suffices. */
static void insert(Space *s,U v) {
    while(v) {
        int k=high(v);
        if(!s->row[k]) { s->row[k]=v; s->rank++; return; }
        v^=s->row[k];
    }
}
/* Nullspace basis ordered by increasing leading FREE column. */
static int kernel(const Space *s,int n,U *basis,U *freebits) {
    int d=0;
    for(int j=0;j<n;j++) if(!s->row[j]) {
        U v=bit(j);
        for(int k=j+1;k<n;k++)
            if(__builtin_parity(v&s->row[k])) v|=bit(k);
        basis[d]=v; freebits[d++]=bit(j);
    }
    return d;
}
static int anf(unsigned char *c,int n,Space *polar) {
    U len=bit(n), rows[MAXN]={0}; int deg=0;
    for(U b=1;b<len;b*=2) {
        if(g_abort) return 0;
        for(U i=0;i<len;i+=2*b)
            for(U j=0;j<b;j++) c[i+b+j]^=c[i+j];
    }
    for(U i=1;i<len;i++) if(c[i]) {
        int w=__builtin_popcount(i);
        if(w>deg) deg=w;
        if(w==2) { int a=__builtin_ctz(i),b=high(i); rows[a]|=bit(b); rows[b]|=bit(a); }
    }
    for(int j=0;j<n;j++) insert(polar,rows[j]);
    return deg;
}
static void quadratic(int n,int rank,int lo,int hi) {
    int r=rank/2,d=n-rank; Big base[MAXN+1]={0},prod=number(1);
    for(int i=0;i<=r;i++) {
        if(i) prod=times(prod,number(bit(r-i+1)+1));
        base[i]=times(gauss[r][i],prod);
    }
    out("辛型秩   : rank(B_f) = %d   根空间维数 = %d\n",rank,d);
    lift(lo,hi,d,rank,base);
}
static void fwht(int *w,U len) {
    for(U h=1;h<len;h*=2)
        for(U i=0;i<len;i+=2*h) {
            int *a=w+i,*b=a+h;
            for(U j=0;j<h;j++) { int x=a[j],y=b[j]; a[j]=x+y; b[j]=x-y; }
        }
}
/* D_b f constant iff b annihilates all pairwise differences in supp(W_f).
   Pivot coordinate axes give a complement, even for oblique structures. */
static int complement(const unsigned char *f,int n,U *axis) {
    U len=bit(n),first=len; int *w=malloc(len*sizeof *w);
    if(!w) return -1;
    for(U i=0;i<len;i++) w[i]=1-2*f[i];
    fwht(w,len);
    Space rows={0};
    for(U i=0;i<len && rows.rank<n;i++) if(w[i]) {
        if(first==len) first=i;
        else insert(&rows,i^first);
    }
    free(w);
    int q=0;
    for(int j=0;j<n;j++) if(rows.row[j]) axis[q++]=bit(j);
    return q;
}
static unsigned char *restrict_table(const unsigned char *f,int q,const U *axis) {
    U len=bit(q),idx=0; unsigned char *t=malloc(len);
    if(!t) return NULL;
    t[0]=f[0];
    for(U i=1;i<len;i++) {
        idx^=axis[__builtin_ctz(i)];
        t[i^(i>>1)]=f[idx];
    }
    return t;
}

/* For a cubic, the linear part in x of D_a D_b f is C(a,b,x).
   On its kernel the remaining constant is linear in b. */
typedef struct { U c[SEARCH][SEARCH]; } Cubic;
static void build_cubic(Cubic *c,const unsigned char *anf_c,int n) {
    for(U m=1;m<bit(n);m++) if(anf_c[m] && __builtin_popcount(m)==3) {
        for(U t=m;t;t&=t-1) {
            int k=__builtin_ctz(t); U p=m^bit(k);
            int i=__builtin_ctz(p),j=high(p);
            c->c[k][i]|=bit(j); c->c[k][j]|=bit(i);
        }
    }
}
static void cubic_rows(Space *s,const Cubic *c,const unsigned char *f,int n,U a) {
    for(int i=0;i<n;i++) {
        U row=0;
        for(U t=a;t;t&=t-1) row^=c->c[i][__builtin_ctz(t)];
        insert(s,row);
    }
    if(s->rank==n-1) return; /* only 0 and a remain */
    U basis[MAXN],freebits[MAXN],row=0;
    int d=kernel(s,n,basis,freebits);
    for(int j=0;j<d;j++) {
        U b=basis[j];
        if(f[0]^f[a]^f[b]^f[a^b]) row|=freebits[j];
    }
    insert(s,row);
}
/* D_a f is invariant under a. Transform one representative per pair
   using x_p=0. Lift each frequency back with omega.a=0. */
static void spectral_rows(Space *s,int *w,const unsigned char *f,int n,U a) {
    U b=bit(high(a)),half=bit(n-1),mask=b-1;
    for(U start=0;start<half;start+=b) {
        U base=2*start;
        for(U j=0;j<b;j++) w[start+j]=1-2*(f[base+j]^f[(base+j)^a]);
    }
    fwht(w,half);
    for(U i=1;i<half && s->rank<n-1;i++) if(w[i]) {
        U v=(i&mask)|((i&~mask)<<1);
        if(__builtin_parity(v&a)) v|=b;
        insert(s,v);
    }
}

#include "fast_rows.h"
#include "sparse_rows.h"

/* With descending pivot columns in the output basis, future vectors live
   below the last pivot. Use LOW pivots for equations, so setting higher
   coordinates to zero only truncates rows. */
static void extend(const Table *t,U u,U used,const U *old,int k,
                   int lo,int hi,Big *cnt) {
    if(g_abort || t->worker->failed) return;
    int h=high(u);
    if(h<lo-k || !h || t->dims[u]<lo) return;
    U mask=bit(h)-1,rows[SEARCH],freecols=0;
    if(!(mask&~used)) return;
    for(int j=0;j<h;j++) {
        rows[j]=old[j]&mask;
        if(!rows[j]) freecols|=bit(j);
    }
    U tmp[MAXN];
    const U *eq=get_rows(t,u,tmp);
    if(!eq) return;
    for(int i=0;i<t->n-t->dims[u];i++) {
        U v=eq[i]&mask;
        while(v) {
            int p=__builtin_ctz(v);
            if(!rows[p]) { rows[p]=v; freecols&=~bit(p); break; }
            v^=rows[p];
        }
    }
    U feasible=freecols&~used;
    if(!feasible || __builtin_popcount(feasible)<lo-k) return;
    U basis[SEARCH];
    int j=0;
    for(U z=freecols;z;z&=z-1,j++) {
        U pivot=z&-z;
        if(feasible&pivot) increment_by(cnt+k+1,bit(j));
        if(k+1==hi) continue;
        U v=pivot;
        for(int p=high(v)-1;p>=0;p--)
            if(__builtin_parity(rows[p]&v)) v|=bit(p);
        basis[j]=v;
        /* Lower free columns generate all 2^j completions for this pivot.
           No child can exist without another allowed lower pivot. */
        if(!(feasible&pivot) || !(feasible&(pivot-1))) continue;
        for(U a=0;a<bit(j);a++) {
            if(a) v^=basis[__builtin_ctz(a)];
            if(g_abort || t->worker->failed) return;
            extend(t,v,used|v,rows,k+1,lo,hi,cnt);
        }
    }
}


static int search(const unsigned char *f,const unsigned char *c,int deg,
                  int n,int d,int lo,int hi,Big *base) {
    int need=lo-d; if(need<3) need=3;
    /* In coordinates adapted to an m-space, f is affine in those m
       variables. Hence deg <= n-m+1. Higher counts stay exactly zero. */
    int bound=n-deg+1;
    int top=hi<bound?hi:bound;
    U len=bit(n);
    base[0]=number(1); base[1]=number(len-1);
    if(top<2 || lo-d>bound) return 0;
    double start=omp_get_wtime();
    phase(deg==3?"三次函数方程预处理…":"提取最高次项约束…");
    Filter *z=NULL;
    if(deg>3) {
        z=calloc(1,sizeof *z);
        if(!z) return 1;
        build_forms(z,c,n,deg);
        if(g_abort) { free(z); return 2; }
        if(!z->full && n>=6) {
            z->bits=calloc(len/64,sizeof(Word));
            if(!z->bits) { free(z); return 1; }
            for(U i=0;i<len;i++) z->bits[i>>6]|=(Word)f[i]<<(i&63);
        }
    }
    Cubic cub={0};
    if(deg==3) build_cubic(&cub,c,n);
    int dfs=top>=need && !(z && z->full);
    Table t={.n=n,.f=f,.cub=deg==3?&cub:NULL,.z=z};
    U blocks=(len+MASK)/STEP;
    if(dfs) {
        t.dims=calloc(len,1);
        t.blocks=calloc(blocks,sizeof(Block));
        if(!t.dims || !t.blocks) { free_table(&t,len,z); return 1; }
    }
    uint64_t hist[MAXN+1]={0},methods[4]={0};
    int failed=0;
    uint64_t freebytes=available_memory(),limit=freebytes/5,used=0;
    if(limit>(UINT64_C(768)<<20)) limit=UINT64_C(768)<<20;
#ifdef NO_ROW_CACHE
    limit=0;
#endif
    /* Allow for a complete Walsh retry for every worker, even when only
       a small subset ends up allocating it. Reserve headroom for Windows. */
    uint64_t per=(UINT64_C(2)<<20)+(deg==3?0:(uint64_t)len*2+len/8);
    int threads=omp_get_max_threads();
    while(threads>1 && ((uint64_t)threads*per>freebytes/2 || (U)threads*16>len)) threads--;
    uint64_t uncached=0,entries=0;
    if(z && z->full) {
        hist[1]=len-1; methods[1]=len-1;
    } else {
        phase(deg==3?"三次函数方程预处理…":"分块筛选方向并精确核验…");
        #pragma omp parallel num_threads(threads)
        {
            Worker w={0};
            uint64_t local[MAXN+1]={0},path[4]={0},miss=0,saved=0;
            U keys[STEP],values[STEP*MAXN];
            #pragma omp for schedule(dynamic,1)
            for(U block=0;block<blocks;block++) {
                U count=0,nwords=0,end=(block+1)*STEP;
                if(end>len) end=len;
                for(U a=block?block*STEP:1;a<end;a++) {
                    if(g_abort || w.failed) break;
                    Space s={0};
                    int method=solve_row(&t,a,&s,&w);
                    if(w.failed) break;
                    path[method]++;
                    int k=n-s.rank;
                    local[k]++;
                    if(!dfs) continue;
                    t.dims[a]=(unsigned char)k;
                    if(k>=need) {
                        keys[count++]=(nwords<<8)|(a&MASK);
                        nwords+=pack_rows(values+nwords,&s,n);
                    }
                }
                if(!count) continue;
                size_t bytes=(count+nwords)*sizeof(U);
                U *ptr=NULL;
                #pragma omp critical(cache_reserve)
                {
                    if(used+bytes<=limit) {
                        ptr=malloc(bytes);
                        if(ptr) used+=bytes;
                    }
                }
                if(ptr) {
                    memcpy(ptr,keys,count*sizeof(U));
                    memcpy(ptr+count,values,nwords*sizeof(U));
                    t.blocks[block]=(Block){.data=ptr,.count=count};
                    saved+=count;
                } else miss+=count;
            }
            release_worker(&w);
            #pragma omp critical
            {
                failed|=w.failed; entries+=saved; uncached+=miss;
                for(int j=0;j<4;j++) methods[j]+=path[j];
                for(int j=0;j<=n;j++) hist[j]+=local[j];
            }
        }
    }
    if(dfs && !g_abort && !failed)
        out("预处理线程 = %d，缓存方向 = %llu，方程数据 = %.3f MiB，按需重算方向 = %llu\n",
            threads,(unsigned long long)entries,used/1048576.0,(unsigned long long)uncached);
    if(z && !failed && !g_abort)
        out("最高次项方程数 = %d，直接确定 %llu，小空间核验 %llu，分块核验 %llu，FWHT %llu\n",
            z->rank,(unsigned long long)methods[1],(unsigned long long)methods[2],
            (unsigned long long)methods[3],(unsigned long long)methods[0]);
    int rc=0;
    if(failed || g_abort) { rc=failed?1:2; goto done; }
    uint64_t pairs=0,nontrivial=0;
    int highest=1,lowest=n;
    out("Rad(D_a f) 维数分布（原空间，非零 a）：\n");
    for(int j=1;j<=n;j++) {
        pairs+=hist[j]*(bit(j)-2);
        if(j>=2 && hist[j]) {
            nontrivial+=hist[j];
            highest=j;
            if(j<lowest) lowest=j;
        }
        uint64_t total=(hist[j]<<d)+(j==n?bit(d)-1:0);
        if(total) out("   dim=%d: %llu 个\n",j+d,(unsigned long long)total);
    }
    base[2]=number(pairs/6);
    out("[1/2] %s，耗时 %.6f 秒\n",deg==3?"三次项直接消元":"高次项筛选与精确核验",omp_get_wtime()-start);
    /* S={a!=0: dim K_a >= 2}. Every K_a with a in S lies in S U {0}
       by symmetry. If |S|=2^h-1 and all such dimensions equal h, then
       every K_a for a in S is exactly S U {0}. This is one subspace,
       and all M-spaces of dimension >= 2 are precisely its subspaces. */
    if(dfs && highest<need) dfs=0;
    if(dfs && lowest==highest && nontrivial==bit(highest)-1) {
        for(int j=need;j<=top && j<=highest;j++) base[j]=gauss[highest][j];
        out("已核实全部二维及以上空间均来自同一 %d 维 M-子空间（约化后）。\n",highest);
        dfs=0;
    }
    if(dfs) {
        phase("规范基枚举与分层计数…");
        start=omp_get_wtime();
        Big cnt[MAXN+1]={0};
        #pragma omp parallel num_threads(threads)
        {
            Big local[MAXN+1]={0}; U empty[SEARCH]={0};
            Worker w={0}; Table view=t; view.worker=&w;
            #pragma omp for schedule(dynamic,64)
            for(U u=2;u<len;u++) {
                if(g_abort || w.failed || t.dims[u]<need) continue;
                extend(&view,u,u,empty,1,need,top,local);
            }
            release_worker(&w);
            #pragma omp critical
            {
                failed|=w.failed;
                for(int j=need;j<=top;j++) cnt[j]=plus(cnt[j],local[j]);
            }
        }
        if(failed || g_abort) { rc=failed?1:2; goto done; }
        for(int j=need;j<=top;j++) base[j]=cnt[j];
        out("[2/2] DFS 枚举完成，耗时 %.6f 秒\n",omp_get_wtime()-start);
    } else out("[2/2] 无需 DFS\n");
done:
    free_table(&t,len,z); return rc;
}

static int calculate(unsigned char *f,int n,int lo,int hi) {
    init_gauss(n);
    if(hi==1) { print_count(1,number(bit(n)-1)); return 0; }
    phase("计算代数次数…");
    unsigned char *c=malloc(bit(n)),*t=NULL;
    if(!c) return 1;
    memcpy(c,f,bit(n));
    Space polar={0};
    int deg=anf(c,n,&polar),rc=0;
    if(g_abort) { free(c); return 2; }
    out("代数次数 : deg f = %d\n",deg);
    if(deg<=2) quadratic(n,polar.rank,lo,hi);
    else {
        if(deg==n || lo>n-deg+1) {
            /* Full degree implies no M-space of dimension >=2. */
            for(int m=lo;m<=hi;m++) print_count(m,number(m==1?bit(n)-1:0));
            free(c); return 0;
        }
        phase("寻找线性结构…");
        U axis[MAXN];
        int q=complement(f,n,axis);
        if(q<0) { free(c); return 1; }
        if(q>SEARCH) {
            out("高次函数的有效变量数 %d 超过搜索上限 %d。\n",q,SEARCH);
            free(c); return 3;
        }
        out("线性结构空间维数 = %d，约化后变量数 = %d\n",n-q,q);
        if(q<n) {
            t=restrict_table(f,q,axis);
            if(!t) { free(c); return 1; }
            {
                memcpy(c,t,bit(q));
                Space tmp={0}; anf(c,q,&tmp);
            }
        }
        Big base[MAXN+1]={0};
        rc=search(t?t:f,c,deg,q,n-q,lo,hi,base);
        if(!rc && !g_abort) lift(lo,hi,n-q,q,base);
    }
    free(t); free(c);
    return g_abort?2:rc;
}

/* A single input grammar for CLI, file drops and Unicode clipboard data.
   Separators never reorder digits. Binary starts with f(0); hex ends with
   the nibble containing f(0) in its least significant bit. */
enum { AUTO_FMT, BIN_FMT, HEX_FMT };
static int format_arg(const wchar_t *s) {
    if(!_wcsicmp(s,L"auto")) return AUTO_FMT;
    if(!_wcsicmp(s,L"bin") || !_wcsicmp(s,L"binary") || !wcscmp(s,L"2")) return BIN_FMT;
    if(!_wcsicmp(s,L"hex") || !wcscmp(s,L"16")) return HEX_FMT;
    return -1;
}
typedef struct {
    FILE *fp;
    const wchar_t *text;
    int encoding; /* 0 UTF-8, 1 UTF-16LE, 2 UTF-16BE */
    size_t offset;
} Reader;
static int next_ch(Reader *r) {
    if(r->text) return *r->text ? *r->text++ : -1;
    int a=fgetc(r->fp);
    if(a<0) return -1;
    if(!r->offset && (a==255 || a==254)) {
        if(fgetc(r->fp)!=(a^1)) return -2;
        r->encoding=a==255?1:2;
        a=fgetc(r->fp);
        if(a<0) return -1;
    }
    if(r->encoding) {
        int b=fgetc(r->fp);
        if(b<0) return -2;
        return r->encoding==1?a+(b<<8):b+(a<<8);
    }
    if(a<128) return a;
    if(a<194 || a>239) return -2;
    int b=fgetc(r->fp);
    if((b&192)!=128) return -2;
    if(a<224) return ((a&31)<<6)|(b&63);
    int c=fgetc(r->fp);
    if((c&192)!=128 || (a==224 && b<160) || (a==237 && b>=160)) return -2;
    return ((a&15)<<12)|((b&63)<<6)|(c&63);
}
static int separator(int c) {
    return (c<=127 && isspace(c)) || c==',' || c==';' || c=='_' || c=='|' ||
        c==0xa0 || c==0x3000 || c==0xff0c || c==0xff1b || c==0x3001 ||
        (c>=0x2000 && c<=0x200a) || c==0x202f;
}
static int parse_table(Reader *r,int mode,unsigned char **dst,int *n,int *actual) {
    U cap=4096,k=0,word=0;
    unsigned char *buf=malloc(cap);
    if(!buf) return 1;
    int fmt=mode, prefix=0, hex_seen=0, rc=3;
    U prefix_at=0;
    for(;;) {
        int x=next_ch(r);
        if(x==-1) break;
        ++r->offset;
        if((r->offset&32767)==0 && g_abort) { rc=2; goto fail; }
        if(x<0) { out("第 %zu 个字符附近编码无效。请使用 UTF-8 或带 BOM 的 UTF-16。\n",r->offset); goto fail; }
        if(x==0xfeff && r->offset==1) continue;
        if(separator(x)) { word=0; continue; }
        if(x>=0xff01 && x<=0xff5e) x-=0xfee0;
        /* At token start an explicit 0x or 0b is allowed. In hexadecimal
           mode 0B is data, so 0x0B and unprefixed 0B work identically. */
        if(word==1 && k && !buf[k-1] &&
           (x=='x'||x=='X'||((x=='b'||x=='B') && fmt!=HEX_FMT && !hex_seen))) {
            int p=(x=='x'||x=='X')?HEX_FMT:BIN_FMT;
            if((fmt && fmt!=p) || (prefix && prefix!=p) || (prefix && k-1==prefix_at)) {
                out("第 %zu 个字符附近的进制前缀冲突，请检查 0b、0x 与所选格式。\n",r->offset);
                goto fail;
            }
            fmt=prefix=p; k--; prefix_at=k; word=2; continue;
        }
        int v=x>='0' && x<='9'? x-'0': x>='A' && x<='F'?x-'A'+10:
              x>='a' && x<='f'?x-'a'+10:-1;
        /* A bare hex word such as 0BFF can look like a binary prefix.
           Retry only in auto mode and only for actual hex digits. */
        if(mode==AUTO_FMT && prefix==BIN_FMT && v>1) { rc=4; goto fail; }
        if(v<0 || (fmt==BIN_FMT && v>1)) {
            if(fmt==BIN_FMT)
                out("第 %zu 个字符不符合二进制格式。若原串为十六进制，请手动选择十六进制。\n",r->offset);
            else out("第 %zu 个字符无效（U+%04X），请检查真值表。\n",r->offset,(unsigned)x);
            goto fail;
        }
        if(v>1) hex_seen=1;
        if(k==cap) {
            if(cap>=bit(MAXN)) { out("输入过长，最多支持 %d 元真值表。\n",MAXN); goto fail; }
            unsigned char *tmp=realloc(buf,cap*=2);
            if(!tmp) { rc=1; goto fail; }
            buf=tmp;
        }
        buf[k++]=(unsigned char)v;
        word++;
    }
    if(r->fp && ferror(r->fp)) { out("文件读取失败。\n"); goto fail; }
    if(prefix && k==prefix_at) { out("进制前缀后缺少数据。\n"); goto fail; }
    if(!k) { out("没有找到真值表数字。\n"); goto fail; }
    if(!fmt) fmt=hex_seen?HEX_FMT:BIN_FMT;
    U bits=fmt==HEX_FMT?k*4:k;
    if(bits<2 || (bits&(bits-1)) || bits>bit(MAXN)) {
        out("按%s读取为 %u 位。总位数须为 2 的幂，范围为 2 至 %u 位。\n",
            fmt==HEX_FMT?"十六进制":"二进制",bits,bit(MAXN));
        goto fail;
    }
    if(fmt==HEX_FMT) {
        unsigned char *f=malloc(bits);
        if(!f) { rc=1; goto fail; }
        for(U i=0;i<k;i++)
            for(int j=0;j<4;j++) f[4*i+j]=hex_msb ? (buf[i]>>(3-j))&1 : (buf[k-1-i]>>j)&1;
        free(buf); buf=f;
    }
    *dst=buf; *n=high(bits); *actual=fmt;
    out("格式识别 : %s，%u 位\n",fmt==HEX_FMT ?
        (hex_msb?"十六进制（左端最高位为 f(0)）":"十六进制（右端最低位为 f(0)）"):
        "二进制（左端为 f(0)）",bits);
    return 0;
fail:
    free(buf); return rc;
}
static int read_table(const wchar_t *path,const wchar_t *text,int mode,
                      unsigned char **dst,int *n,int *actual) {
    Reader r={.text=text};
    if(!text) {
        r.fp=_wfopen(path,L"rb");
        if(!r.fp) { out("无法打开真值表文件，请重新选择。\n"); return 3; }
        setvbuf(r.fp,NULL,_IOFBF,65536);
    }
    int rc=parse_table(&r,mode,dst,n,actual);
    if(rc==4) {
        if(r.fp && fseek(r.fp,0,SEEK_SET)!=0) {
            out("无法重新读取，请手动选择进制。\n"); rc=3;
        } else {
            r.text=text; r.encoding=0; r.offset=0;
            rc=parse_table(&r,HEX_FMT,dst,n,actual);
        }
    }
    if(r.fp) fclose(r.fp);
    return rc;
}

typedef struct { int n,fmt; double seconds; } Summary;
static int engine_run(const wchar_t *path,const wchar_t *text,int mode,int lo,int hi,int threads,Summary *info) {
    double start=omp_get_wtime();
    phase("读取真值表…");
    out("=== M-子空间计数 v3.3 ===\n");
    unsigned char *f=NULL;
    int n=0,fmt=0;
    if(mode<0 || mode>HEX_FMT) { out("输入格式须为 auto、bin 或 hex。\n"); return 3; }
    int rc=read_table(path,text,mode,&f,&n,&fmt);
    if(info) { info->n=n; info->fmt=fmt; }
    if(!rc) {
        if(!lo) lo=1;
        if(!hi) hi=n==1?1:n/2;
        if(lo<1 || hi>n || hi<lo || threads<0 || threads>1024) {
            out("请检查维数范围，需满足 1 ≤ 下限 ≤ 上限 ≤ %d。线程数须在 0 至 1024 之间。\n",n);
            rc=3;
        } else {
            int nth=threads?threads:omp_get_max_threads();
            if(nth>omp_get_num_procs()) nth=omp_get_num_procs();
            omp_set_num_threads(nth);
            out("变元数   : n = %d\n目标维度 : m = %d .. %d\n",n,lo,hi);
            rc=calculate(f,n,lo,hi);
        }
    }
    free(f);
    if(rc==1) out("内存不足，未完成计数。\n");
    if(rc==2) out("已中止，未提供完整计数。\n");
    double elapsed=omp_get_wtime()-start;
    if(info) info->seconds=elapsed;
    out("总耗时   : %.6f 秒\n",elapsed);
    return rc;
}
static int param(const wchar_t *arg) {
    wchar_t *end; long v=wcstol(arg,&end,10);
    return !*arg || *end || v<0 || v>1024 ? -1:(int)v;
}
#ifndef MSPACE_GUI
int wmain(int argc,wchar_t **argv) {
    SetConsoleOutputCP(CP_UTF8);
    int lo=0,hi=0,threads=0,pos=0,mode=AUTO_FMT;
    wchar_t *file=NULL,name[32];
    for(int i=1;i<argc;i++) {
        wchar_t *a=argv[i];
        if(!wcscmp(a,L"-h") || !wcscmp(a,L"--help")) { file=NULL; break; }
        if(!wcsncmp(a,L"--file=",7)) file=a+7;
        else if(!wcscmp(a,L"--hex-msb")) hex_msb=1;
        else if(!wcsncmp(a,L"--format=",9)) mode=format_arg(a+9);
        else if(!wcscmp(a,L"--format") && i+1<argc) mode=format_arg(argv[++i]);
        else if(!wcsncmp(a,L"--max-m=",8)) hi=param(a+8);
        else if(!wcsncmp(a,L"--min-m=",8)) lo=param(a+8);
        else if(!wcsncmp(a,L"--threads=",10)) threads=param(a+10);
        else if(!wcscmp(a,L"-m") && i+1<argc) hi=param(argv[++i]);
        else if(!wcscmp(a,L"-t") && i+1<argc) threads=param(argv[++i]);
        else if(!wcsncmp(a,L"-N",2) && param(a+2)>0) {
            swprintf(name,32,L"f%d.txt",param(a+2)); file=name;
        } else if(a[0]==L'-') { out("参数错误，使用 -h 查看帮助。\n"); return 3; }
        else if(!file) file=a;
        else if(!pos++) hi=param(a);
        else if(pos==2) threads=param(a);
        else return 3;
    }
    if(!file) {
        out("fwht_subspace_v33.exe <文件> [最大维数] [线程数]\n"
            "可选 --format=auto|bin|hex --hex-msb --min-m=下限 --max-m=上限 --threads=线程数\n");
        return argc==1?3:0;
    }
    if(lo<0 || hi<0 || threads<0) { out("参数须为非负整数。\n"); return 3; }
    return engine_run(file,NULL,mode,lo,hi,threads,NULL);
}
#endif
