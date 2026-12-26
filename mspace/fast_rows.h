/* High-degree exact solver, included after spectral_rows().
   For |S|=deg-2, the coefficient of x^S in D_a D_b f is
   a^T M_S b, with (M_S)_ij = c[S+i+j], i,j distinct and outside S.
   Only top-degree monomials can contribute. We discard dependent forms.
   The equations are necessary; all surviving periods need exact tests. */
typedef uint64_t Word;
enum { PAIRS=SEARCH*(SEARCH-1)/2, BLOCKS=(PAIRS+63)/64, CHUNKS=(SEARCH+7)/8 };
typedef struct { Word v[BLOCKS]; } Edges;
typedef struct {
    int rank,full;
    Word *bits;
    U axes;
    U map[CHUNKS][256][PAIRS];
} Filter;

static int add_form(Edges *basis,Edges v) {
    for(int k=BLOCKS-1;k>=0;k--) while(v.v[k]) {
        int p=64*k+63-__builtin_clzll(v.v[k]);
        if(!basis[p].v[k]) { basis[p]=v; return 1; }
        for(int j=0;j<=k;j++) v.v[j]^=basis[p].v[j];
    }
    return 0;
}
static void build_forms(Filter *z,const unsigned char *c,int n,int deg) {
    const U len=bit(n);
    if(deg==n) { z->rank=n*(n-1)/2; z->full=1; return; }
    /* An independent set in the ANF co-occurrence graph gives a
       certified coordinate M-space: each monomial has at most one
       variable in it. This is only a sufficient test, never a filter. */
    U conflicts[MAXN]={0};
    for(U m=1;m<len;m++) if(c[m]) {
        for(U v=m;v;v&=v-1) conflicts[__builtin_ctz(v)]|=m;
    }
    for(U left=len-1;left;) {
        int lowest=n+1,pick=0;
        for(U v=left;v;v&=v-1) {
            int j=__builtin_ctz(v),cost=__builtin_popcount(conflicts[j]&left);
            if(cost<lowest) { lowest=cost; pick=j; }
        }
        z->axes|=bit(pick);
        left&=~(conflicts[pick]|bit(pick));
    }
    Edges basis[PAIRS]={0};
    int index[SEARCH][SEARCH]={{0}},p=0;
    for(int i=0;i<n;i++) for(int j=i+1;j<n;j++) index[i][j]=p++;
    for(U s=0;s<len;s++) {
        if((s&16383)==0 && g_abort) return;
        if(__builtin_popcount(s)!=deg-2) continue;
        Edges edges={{0}};
        U row[SEARCH]={0};
        for(U a=(len-1)^s;a;a&=a-1) {
            int i=__builtin_ctz(a);
            for(U b=a&(a-1);b;b&=b-1) {
                int j=__builtin_ctz(b);
                if(!c[s|bit(i)|bit(j)]) continue;
                int k=index[i][j];
                edges.v[k/64]|=UINT64_C(1)<<(k%64);
                row[i]|=bit(j); row[j]|=bit(i);
            }
        }
        if(!add_form(basis,edges)) continue;
        /* Keep the original independent forms, not their elimination traces. */
        for(int j=0;j<n;j++) z->map[j/8][bit(j%8)][z->rank]=row[j];
        if(++z->rank==p) { z->full=1; return; }
    }
    for(int h=0;h<(n+7)/8;h++)
        for(U v=1;v<256;v++) if(v&(v-1))
            for(int k=0;k<z->rank;k++)
                z->map[h][v][k]=z->map[h][v&(v-1)][k]^z->map[h][v&-v][k];
}
static void constrain(Space *s,const Filter *z,U a,int n) {
    const U *x=z->map[0][a&255],*y=z->map[1][(a>>8)&255];
    const U *w=z->map[2][(a>>16)&255],*top=z->map[3][a>>24];
    for(int i=0;i<z->rank && s->rank<n-1;i++) insert(s,x[i]^y[i]^w[i]^top[i]);
}

/* Bit x of the result is input bit x XOR shift. These 6 fixed swaps
   require only baseline x86-64 instructions, not AVX or hardware POPCNT. */
static inline Word permute64(Word v,U shift) {
#define SWAP_BITS(b,m) if(shift&(b)) v=((v&UINT64_C(m))<<(b))|((v>>(b))&UINT64_C(m))
    SWAP_BITS(1,0x5555555555555555);
    SWAP_BITS(2,0x3333333333333333);
    SWAP_BITS(4,0x0f0f0f0f0f0f0f0f);
    SWAP_BITS(8,0x00ff00ff00ff00ff);
    SWAP_BITS(16,0x0000ffff0000ffff);
    SWAP_BITS(32,0x00000000ffffffff);
#undef SWAP_BITS
    return v;
}
static inline int contains(const Space *s,U v) {
    while(v) {
        U r=s->row[high(v)];
        if(!r) return 0;
        v^=r;
    }
    return 1;
}
static void annihilator(Space *s,const Space *valid,int n) {
    U b[MAXN],cols[MAXN];
    int r=kernel(valid,n,b,cols);
    *s=(Space){0};
    for(int j=0;j<r;j++) insert(s,b[j]);
}
/* Test D_a D_b over the complete domain. Each step handles 64 x values.
   On a failed pair stop at the first counterexample. */
