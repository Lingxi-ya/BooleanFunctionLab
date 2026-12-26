/* A block owns an ordered list (low 8 bits = key, high bits = word
   offset), followed by independent rows only. Uncached blocks are exact:
   regenerate a direction when needed rather than drop a candidate. */
enum { STEP=256, MASK=STEP-1 };
typedef struct { U *data; U count; } Block;
typedef struct { int *walsh; Word *scratch; int failed; } Worker;
typedef struct {
    int n;
    const unsigned char *f;
    const Cubic *cub;
    const Filter *z;
    unsigned char *dims;
    Block *blocks;
    Worker *worker;
} Table;

static uint64_t available_memory(void) {
    MEMORYSTATUSEX state={.dwLength=sizeof state};
    return GlobalMemoryStatusEx(&state)?state.ullAvailPhys:UINT64_C(512)<<20;
}
static void release_worker(Worker *w) {
    free(w->scratch); free(w->walsh);
}
static int solve_row(const Table *t,U a,Space *s,Worker *w) {
    int n=t->n;
    if(t->cub) {
        cubic_rows(s,t->cub,t->f,n,a);
        return 0;
    }
    if(n>=10 && !w->scratch) w->scratch=malloc(bit(n-6)*sizeof(Word));
    int method=n>=10 && !w->scratch?0:fast_rows(s,t->z,n,a,w->scratch);
    if(!method) {
        if(!w->walsh) w->walsh=malloc(bit(n-1)*sizeof(int));
        if(!w->walsh) { w->failed=1; return 0; }
        *s=(Space){0};
        spectral_rows(s,w->walsh,t->f,n,a);
    }
    return method;
}
static U pack_rows(U *dst,const Space *s,int n) {
    U count=0;
    for(int j=0;j<n;j++) if(s->row[j]) dst[count++]=s->row[j];
    return count;
}
static const U *get_rows(const Table *t,U u,U *tmp) {
    const Block *b=t->blocks+u/STEP;
    if(b->data) {
        U low=0,end=b->count;
        while(low<end) {
            U mid=(low+end)/2,entry=b->data[mid];
            if((entry&MASK)==(u&MASK)) return b->data+b->count+(entry>>8);
            if((entry&MASK)<(u&MASK)) low=mid+1;
            else end=mid;
        }
    }
    Space s={0};
    solve_row(t,u,&s,t->worker);
    if(!t->worker->failed && t->n-s.rank!=t->dims[u]) {
        t->worker->failed=1; return NULL;
    }
    if(t->worker->failed) return NULL;
    pack_rows(tmp,&s,t->n);
    return tmp;
}
static void increment_by(Big *b,U value) {
    U old=b->w[0];
    b->w[0]+=value;
    if(b->w[0]>=old) return;
    for(int j=1;j<LIMBS;j++) if(++b->w[j]) return;
    abort(); /* unreachable: the largest G(26,m) has 171 bits */
}
static void free_table(Table *t,U len,Filter *z) {
    if(t->blocks) for(U j=0;j<(len+MASK)/STEP;j++) free(t->blocks[j].data);
    free(t->blocks); free(t->dims);
    if(z) { free(z->bits); free(z); }
}
