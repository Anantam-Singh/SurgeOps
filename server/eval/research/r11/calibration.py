"""Round 11: when the model says 30%, is it a surge 30% of the time? By dataset, unevenness and size of the jump.

    python r11/calibration.py <folder holding r11/ and r9/>
"""
import sys,json,numpy as np
from common import Data
from size import params
import lightgbm as lgb
S=sys.argv[1]; d=Data(S+"/r11",S+"/r9"); X,y,w=d.teach("surgeNow",200000)
m=lgb.LGBMClassifier(**{**params(d.inputs,250,15,.06,True),"n_jobs":8}).fit(X,y,sample_weight=w)
yr=d.read("us-year"); t=d.part("confirm"); t["US shops"]=yr[d.col(yr,"hour")>=238*24]
for k,a in t.items():
    c=lambda n:d.col(a,n); p=m.predict_proba(d.x(a))[:,1]; T=c("surgeNow")>0; L=c("lumpiness"); n=c("normalNow"); r=c("soldNow")/np.maximum(n,.5); calm=(c("ratio1")<1.5)&(c("ratio2")<1.5)
    print(f"\n{k}: lumpiness quartiles {np.percentile(L,[10,50,90]).round(1)}; surge hours that are the first of their surge: {(T&calm).sum()/T.sum():.0%}")
    print("  chance said -> how often it was a surge: "+"  ".join(f"{lo:.0%}-{hi:.0%}: {p[q].mean():.0%}->{T[q].mean():.0%} ({q.sum()})" for lo,hi in [(0,.02),(.02,.05),(.05,.1),(.1,.25),(.25,.5),(.5,.75),(.75,1.01)] for q in [(p>=lo)&(p<hi)] if q.sum()))
    for lab,sel in [("smooth, first hour",(L<2)&calm),("lumpy 3-6, first hour",(L>=3)&(L<6)&calm),("lumpy 3-6, normal 8+, first hour",(L>=3)&(L<6)&calm&(n>=8)),("lumpy 3-6, normal 8+, later hour",(L>=3)&(L<6)&~calm&(n>=8))]:
        print(f"  {lab:34s}"+"  ".join(f"{lo}-{hi}x: said {p[q].mean():.0%}, was {T[q].mean():.0%} ({q.sum()})" for lo,hi in [(1.5,2),(2,2.5),(2.5,3.5),(3.5,5),(5,99)] for q in [sel&(r>=lo)&(r<hi)] if q.sum()>=10))
