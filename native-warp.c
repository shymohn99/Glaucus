/* Optional Linux backend. The signatures below are the stable public Node-API
 * ABI (version 1), allowing builds with just the platform C compiler. */
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/time.h>

typedef struct napi_env__ *napi_env;
typedef struct napi_value__ *napi_value;
typedef struct napi_callback_info__ *napi_callback_info;
typedef napi_value (*napi_callback)(napi_env,napi_callback_info);
extern int napi_get_cb_info(napi_env,napi_callback_info,size_t*,napi_value*,napi_value*,void**);
extern int napi_get_typedarray_info(napi_env,napi_value,int*,size_t*,void**,napi_value*,size_t*);
extern int napi_get_value_int32(napi_env,napi_value,int32_t*);
extern int napi_create_function(napi_env,const char*,size_t,napi_callback,void*,napi_value*);
extern int napi_create_int32(napi_env,int32_t,napi_value*);
extern int napi_throw_type_error(napi_env,const char*,const char*);

static inline int64_t wall_ms(void) {
    // Use a new CLOCK_REALTIME measurement at each reporter, with Date.now's
    // integer millisecond precision and the Scratch epoch. Never cache time.
    struct timeval tv;
    gettimeofday(&tv,NULL);
    return (int64_t)tv.tv_sec*1000+tv.tv_usec/1000;
}
static inline double scratch_days(int64_t ms) {
    return (double)(ms-946684800000LL)/86400000.;
}
static inline double nz(double v) {return isnan(v)?0.:v;}
static inline int truth(double v) {return v!=0. && !isnan(v);}
static inline int numeric_compare(double a,double b) {
    // Lowercase "nan" sorts after every numeric string, including infinity.
    if (isnan(a)||isnan(b)) return (int)isnan(a)-(int)isnan(b);
    return (a>b)-(a<b);
}
static inline int compare_with_boolean(double a,double b,int a_boolean,int b_boolean) {
    if (isnan(a) && b_boolean) return b? -1:1;
    if (isnan(b) && a_boolean) return a? 1:-1;
    return numeric_compare(a,b);
}
static inline double js_round(double a) {
    if (!isfinite(a) || a==0.) return a;
    if (a<0. && a>=-0.5) return -0.;
    const double lower=floor(a);
    return a-lower<0.5 ? lower : lower+1.;
}
static inline double scratch_mod(double a,double b) {
    const double r=fmod(a,b);
    return r/b<0. ? r+b : r;
}
/* GENERATED KERNELS */
struct entry { int (*run)(double*,int); unsigned slots; };
static const struct entry kernels[]={/* GENERATED TABLE */};

static napi_value run_kernel(napi_env env,napi_callback_info info) {
    napi_value args[3], result;
    size_t argc=3,length=0;
    int32_t index, limit;
    int type;
    void *data=NULL;
    if (napi_get_cb_info(env,info,&argc,args,NULL,NULL)!=0 || argc!=3 ||
        napi_get_value_int32(env,args[0],&index)!=0 || index<0 ||
        (size_t)index>=sizeof(kernels)/sizeof(kernels[0]) ||
        napi_get_value_int32(env,args[2],&limit)!=0 || limit<1 || limit>256 ||
        napi_get_typedarray_info(env,args[1],&type,&length,&data,NULL,NULL)!=0 ||
        type!=8 /* napi_float64_array */ || length!=kernels[index].slots || (length && !data)) {
        napi_throw_type_error(env,NULL,"Invalid native warp state or chunk length");
        return NULL;
    }
    int done=kernels[index].run((double*)data,limit);
    if (napi_create_int32(env,done,&result)!=0) return NULL;
    return result;
}
__attribute__((visibility("default"))) napi_value napi_register_module_v1(napi_env env,napi_value exports) {
    (void)exports;
    napi_value run;
    if (napi_create_function(env,"run",3,run_kernel,NULL,&run)!=0) return NULL;
    return run;
}