static int exact_pair(const Word *f,U a,U b,U count,U *budget) {
    U ah=a>>6,bh=b>>6;
    /* Constant-time early rejection at selected coordinates. The complete
       test below is still mandatory for every surviving pair. */
    if(count>=256) {
        for(U t=count-1;t;t&=t-1) {
            U i=t&-t;
            Word lhs=f[i]^permute64(f[i^ah],a);
            Word rhs=f[i^bh]^permute64(f[i^ah^bh],a);
            if((lhs^permute64(rhs,b))&1) return 0;
        }
    }
    for(U i=0;i<count;i++) {
        if(!*budget) return -1;
        --*budget;
        Word lhs=f[i]^permute64(f[i^ah],a);
        Word rhs=f[i^bh]^permute64(f[i^ah^bh],a);
        if(lhs!=permute64(rhs,b)) return 0;
    }
    return 1;
}
/* Enumerate just one representative of each pair {b,b+a} by forcing
   b's coordinate high(a) to zero. Linear combinations of verified
   periods are periods. If the budget expires, discard and use FWHT. */
static int small_kernel(Space *s,const Filter *z,U a,int n) {
    int target=n-s->rank;
    Space valid={0},eq=*s;
    insert(&valid,a); insert(&eq,bit(high(a)));
    U b[MAXN],cols[MAXN],miss[MAXN],words=bit(n-6);
    int d=kernel(&eq,n,b,cols);
    U budget=words*(2*n+2)+1024;
    /* In the span processed so far, miss is a complement of the true
       period space. Only its coset representatives need to be tried.
       A new generator either creates one new period modulo the old
       ones, or enlarges the complement; both steps preserve the split. */
    int r=0;
    for(int i=0;i<d;i++) {
        U v=b[i];
        int found=0;
        for(U j=0;j<bit(r);j++) {
            if(j) v^=miss[__builtin_ctz(j)];
            int ok=((a|v)&~z->axes)==0;
            if(!ok) ok=exact_pair(z->bits,a,v,words,&budget);
            if(ok<0) return 0;
            if(ok) {
                insert(&valid,v); found=1; break;
            }
        }
        if(!found) miss[r++]=b[i];
    }
    if(valid.rank!=target) annihilator(s,&valid,n);
    return 1;
}
/* For a large candidate space, pack g=D_a f. For each block of 64
   possible periods, intersect translated equality tests in parallel.
   Cleared bits have explicit counterexamples; survivors are checked on
   all blocks. A known period with the same leading bit reduces a new
   period to a smaller one already visited. */
static int large_kernel(Space *s,const Word *f,U a,int n,Word *g) {
    U count=bit(n-6),budget=count*(2*n+8);
    int target=n-s->rank;
    Space valid={0}; insert(&valid,a);
    for(U j=0;j<count;j++) g[j]=f[j]^permute64(f[j^(a>>6)],a);
    static const U probes[]={0,1,2,4,8,16,32,3,5,9,17,33};
    for(U h=0;h<count;h++) {
        if(h && valid.row[high(h)+6]) continue;
        Word mask=~UINT64_C(0);
        for(size_t i=0;i<sizeof(probes)/sizeof(probes[0]) && mask;i++) {
            U x=probes[i];
            Word expected=0-((g[0]>>x)&1);
            mask&=~(permute64(g[h],x)^expected);
        }
        while(mask) {
            U low=__builtin_ctzll(mask),b=(h<<6)|low;
            mask&=mask-1;
            if(!b || valid.row[high(b)]) continue;
            U j=0;
            for(;j<count;j++) {
                if(!budget) return 0;
                --budget;
                if(g[j]!=permute64(g[j^h],low)) break;
            }
            if(j==count) {
                insert(&valid,b);
                if(valid.rank==target) return 1;
            }
        }
    }
    annihilator(s,&valid,n);
    return 1;
}
static int fast_rows(Space *s,const Filter *z,int n,U a,Word *scratch) {
    constrain(s,z,a,n);
    if(s->rank==n-1) return 1; /* a is always a period */
    if(n<6) return 0;
    if(n-s->rank<=9 || (n-s->rank<=14 && s->rank>=5))
        return small_kernel(s,z,a,n)?2:0;
    return large_kernel(s,z->bits,a,n,scratch)?3:0;
}
